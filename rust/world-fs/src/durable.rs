use sha2::{Digest, Sha256};

use crate::{Capability, Error as FsError, MAX_IMAGE_BYTES, WorldFs};

pub const SECTOR_BYTES: usize = 512;
pub const HEAD_A_SECTOR: u64 = 0;
pub const HEAD_B_SECTOR: u64 = 1;
pub const DATA_A_SECTOR: u64 = 8;
pub const DATA_B_SECTOR: u64 = DATA_A_SECTOR + PAYLOAD_SECTORS as u64;
pub const PAYLOAD_SECTORS: usize = MAX_IMAGE_BYTES / SECTOR_BYTES;
pub const REQUIRED_SECTORS: u64 = DATA_B_SECTOR + PAYLOAD_SECTORS as u64;
pub const PUBLICATION_STEPS: usize = PAYLOAD_SECTORS + 3;

const HEAD_MAGIC: [u8; 8] = *b"RWMFSHD1";
const HEAD_SCHEMA: u16 = 1;
const HEAD_CHECKSUM_OFFSET: usize = 88;
const HEAD_CHECKSUM_END: usize = 120;

pub trait SectorDevice {
    type Error;

    fn read_sector(
        &mut self,
        sector: u64,
        output: &mut [u8; SECTOR_BYTES],
    ) -> Result<(), Self::Error>;
    fn write_sector(&mut self, sector: u64, input: &[u8; SECTOR_BYTES]) -> Result<(), Self::Error>;
    fn flush(&mut self) -> Result<(), Self::Error>;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error<E> {
    Device(E),
    Filesystem(FsError),
    GenerationExhausted,
    InvalidStep,
}

pub struct Publication {
    generation: u64,
    data_sector: u64,
    head_sector: u64,
    payload: [u8; MAX_IMAGE_BYTES],
    head: [u8; SECTOR_BYTES],
}

impl Publication {
    pub const fn generation(&self) -> u64 {
        self.generation
    }
}

pub struct Recovered {
    pub filesystem: WorldFs,
    pub capability: Capability,
    pub publication_generation: u64,
}

struct Head {
    generation: u64,
    data_sector: u64,
    length: usize,
    root_hash: [u8; 32],
    payload_hash: [u8; 32],
}

pub fn plan_publication(
    filesystem: &WorldFs,
    capability: Capability,
    current_generation: u64,
) -> Result<Publication, Error<core::convert::Infallible>> {
    let generation = current_generation
        .checked_add(1)
        .ok_or(Error::GenerationExhausted)?;
    let use_b = generation & 1 == 1;
    let data_sector = if use_b { DATA_B_SECTOR } else { DATA_A_SECTOR };
    let head_sector = if use_b { HEAD_B_SECTOR } else { HEAD_A_SECTOR };
    let mut payload = [0_u8; MAX_IMAGE_BYTES];
    let length = filesystem
        .encode(capability, &mut payload)
        .map_err(Error::Filesystem)?;
    let payload_hash: [u8; 32] = Sha256::digest(&payload[..length]).into();
    let root_hash = filesystem
        .root_hash(capability)
        .map_err(Error::Filesystem)?;
    let head = encode_head(generation, data_sector, length, root_hash, payload_hash);
    Ok(Publication {
        generation,
        data_sector,
        head_sector,
        payload,
        head,
    })
}

pub fn apply_step<D: SectorDevice>(
    publication: &Publication,
    step: usize,
    device: &mut D,
) -> Result<(), Error<D::Error>> {
    match step {
        0..PAYLOAD_SECTORS => {
            let offset = step * SECTOR_BYTES;
            let sector: &[u8; SECTOR_BYTES] = publication.payload[offset..offset + SECTOR_BYTES]
                .try_into()
                .expect("publication sector has exact length");
            device
                .write_sector(publication.data_sector + step as u64, sector)
                .map_err(Error::Device)
        }
        PAYLOAD_SECTORS => device.flush().map_err(Error::Device),
        step if step == PAYLOAD_SECTORS + 1 => device
            .write_sector(publication.head_sector, &publication.head)
            .map_err(Error::Device),
        step if step == PAYLOAD_SECTORS + 2 => device.flush().map_err(Error::Device),
        _ => Err(Error::InvalidStep),
    }
}

pub fn execute_publication<D: SectorDevice>(
    publication: &Publication,
    device: &mut D,
) -> Result<(), Error<D::Error>> {
    for step in 0..PUBLICATION_STEPS {
        apply_step(publication, step, device)?;
    }
    Ok(())
}

pub fn recover<D: SectorDevice>(device: &mut D) -> Result<Option<Recovered>, Error<D::Error>> {
    let first = recover_head(device, HEAD_A_SECTOR)?;
    let second = recover_head(device, HEAD_B_SECTOR)?;
    Ok(match (first, second) {
        (None, None) => None,
        (Some(recovered), None) | (None, Some(recovered)) => Some(recovered),
        (Some(first), Some(second)) => {
            if second.publication_generation > first.publication_generation {
                Some(second)
            } else {
                Some(first)
            }
        }
    })
}

fn recover_head<D: SectorDevice>(
    device: &mut D,
    sector: u64,
) -> Result<Option<Recovered>, Error<D::Error>> {
    let mut bytes = [0_u8; SECTOR_BYTES];
    device
        .read_sector(sector, &mut bytes)
        .map_err(Error::Device)?;
    let Some(head) = decode_head(&bytes) else {
        return Ok(None);
    };
    let mut payload = [0_u8; MAX_IMAGE_BYTES];
    for index in 0..PAYLOAD_SECTORS {
        let output: &mut [u8; SECTOR_BYTES] = (&mut payload
            [index * SECTOR_BYTES..(index + 1) * SECTOR_BYTES])
            .try_into()
            .expect("recovery sector has exact length");
        device
            .read_sector(head.data_sector + index as u64, output)
            .map_err(Error::Device)?;
    }
    let actual_payload_hash: [u8; 32] = Sha256::digest(&payload[..head.length]).into();
    if actual_payload_hash != head.payload_hash {
        return Ok(None);
    }
    let Ok((filesystem, capability)) = WorldFs::decode(&payload[..head.length]) else {
        return Ok(None);
    };
    if filesystem.root_hash(capability).ok() != Some(head.root_hash) {
        return Ok(None);
    }
    Ok(Some(Recovered {
        filesystem,
        capability,
        publication_generation: head.generation,
    }))
}

fn encode_head(
    generation: u64,
    data_sector: u64,
    length: usize,
    root_hash: [u8; 32],
    payload_hash: [u8; 32],
) -> [u8; SECTOR_BYTES] {
    let mut head = [0_u8; SECTOR_BYTES];
    head[..8].copy_from_slice(&HEAD_MAGIC);
    head[8..10].copy_from_slice(&HEAD_SCHEMA.to_le_bytes());
    head[10] = if data_sector == DATA_B_SECTOR { 1 } else { 0 };
    head[12..20].copy_from_slice(&generation.to_le_bytes());
    head[20..24].copy_from_slice(&(length as u32).to_le_bytes());
    head[24..56].copy_from_slice(&root_hash);
    head[56..88].copy_from_slice(&payload_hash);
    let mut checksum = Sha256::new();
    checksum.update(b"RWM-WORLDFS-HEAD-v1");
    checksum.update(&head[..HEAD_CHECKSUM_OFFSET]);
    head[HEAD_CHECKSUM_OFFSET..HEAD_CHECKSUM_END]
        .copy_from_slice(&<[u8; 32]>::from(checksum.finalize()));
    head
}

fn decode_head(bytes: &[u8; SECTOR_BYTES]) -> Option<Head> {
    if bytes[..8] != HEAD_MAGIC
        || u16::from_le_bytes([bytes[8], bytes[9]]) != HEAD_SCHEMA
        || bytes[10] > 1
        || bytes[11] != 0
        || bytes[HEAD_CHECKSUM_END..].iter().any(|byte| *byte != 0)
    {
        return None;
    }
    let mut checksum = Sha256::new();
    checksum.update(b"RWM-WORLDFS-HEAD-v1");
    checksum.update(&bytes[..HEAD_CHECKSUM_OFFSET]);
    let expected: [u8; 32] = checksum.finalize().into();
    if bytes[HEAD_CHECKSUM_OFFSET..HEAD_CHECKSUM_END] != expected {
        return None;
    }
    let generation = u64::from_le_bytes(bytes[12..20].try_into().ok()?);
    let length = u32::from_le_bytes(bytes[20..24].try_into().ok()?) as usize;
    if generation == 0 || !(1..=MAX_IMAGE_BYTES).contains(&length) {
        return None;
    }
    let data_sector = if bytes[10] == 1 {
        DATA_B_SECTOR
    } else {
        DATA_A_SECTOR
    };
    Some(Head {
        generation,
        data_sector,
        length,
        root_hash: bytes[24..56].try_into().ok()?,
        payload_hash: bytes[56..88].try_into().ok()?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const DISK_SECTORS: usize = REQUIRED_SECTORS as usize;

    #[derive(Clone)]
    struct CrashDisk {
        volatile: [[u8; SECTOR_BYTES]; DISK_SECTORS],
        durable: [[u8; SECTOR_BYTES]; DISK_SECTORS],
    }

    impl CrashDisk {
        fn new() -> Self {
            Self {
                volatile: [[0; SECTOR_BYTES]; DISK_SECTORS],
                durable: [[0; SECTOR_BYTES]; DISK_SECTORS],
            }
        }

        fn crash(&mut self) {
            self.volatile = self.durable;
        }
    }

    impl SectorDevice for CrashDisk {
        type Error = ();

        fn read_sector(
            &mut self,
            sector: u64,
            output: &mut [u8; SECTOR_BYTES],
        ) -> Result<(), Self::Error> {
            *output = self.volatile[sector as usize];
            Ok(())
        }

        fn write_sector(
            &mut self,
            sector: u64,
            input: &[u8; SECTOR_BYTES],
        ) -> Result<(), Self::Error> {
            self.volatile[sector as usize] = *input;
            Ok(())
        }

        fn flush(&mut self) -> Result<(), Self::Error> {
            self.durable = self.volatile;
            Ok(())
        }
    }

    fn filesystem_with(path: &[u8], bytes: &[u8]) -> (WorldFs, Capability) {
        let mut filesystem = WorldFs::new();
        let root = filesystem.root_capability();
        let current = filesystem.write(root, path, bytes).unwrap();
        (filesystem, current)
    }

    #[test]
    fn every_crash_prefix_recovers_exactly_the_old_or_new_root() {
        let (old_filesystem, old_root) = filesystem_with(b"/value", b"old");
        let first = plan_publication(&old_filesystem, old_root, 0).unwrap();
        let mut base = CrashDisk::new();
        execute_publication(&first, &mut base).unwrap();
        let old_hash = old_filesystem.root_hash(old_root).unwrap();

        let mut new_filesystem = old_filesystem;
        let new_root = new_filesystem.write(old_root, b"/value", b"new").unwrap();
        let second = plan_publication(&new_filesystem, new_root, 1).unwrap();
        let new_hash = new_filesystem.root_hash(new_root).unwrap();

        for prefix in 0..=PUBLICATION_STEPS {
            let mut disk = base.clone();
            for step in 0..prefix {
                apply_step(&second, step, &mut disk).unwrap();
            }
            disk.crash();
            let recovered = recover(&mut disk).unwrap().unwrap();
            let recovered_hash = recovered
                .filesystem
                .root_hash(recovered.capability)
                .unwrap();
            if prefix == PUBLICATION_STEPS {
                assert_eq!(recovered_hash, new_hash, "prefix {prefix}");
                assert_eq!(recovered.publication_generation, 2);
            } else {
                assert_eq!(recovered_hash, old_hash, "prefix {prefix}");
                assert_eq!(recovered.publication_generation, 1);
            }
        }
    }

    #[test]
    fn corrupt_newer_head_falls_back_to_the_previous_generation() {
        let (old_filesystem, old_root) = filesystem_with(b"/value", b"old");
        let first = plan_publication(&old_filesystem, old_root, 0).unwrap();
        let mut disk = CrashDisk::new();
        execute_publication(&first, &mut disk).unwrap();
        let mut new_filesystem = old_filesystem;
        let new_root = new_filesystem.write(old_root, b"/value", b"new").unwrap();
        let second = plan_publication(&new_filesystem, new_root, 1).unwrap();
        execute_publication(&second, &mut disk).unwrap();
        disk.volatile[HEAD_A_SECTOR as usize][HEAD_CHECKSUM_OFFSET] ^= 1;
        disk.durable = disk.volatile;

        let recovered = recover(&mut disk).unwrap().unwrap();
        assert_eq!(recovered.publication_generation, 1);
        assert_eq!(
            recovered.filesystem.read(recovered.capability, b"/value"),
            Ok(&b"old"[..])
        );
    }

    #[test]
    fn blank_media_has_no_invented_root() {
        assert!(recover(&mut CrashDisk::new()).unwrap().is_none());
    }
}
