#![no_std]

use sha2::{Digest, Sha256};

pub mod durable;

pub const MAX_CONTENTS: usize = 32;
pub const MAX_ROOTS: usize = 24;
pub const MAX_FILES: usize = 12;
pub const MAX_PATH_BYTES: usize = 48;
pub const MAX_FILE_BYTES: usize = 384;
pub const MAX_IMAGE_BYTES: usize = 8192;

const NO_ROOT: u8 = u8::MAX;
const IMAGE_MAGIC: [u8; 8] = *b"RWMFS001";
const IMAGE_SCHEMA: u16 = 1;
const IMAGE_HEADER_BYTES: usize = 52;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RootId(pub u8);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rights(u8);

impl Rights {
    pub const READ: Self = Self(1 << 0);
    pub const LIST: Self = Self(1 << 1);
    pub const WRITE: Self = Self(1 << 2);
    pub const READ_LIST: Self = Self(Self::READ.0 | Self::LIST.0);
    pub const ALL: Self = Self(Self::READ.0 | Self::LIST.0 | Self::WRITE.0);

    pub const fn contains(self, required: Self) -> bool {
        self.0 & required.0 == required.0
    }

    pub const fn intersect(self, requested: Self) -> Self {
        Self(self.0 & requested.0)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Capability {
    root: RootId,
    rights: Rights,
}

impl Capability {
    pub const fn root(self) -> RootId {
        self.root
    }

    pub const fn rights(self) -> Rights {
        self.rights
    }

    pub const fn attenuate(self, requested: Rights) -> Self {
        Self {
            root: self.root,
            rights: self.rights.intersect(requested),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    AccessDenied,
    InvalidCapability,
    InvalidPath,
    FileNotFound,
    FileTooLarge,
    DirectoryFull,
    ContentStoreFull,
    RootStoreFull,
    GenerationExhausted,
    HashCollision,
    CorruptRoot,
    ImageTooSmall,
    InvalidImage,
}

#[derive(Clone, Copy)]
struct Content {
    occupied: bool,
    hash: [u8; 32],
    length: u16,
    bytes: [u8; MAX_FILE_BYTES],
}

impl Content {
    const EMPTY: Self = Self {
        occupied: false,
        hash: [0; 32],
        length: 0,
        bytes: [0; MAX_FILE_BYTES],
    };
}

#[derive(Clone, Copy)]
struct DirectoryEntry {
    occupied: bool,
    path_length: u8,
    path: [u8; MAX_PATH_BYTES],
    content_hash: [u8; 32],
}

impl DirectoryEntry {
    const EMPTY: Self = Self {
        occupied: false,
        path_length: 0,
        path: [0; MAX_PATH_BYTES],
        content_hash: [0; 32],
    };

    fn path(&self) -> &[u8] {
        &self.path[..usize::from(self.path_length)]
    }
}

#[derive(Clone, Copy)]
struct Root {
    occupied: bool,
    parent: u8,
    generation: u64,
    entries: [DirectoryEntry; MAX_FILES],
    hash: [u8; 32],
}

impl Root {
    const EMPTY: Self = Self {
        occupied: false,
        parent: NO_ROOT,
        generation: 0,
        entries: [DirectoryEntry::EMPTY; MAX_FILES],
        hash: [0; 32],
    };
}

pub struct WorldFs {
    contents: [Content; MAX_CONTENTS],
    roots: [Root; MAX_ROOTS],
}

impl Default for WorldFs {
    fn default() -> Self {
        Self::new()
    }
}

impl WorldFs {
    pub fn new() -> Self {
        let mut filesystem = Self {
            contents: [Content::EMPTY; MAX_CONTENTS],
            roots: [Root::EMPTY; MAX_ROOTS],
        };
        let mut initial = Root {
            occupied: true,
            ..Root::EMPTY
        };
        initial.hash = hash_root(&initial);
        filesystem.roots[0] = initial;
        filesystem
    }

    pub const fn root_capability(&self) -> Capability {
        Capability {
            root: RootId(0),
            rights: Rights::ALL,
        }
    }

    pub fn root_hash(&self, capability: Capability) -> Result<[u8; 32], Error> {
        self.root(capability).map(|root| root.hash)
    }

    pub fn generation(&self, capability: Capability) -> Result<u64, Error> {
        self.root(capability).map(|root| root.generation)
    }

    pub fn read<'a>(&'a self, capability: Capability, path: &[u8]) -> Result<&'a [u8], Error> {
        require(capability, Rights::READ)?;
        validate_path(path)?;
        let root = self.root(capability)?;
        let entry = root
            .entries
            .iter()
            .find(|entry| entry.occupied && entry.path() == path)
            .ok_or(Error::FileNotFound)?;
        let content = self
            .contents
            .iter()
            .find(|content| content.occupied && content.hash == entry.content_hash)
            .ok_or(Error::CorruptRoot)?;
        Ok(&content.bytes[..usize::from(content.length)])
    }

    pub fn visit(
        &self,
        capability: Capability,
        mut visitor: impl FnMut(&[u8], usize),
    ) -> Result<(), Error> {
        require(capability, Rights::LIST)?;
        for entry in &self.root(capability)?.entries {
            if !entry.occupied {
                continue;
            }
            let content = self
                .contents
                .iter()
                .find(|content| content.occupied && content.hash == entry.content_hash)
                .ok_or(Error::CorruptRoot)?;
            visitor(entry.path(), usize::from(content.length));
        }
        Ok(())
    }

    pub fn write(
        &mut self,
        capability: Capability,
        path: &[u8],
        bytes: &[u8],
    ) -> Result<Capability, Error> {
        require(capability, Rights::WRITE)?;
        validate_path(path)?;
        if bytes.len() > MAX_FILE_BYTES {
            return Err(Error::FileTooLarge);
        }

        let parent = *self.root(capability)?;
        let generation = parent
            .generation
            .checked_add(1)
            .ok_or(Error::GenerationExhausted)?;
        let root_slot = self
            .roots
            .iter()
            .position(|root| !root.occupied)
            .ok_or(Error::RootStoreFull)?;
        let entry_slot = parent
            .entries
            .iter()
            .position(|entry| entry.occupied && entry.path() == path)
            .or_else(|| parent.entries.iter().position(|entry| !entry.occupied))
            .ok_or(Error::DirectoryFull)?;

        let content_hash = hash_content(bytes);
        let mut content_slot = None;
        let mut existing_content = false;
        for (index, content) in self.contents.iter().enumerate() {
            if !content.occupied {
                content_slot.get_or_insert(index);
                continue;
            }
            if content.hash != content_hash {
                continue;
            }
            if content.length as usize != bytes.len() || content.bytes[..bytes.len()] != *bytes {
                return Err(Error::HashCollision);
            }
            content_slot = Some(index);
            existing_content = true;
            break;
        }
        let content_slot = content_slot.ok_or(Error::ContentStoreFull)?;

        let mut next = parent;
        next.parent = capability.root.0;
        next.generation = generation;
        let mut entry = DirectoryEntry::EMPTY;
        entry.occupied = true;
        entry.path_length = path.len() as u8;
        entry.path[..path.len()].copy_from_slice(path);
        entry.content_hash = content_hash;
        next.entries[entry_slot] = entry;
        next.hash = hash_root(&next);

        if !existing_content {
            let mut content = Content::EMPTY;
            content.occupied = true;
            content.hash = content_hash;
            content.length = bytes.len() as u16;
            content.bytes[..bytes.len()].copy_from_slice(bytes);
            self.contents[content_slot] = content;
        }
        self.roots[root_slot] = next;

        Ok(Capability {
            root: RootId(root_slot as u8),
            rights: capability.rights,
        })
    }

    pub fn encoded_len(&self, capability: Capability) -> Result<usize, Error> {
        require(capability, Rights::READ_LIST)?;
        let root = self.root(capability)?;
        let mut length = IMAGE_HEADER_BYTES;
        for entry in root.entries.iter().filter(|entry| entry.occupied) {
            let content = self.content(entry.content_hash)?;
            length = length
                .checked_add(3)
                .and_then(|value| value.checked_add(entry.path().len()))
                .and_then(|value| value.checked_add(usize::from(content.length)))
                .ok_or(Error::ImageTooSmall)?;
        }
        if length > MAX_IMAGE_BYTES {
            return Err(Error::ImageTooSmall);
        }
        Ok(length)
    }

    pub fn encode(&self, capability: Capability, output: &mut [u8]) -> Result<usize, Error> {
        let required = self.encoded_len(capability)?;
        if output.len() < required {
            return Err(Error::ImageTooSmall);
        }
        let root = self.root(capability)?;
        output[..required].fill(0);
        output[..8].copy_from_slice(&IMAGE_MAGIC);
        output[8..10].copy_from_slice(&IMAGE_SCHEMA.to_le_bytes());
        output[10] = root.entries.iter().filter(|entry| entry.occupied).count() as u8;
        output[12..20].copy_from_slice(&root.generation.to_le_bytes());
        output[20..52].copy_from_slice(&root.hash);
        let mut cursor = IMAGE_HEADER_BYTES;
        for entry in root.entries.iter().filter(|entry| entry.occupied) {
            let content = self.content(entry.content_hash)?;
            output[cursor] = entry.path_length;
            output[cursor + 1..cursor + 3].copy_from_slice(&content.length.to_le_bytes());
            cursor += 3;
            output[cursor..cursor + entry.path().len()].copy_from_slice(entry.path());
            cursor += entry.path().len();
            let content_length = usize::from(content.length);
            output[cursor..cursor + content_length]
                .copy_from_slice(&content.bytes[..content_length]);
            cursor += content_length;
        }
        Ok(required)
    }

    pub fn decode(image: &[u8]) -> Result<(Self, Capability), Error> {
        if image.len() < IMAGE_HEADER_BYTES
            || image.len() > MAX_IMAGE_BYTES
            || image[..8] != IMAGE_MAGIC
            || u16::from_le_bytes([image[8], image[9]]) != IMAGE_SCHEMA
            || image[11] != 0
        {
            return Err(Error::InvalidImage);
        }
        let file_count = usize::from(image[10]);
        if file_count > MAX_FILES {
            return Err(Error::InvalidImage);
        }
        let generation =
            u64::from_le_bytes(image[12..20].try_into().map_err(|_| Error::InvalidImage)?);
        let expected_hash: [u8; 32] = image[20..52].try_into().map_err(|_| Error::InvalidImage)?;
        let mut filesystem = Self::new();
        let mut current = filesystem.root_capability();
        let mut cursor = IMAGE_HEADER_BYTES;
        for _ in 0..file_count {
            let entry_header = image.get(cursor..cursor + 3).ok_or(Error::InvalidImage)?;
            let path_length = usize::from(entry_header[0]);
            let content_length =
                usize::from(u16::from_le_bytes([entry_header[1], entry_header[2]]));
            cursor += 3;
            let path = image
                .get(cursor..cursor + path_length)
                .ok_or(Error::InvalidImage)?;
            cursor += path_length;
            let content = image
                .get(cursor..cursor + content_length)
                .ok_or(Error::InvalidImage)?;
            cursor += content_length;
            if filesystem.read(current, path) != Err(Error::FileNotFound) {
                return Err(Error::InvalidImage);
            }
            current = filesystem
                .write(current, path, content)
                .map_err(|_| Error::InvalidImage)?;
        }
        if cursor != image.len() {
            return Err(Error::InvalidImage);
        }

        let root = filesystem
            .roots
            .get_mut(usize::from(current.root.0))
            .ok_or(Error::InvalidImage)?;
        root.parent = NO_ROOT;
        root.generation = generation;
        root.hash = hash_root(root);
        if root.hash != expected_hash {
            return Err(Error::InvalidImage);
        }
        Ok((filesystem, current))
    }

    fn root(&self, capability: Capability) -> Result<&Root, Error> {
        let root = self
            .roots
            .get(usize::from(capability.root.0))
            .filter(|root| root.occupied)
            .ok_or(Error::InvalidCapability)?;
        if root.hash != hash_root(root) {
            return Err(Error::CorruptRoot);
        }
        Ok(root)
    }

    fn content(&self, hash: [u8; 32]) -> Result<&Content, Error> {
        self.contents
            .iter()
            .find(|content| content.occupied && content.hash == hash)
            .ok_or(Error::CorruptRoot)
    }

    #[cfg(test)]
    fn used_contents(&self) -> usize {
        self.contents
            .iter()
            .filter(|content| content.occupied)
            .count()
    }
}

fn require(capability: Capability, rights: Rights) -> Result<(), Error> {
    if capability.rights.contains(rights) {
        Ok(())
    } else {
        Err(Error::AccessDenied)
    }
}

fn validate_path(path: &[u8]) -> Result<(), Error> {
    if path.len() < 2
        || path.len() > MAX_PATH_BYTES
        || path[0] != b'/'
        || path.iter().any(|byte| {
            !matches!(
                byte,
                b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'/' | b'_' | b'-' | b'.'
            )
        })
    {
        return Err(Error::InvalidPath);
    }
    Ok(())
}

fn hash_content(bytes: &[u8]) -> [u8; 32] {
    let mut hash = Sha256::new();
    hash.update(b"RWM-WORLDFS-CONTENT-v1");
    hash.update((bytes.len() as u64).to_le_bytes());
    hash.update(bytes);
    hash.finalize().into()
}

fn hash_root(root: &Root) -> [u8; 32] {
    let mut hash = Sha256::new();
    hash.update(b"RWM-WORLDFS-ROOT-v1");
    for entry in root.entries.iter().filter(|entry| entry.occupied) {
        hash.update(entry.path_length.to_le_bytes());
        hash.update(entry.path());
        hash.update(entry.content_hash);
    }
    hash.finalize().into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_write_creates_a_new_root_and_preserves_the_snapshot() {
        let mut filesystem = WorldFs::new();
        let before = filesystem.root_capability();
        let after = filesystem.write(before, b"/hello", b"world").unwrap();

        assert_eq!(filesystem.read(before, b"/hello"), Err(Error::FileNotFound));
        assert_eq!(filesystem.read(after, b"/hello"), Ok(&b"world"[..]));
        assert_eq!(filesystem.generation(before), Ok(0));
        assert_eq!(filesystem.generation(after), Ok(1));
        assert_ne!(
            filesystem.root_hash(before).unwrap(),
            filesystem.root_hash(after).unwrap()
        );
    }

    #[test]
    fn identical_bytes_share_one_immutable_content_object() {
        let mut filesystem = WorldFs::new();
        let root = filesystem.root_capability();
        let first = filesystem.write(root, b"/a", b"same").unwrap();
        let second = filesystem.write(first, b"/b", b"same").unwrap();

        assert_eq!(filesystem.used_contents(), 1);
        assert_eq!(filesystem.read(second, b"/a"), Ok(&b"same"[..]));
        assert_eq!(filesystem.read(second, b"/b"), Ok(&b"same"[..]));
    }

    #[test]
    fn attenuated_capabilities_cannot_regain_write_authority() {
        let mut filesystem = WorldFs::new();
        let root = filesystem.root_capability();
        let read_only = root.attenuate(Rights::READ);

        assert_eq!(
            filesystem.write(read_only, b"/denied", b"value"),
            Err(Error::AccessDenied)
        );
        assert_eq!(read_only.rights(), Rights::READ);
    }

    #[test]
    fn failed_bounded_write_does_not_consume_a_root() {
        let mut filesystem = WorldFs::new();
        let mut current = filesystem.root_capability();
        for generation in 1..MAX_ROOTS {
            current = filesystem
                .write(current, b"/counter", &[generation as u8])
                .unwrap();
        }
        let last_hash = filesystem.root_hash(current).unwrap();

        assert_eq!(
            filesystem.write(current, b"/counter", b"overflow"),
            Err(Error::RootStoreFull)
        );
        assert_eq!(filesystem.root_hash(current), Ok(last_hash));
        assert_eq!(
            filesystem.read(current, b"/counter"),
            Ok(&[(MAX_ROOTS - 1) as u8][..])
        );
    }

    #[test]
    fn malformed_or_oversized_names_are_rejected() {
        let mut filesystem = WorldFs::new();
        let root = filesystem.root_capability();

        assert_eq!(
            filesystem.write(root, b"relative", b"value"),
            Err(Error::InvalidPath)
        );
        assert_eq!(
            filesystem.write(root, b"/contains space", b"value"),
            Err(Error::InvalidPath)
        );
    }

    #[test]
    fn canonical_image_round_trip_preserves_view_hash_and_generation() {
        let mut filesystem = WorldFs::new();
        let root = filesystem.root_capability();
        let first = filesystem.write(root, b"/a", b"alpha").unwrap();
        let current = filesystem.write(first, b"/b", b"beta").unwrap();
        let mut image = [0_u8; MAX_IMAGE_BYTES];
        let length = filesystem.encode(current, &mut image).unwrap();

        let (recovered, recovered_root) = WorldFs::decode(&image[..length]).unwrap();
        assert_eq!(
            recovered.root_hash(recovered_root),
            filesystem.root_hash(current)
        );
        assert_eq!(
            recovered.generation(recovered_root),
            filesystem.generation(current)
        );
        assert_eq!(recovered.read(recovered_root, b"/a"), Ok(&b"alpha"[..]));
        assert_eq!(recovered.read(recovered_root, b"/b"), Ok(&b"beta"[..]));
    }

    #[test]
    fn image_corruption_and_duplicate_paths_are_rejected() {
        let mut filesystem = WorldFs::new();
        let root = filesystem.root_capability();
        let current = filesystem.write(root, b"/a", b"alpha").unwrap();
        let mut image = [0_u8; MAX_IMAGE_BYTES];
        let length = filesystem.encode(current, &mut image).unwrap();

        image[20] ^= 1;
        assert!(matches!(
            WorldFs::decode(&image[..length]),
            Err(Error::InvalidImage)
        ));
        image[20] ^= 1;

        let entry_length = length - IMAGE_HEADER_BYTES;
        image[10] = 2;
        image.copy_within(
            IMAGE_HEADER_BYTES..length,
            IMAGE_HEADER_BYTES + entry_length,
        );
        let duplicate_length = length + entry_length;
        assert!(matches!(
            WorldFs::decode(&image[..duplicate_length]),
            Err(Error::InvalidImage)
        ));
    }
}
