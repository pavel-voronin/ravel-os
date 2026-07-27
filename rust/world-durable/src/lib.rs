#![no_std]

use sha2::{Digest, Sha256};
use world_user_runtime::{EXPECTED_OBSERVATION, WorldTrace, run_guided_world};

pub const SECTOR_SIZE: usize = 512;
pub const HEAD_A_SECTOR: u64 = 0;
pub const HEAD_B_SECTOR: u64 = 1;
pub const RECORD_START_SECTOR: u64 = 8;
pub const MAX_RECORDS: u64 = 56;
pub const REQUIRED_SECTORS: u64 = RECORD_START_SECTOR + MAX_RECORDS;
pub const MAX_GENERATION: u64 = MAX_RECORDS - 1;

const ROOT_MAGIC: [u8; 8] = *b"RWROOT01";
const HEAD_MAGIC: [u8; 8] = *b"RWHEAD01";
const SCHEMA_VERSION: u16 = 1;
const ROOT_HASH_OFFSET: usize = 32;
const HEAD_CHECKSUM_OFFSET: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Branch {
    A = 1,
    B = 2,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum ExternalOutcome {
    None = 0,
    Succeeded = 1,
    KnownFailure = 2,
    Ambiguous = 3,
}

impl ExternalOutcome {
    fn decode(raw: u8) -> Result<Self, Error> {
        match raw {
            0 => Ok(Self::None),
            1 => Ok(Self::Succeeded),
            2 => Ok(Self::KnownFailure),
            3 => Ok(Self::Ambiguous),
            _ => Err(Error::InvalidRecord),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DurableState {
    pub state_before: u64,
    pub observation: u64,
    pub state_after: u64,
    pub fault_state_before: u64,
    pub fault_state_after: u64,
    pub branch_a_state: u64,
    pub branch_b_state: u64,
    pub frontier_position: u64,
    pub claim_owner: Option<Branch>,
    pub intent: u64,
    pub dispatch_started: bool,
    pub outcome: ExternalOutcome,
    pub provenance_parent_state: u64,
    pub provenance_observation: u64,
}

impl DurableState {
    pub const fn initial() -> Self {
        Self {
            state_before: 7,
            observation: 0,
            state_after: 7,
            fault_state_before: 7,
            fault_state_after: 7,
            branch_a_state: 7,
            branch_b_state: 7,
            frontier_position: 0,
            claim_owner: None,
            intent: 0,
            dispatch_started: false,
            outcome: ExternalOutcome::None,
            provenance_parent_state: 7,
            provenance_observation: 0,
        }
    }

    pub fn guided() -> Self {
        Self::from_trace(run_guided_world(EXPECTED_OBSERVATION))
    }

    pub fn from_trace(trace: WorldTrace) -> Self {
        Self {
            state_before: trace.state_before as u64,
            observation: trace.observation as u64,
            state_after: trace.state_after as u64,
            fault_state_before: trace.fault_state_before as u64,
            fault_state_after: trace.fault_state_after as u64,
            branch_a_state: trace.branch_a_state as u64,
            branch_b_state: trace.branch_b_state as u64,
            frontier_position: 0,
            claim_owner: None,
            intent: trace.reversible_intent as u64,
            dispatch_started: false,
            outcome: ExternalOutcome::None,
            provenance_parent_state: trace.provenance_parent_state as u64,
            provenance_observation: trace.provenance_observation as u64,
        }
    }

    pub fn validate(&self) -> Result<(), Error> {
        if self
            .state_before
            .checked_add(self.observation)
            .is_none_or(|expected| expected != self.state_after)
            || self.fault_state_before != self.state_after
            || self.fault_state_after != self.fault_state_before
            || self.branch_a_state != self.state_after
            || self.branch_b_state != self.state_after
            || self.provenance_parent_state != self.state_before
            || self.provenance_observation != self.observation
            || self.intent
                != self
                    .observation
                    .checked_mul(10)
                    .ok_or(Error::InvalidState)?
        {
            return Err(Error::InvalidState);
        }

        match (self.frontier_position, self.claim_owner) {
            (0, None) | (1, Some(_)) => {}
            _ => return Err(Error::InvalidState),
        }

        if (self.dispatch_started || self.outcome != ExternalOutcome::None)
            && self.claim_owner.is_none()
        {
            return Err(Error::InvalidState);
        }
        if self.outcome != ExternalOutcome::None && !self.dispatch_started {
            return Err(Error::InvalidState);
        }
        Ok(())
    }

    pub fn claim_frontier(&self, branch: Branch) -> Result<Self, Error> {
        self.validate()?;
        if self.frontier_position != 0 {
            return Err(Error::FrontierAlreadyClaimed);
        }
        let mut next = *self;
        next.frontier_position = 1;
        next.claim_owner = Some(branch);
        Ok(next)
    }

    pub fn start_dispatch(&self, branch: Branch) -> Result<Self, Error> {
        self.validate()?;
        if self.claim_owner != Some(branch) {
            return Err(Error::NotClaimOwner);
        }
        if self.dispatch_started {
            return Err(Error::DispatchAlreadyStarted);
        }
        let mut next = *self;
        next.dispatch_started = true;
        Ok(next)
    }

    pub fn record_outcome(&self, branch: Branch, outcome: ExternalOutcome) -> Result<Self, Error> {
        self.validate()?;
        if self.claim_owner != Some(branch) {
            return Err(Error::NotClaimOwner);
        }
        if !self.dispatch_started {
            return Err(Error::DispatchNotStarted);
        }
        if outcome == ExternalOutcome::None || self.outcome != ExternalOutcome::None {
            return Err(Error::InvalidOutcome);
        }
        let mut next = *self;
        next.outcome = outcome;
        Ok(next)
    }

    pub fn adapter_call_authorized(&self, branch: Branch) -> bool {
        self.validate().is_ok()
            && self.claim_owner == Some(branch)
            && self.dispatch_started
            && self.outcome == ExternalOutcome::None
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Recovered {
    pub generation: u64,
    pub slot: Branch,
    pub root_hash: [u8; 32],
    pub state: DurableState,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PublicationPlan {
    generation: u64,
    slot: Branch,
    record_sector: u64,
    root_hash: [u8; 32],
    record: [u8; SECTOR_SIZE],
    head: [u8; SECTOR_SIZE],
}

impl PublicationPlan {
    pub const fn generation(&self) -> u64 {
        self.generation
    }

    pub const fn slot(&self) -> Branch {
        self.slot
    }

    pub const fn root_hash(&self) -> [u8; 32] {
        self.root_hash
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    Io,
    InvalidState,
    InvalidRecord,
    InvalidHead,
    NoRecoverableHead,
    StorageExhausted,
    GenerationOverflow,
    StaleBase,
    FrontierAlreadyClaimed,
    NotClaimOwner,
    DispatchAlreadyStarted,
    DispatchNotStarted,
    InvalidOutcome,
    InvalidCrashBoundary,
}

pub trait BlockDevice {
    fn read_sector(&mut self, sector: u64, bytes: &mut [u8; SECTOR_SIZE]) -> Result<(), Error>;
    fn write_sector(&mut self, sector: u64, bytes: &[u8; SECTOR_SIZE]) -> Result<(), Error>;
    fn flush(&mut self) -> Result<(), Error>;
}

pub fn recover(device: &mut impl BlockDevice) -> Result<Option<Recovered>, Error> {
    let a = read_candidate(device, HEAD_A_SECTOR, Branch::A);
    let b = read_candidate(device, HEAD_B_SECTOR, Branch::B);

    match (a, b) {
        (Ok(left), Ok(right)) => {
            if left.generation >= right.generation {
                Ok(Some(left))
            } else {
                Ok(Some(right))
            }
        }
        (Ok(candidate), Err(_)) | (Err(_), Ok(candidate)) => Ok(Some(candidate)),
        (Err(Error::NoRecoverableHead), Err(Error::NoRecoverableHead)) => Ok(None),
        (Err(_), Err(_)) => Err(Error::NoRecoverableHead),
    }
}

pub fn plan_publication(
    current: Option<Recovered>,
    before: Option<DurableState>,
    after: DurableState,
) -> Result<PublicationPlan, Error> {
    after.validate()?;

    let (generation, slot) = match current {
        None => {
            if before.is_some() {
                return Err(Error::StaleBase);
            }
            (0, Branch::A)
        }
        Some(recovered) => {
            if before != Some(recovered.state) {
                return Err(Error::StaleBase);
            }
            if recovered.generation >= MAX_GENERATION {
                return Err(Error::GenerationOverflow);
            }
            (
                recovered.generation + 1,
                match recovered.slot {
                    Branch::A => Branch::B,
                    Branch::B => Branch::A,
                },
            )
        }
    };

    let record_sector = RECORD_START_SECTOR
        .checked_add(generation)
        .filter(|sector| *sector < REQUIRED_SECTORS)
        .ok_or(Error::StorageExhausted)?;
    let record = encode_record(generation, &after);
    let root_hash = hash(&record);
    let head = encode_head(slot, generation, record_sector, root_hash);

    Ok(PublicationPlan {
        generation,
        slot,
        record_sector,
        root_hash,
        record,
        head,
    })
}

pub fn execute_publication(
    device: &mut impl BlockDevice,
    plan: &PublicationPlan,
) -> Result<(), Error> {
    execute_publication_prefix(device, plan, 4)
}

pub fn execute_publication_prefix(
    device: &mut impl BlockDevice,
    plan: &PublicationPlan,
    completed_steps: u8,
) -> Result<(), Error> {
    if completed_steps > 4 {
        return Err(Error::InvalidCrashBoundary);
    }
    if completed_steps >= 1 {
        device.write_sector(plan.record_sector, &plan.record)?;
    }
    if completed_steps >= 2 {
        device.flush()?;
    }
    if completed_steps >= 3 {
        let sector = match plan.slot {
            Branch::A => HEAD_A_SECTOR,
            Branch::B => HEAD_B_SECTOR,
        };
        device.write_sector(sector, &plan.head)?;
    }
    if completed_steps >= 4 {
        device.flush()?;
    }
    Ok(())
}

fn read_candidate(
    device: &mut impl BlockDevice,
    head_sector: u64,
    expected_slot: Branch,
) -> Result<Recovered, Error> {
    let mut head = [0; SECTOR_SIZE];
    device.read_sector(head_sector, &mut head)?;
    if head.iter().all(|byte| *byte == 0) {
        return Err(Error::NoRecoverableHead);
    }
    let (slot, generation, record_sector, expected_root_hash) = decode_head(&head)?;
    if slot != expected_slot
        || !(RECORD_START_SECTOR..REQUIRED_SECTORS).contains(&record_sector)
        || generation > MAX_GENERATION
        || record_sector != RECORD_START_SECTOR + generation
    {
        return Err(Error::InvalidHead);
    }

    let mut record = [0; SECTOR_SIZE];
    device.read_sector(record_sector, &mut record)?;
    if hash(&record) != expected_root_hash {
        return Err(Error::InvalidRecord);
    }
    let (record_generation, state) = decode_record(&record)?;
    if record_generation != generation {
        return Err(Error::InvalidRecord);
    }
    state.validate()?;

    Ok(Recovered {
        generation,
        slot,
        root_hash: expected_root_hash,
        state,
    })
}

fn encode_record(generation: u64, state: &DurableState) -> [u8; SECTOR_SIZE] {
    let mut bytes = [0; SECTOR_SIZE];
    bytes[0..8].copy_from_slice(&ROOT_MAGIC);
    write_u16(&mut bytes, 8, SCHEMA_VERSION);
    write_u64(&mut bytes, 16, generation);
    write_u64(&mut bytes, 24, state.state_before);
    write_u64(&mut bytes, 32, state.observation);
    write_u64(&mut bytes, 40, state.state_after);
    write_u64(&mut bytes, 48, state.fault_state_before);
    write_u64(&mut bytes, 56, state.fault_state_after);
    write_u64(&mut bytes, 64, state.branch_a_state);
    write_u64(&mut bytes, 72, state.branch_b_state);
    write_u64(&mut bytes, 80, state.frontier_position);
    bytes[88] = state.claim_owner.map_or(0, |branch| branch as u8);
    bytes[89] = u8::from(state.dispatch_started);
    bytes[90] = state.outcome as u8;
    write_u64(&mut bytes, 96, state.intent);
    write_u64(&mut bytes, 104, state.provenance_parent_state);
    write_u64(&mut bytes, 112, state.provenance_observation);
    bytes
}

fn decode_record(bytes: &[u8; SECTOR_SIZE]) -> Result<(u64, DurableState), Error> {
    if bytes[0..8] != ROOT_MAGIC
        || read_u16(bytes, 8) != SCHEMA_VERSION
        || bytes[10..16].iter().any(|byte| *byte != 0)
        || bytes[91..96].iter().any(|byte| *byte != 0)
        || bytes[120..].iter().any(|byte| *byte != 0)
    {
        return Err(Error::InvalidRecord);
    }
    let claim_owner = match bytes[88] {
        0 => None,
        1 => Some(Branch::A),
        2 => Some(Branch::B),
        _ => return Err(Error::InvalidRecord),
    };
    let dispatch_started = match bytes[89] {
        0 => false,
        1 => true,
        _ => return Err(Error::InvalidRecord),
    };

    Ok((
        read_u64(bytes, 16),
        DurableState {
            state_before: read_u64(bytes, 24),
            observation: read_u64(bytes, 32),
            state_after: read_u64(bytes, 40),
            fault_state_before: read_u64(bytes, 48),
            fault_state_after: read_u64(bytes, 56),
            branch_a_state: read_u64(bytes, 64),
            branch_b_state: read_u64(bytes, 72),
            frontier_position: read_u64(bytes, 80),
            claim_owner,
            dispatch_started,
            outcome: ExternalOutcome::decode(bytes[90])?,
            intent: read_u64(bytes, 96),
            provenance_parent_state: read_u64(bytes, 104),
            provenance_observation: read_u64(bytes, 112),
        },
    ))
}

fn encode_head(
    slot: Branch,
    generation: u64,
    record_sector: u64,
    root_hash: [u8; 32],
) -> [u8; SECTOR_SIZE] {
    let mut bytes = [0; SECTOR_SIZE];
    bytes[0..8].copy_from_slice(&HEAD_MAGIC);
    write_u16(&mut bytes, 8, SCHEMA_VERSION);
    bytes[10] = slot as u8;
    write_u64(&mut bytes, 16, generation);
    write_u64(&mut bytes, 24, record_sector);
    bytes[ROOT_HASH_OFFSET..ROOT_HASH_OFFSET + 32].copy_from_slice(&root_hash);
    let checksum = hash(&bytes);
    bytes[HEAD_CHECKSUM_OFFSET..HEAD_CHECKSUM_OFFSET + 32].copy_from_slice(&checksum);
    bytes
}

fn decode_head(bytes: &[u8; SECTOR_SIZE]) -> Result<(Branch, u64, u64, [u8; 32]), Error> {
    if bytes[0..8] != HEAD_MAGIC
        || read_u16(bytes, 8) != SCHEMA_VERSION
        || bytes[11..16].iter().any(|byte| *byte != 0)
        || bytes[96..].iter().any(|byte| *byte != 0)
    {
        return Err(Error::InvalidHead);
    }
    let slot = match bytes[10] {
        1 => Branch::A,
        2 => Branch::B,
        _ => return Err(Error::InvalidHead),
    };
    let mut expected_checksum = [0; 32];
    expected_checksum.copy_from_slice(&bytes[HEAD_CHECKSUM_OFFSET..HEAD_CHECKSUM_OFFSET + 32]);
    let mut checksum_input = *bytes;
    checksum_input[HEAD_CHECKSUM_OFFSET..HEAD_CHECKSUM_OFFSET + 32].fill(0);
    if hash(&checksum_input) != expected_checksum {
        return Err(Error::InvalidHead);
    }
    let mut root_hash = [0; 32];
    root_hash.copy_from_slice(&bytes[ROOT_HASH_OFFSET..ROOT_HASH_OFFSET + 32]);
    Ok((slot, read_u64(bytes, 16), read_u64(bytes, 24), root_hash))
}

fn hash(bytes: &[u8]) -> [u8; 32] {
    Sha256::digest(bytes).into()
}

fn write_u16(bytes: &mut [u8], offset: usize, value: u16) {
    bytes[offset..offset + 2].copy_from_slice(&value.to_le_bytes());
}

fn read_u16(bytes: &[u8], offset: usize) -> u16 {
    u16::from_le_bytes(bytes[offset..offset + 2].try_into().expect("fixed slice"))
}

fn write_u64(bytes: &mut [u8], offset: usize, value: u64) {
    bytes[offset..offset + 8].copy_from_slice(&value.to_le_bytes());
}

fn read_u64(bytes: &[u8], offset: usize) -> u64 {
    u64::from_le_bytes(bytes[offset..offset + 8].try_into().expect("fixed slice"))
}

#[cfg(test)]
mod tests {
    extern crate std;

    use super::*;

    #[derive(Clone)]
    struct MemoryDisk {
        stable: [[u8; SECTOR_SIZE]; REQUIRED_SECTORS as usize],
        volatile: [[u8; SECTOR_SIZE]; REQUIRED_SECTORS as usize],
    }

    impl MemoryDisk {
        fn new() -> Self {
            Self {
                stable: [[0; SECTOR_SIZE]; REQUIRED_SECTORS as usize],
                volatile: [[0; SECTOR_SIZE]; REQUIRED_SECTORS as usize],
            }
        }

        fn crash(&mut self) {
            self.volatile = self.stable;
        }

        fn corrupt_stable_byte(&mut self, sector: u64, offset: usize) {
            self.stable[sector as usize][offset] ^= 0xff;
            self.volatile = self.stable;
        }
    }

    impl BlockDevice for MemoryDisk {
        fn read_sector(&mut self, sector: u64, bytes: &mut [u8; SECTOR_SIZE]) -> Result<(), Error> {
            *bytes = *self.volatile.get(sector as usize).ok_or(Error::Io)?;
            Ok(())
        }

        fn write_sector(&mut self, sector: u64, bytes: &[u8; SECTOR_SIZE]) -> Result<(), Error> {
            *self.volatile.get_mut(sector as usize).ok_or(Error::Io)? = *bytes;
            Ok(())
        }

        fn flush(&mut self) -> Result<(), Error> {
            self.stable = self.volatile;
            Ok(())
        }
    }

    fn publish(
        disk: &mut MemoryDisk,
        before: Option<DurableState>,
        after: DurableState,
    ) -> Recovered {
        let plan = plan_publication(recover(disk).unwrap(), before, after).unwrap();
        execute_publication(disk, &plan).unwrap();
        recover(disk).unwrap().unwrap()
    }

    #[test]
    fn all_crash_prefixes_recover_exactly_before_or_after() {
        let initial = DurableState::guided();
        let mut baseline = MemoryDisk::new();
        let first = publish(&mut baseline, None, initial);
        let claimed = first.state.claim_frontier(Branch::A).unwrap();
        let plan = plan_publication(Some(first), Some(first.state), claimed).unwrap();

        for completed_steps in 0..=4 {
            let mut crashed = baseline.clone();
            execute_publication_prefix(&mut crashed, &plan, completed_steps).unwrap();
            crashed.crash();
            let recovered = recover(&mut crashed).unwrap().unwrap();
            let expected = if completed_steps < 4 {
                first.state
            } else {
                claimed
            };
            assert_eq!(recovered.state, expected, "step {completed_steps}");
        }
    }

    #[test]
    fn corrupted_newest_head_falls_back_to_previous_generation() {
        let mut disk = MemoryDisk::new();
        let first = publish(&mut disk, None, DurableState::guided());
        let second_state = first.state.claim_frontier(Branch::A).unwrap();
        let second = publish(&mut disk, Some(first.state), second_state);
        assert_eq!(second.slot, Branch::B);

        disk.corrupt_stable_byte(HEAD_B_SECTOR, HEAD_CHECKSUM_OFFSET);
        let recovered = recover(&mut disk).unwrap().unwrap();
        assert_eq!(recovered.generation, first.generation);
        assert_eq!(recovered.state, first.state);
    }

    #[test]
    fn competing_branches_cannot_both_claim_one_frontier() {
        let base = DurableState::guided();
        let a = base.claim_frontier(Branch::A).unwrap();
        let b = base.claim_frontier(Branch::B).unwrap();
        let mut disk = MemoryDisk::new();
        let first = publish(&mut disk, None, base);
        let winner = publish(&mut disk, Some(first.state), a);

        assert_eq!(
            plan_publication(Some(winner), Some(base), b),
            Err(Error::StaleBase)
        );
        assert_eq!(
            winner.state.claim_frontier(Branch::B),
            Err(Error::FrontierAlreadyClaimed)
        );
    }

    #[test]
    fn adapter_requires_durable_dispatch_started_and_ambiguous_is_terminal() {
        let base = DurableState::guided();
        let claimed = base.claim_frontier(Branch::A).unwrap();
        assert!(!claimed.adapter_call_authorized(Branch::A));

        let started = claimed.start_dispatch(Branch::A).unwrap();
        assert!(started.adapter_call_authorized(Branch::A));
        let ambiguous = started
            .record_outcome(Branch::A, ExternalOutcome::Ambiguous)
            .unwrap();
        assert!(!ambiguous.adapter_call_authorized(Branch::A));
        assert_eq!(
            ambiguous.record_outcome(Branch::A, ExternalOutcome::Succeeded),
            Err(Error::InvalidOutcome)
        );
    }

    #[test]
    fn identical_replay_produces_identical_content_hash() {
        fn replay() -> [u8; 32] {
            let base = DurableState::guided();
            let claimed = base.claim_frontier(Branch::A).unwrap();
            let started = claimed.start_dispatch(Branch::A).unwrap();
            let outcome = started
                .record_outcome(Branch::A, ExternalOutcome::Succeeded)
                .unwrap();
            plan_publication(None, None, outcome).unwrap().root_hash()
        }

        assert_eq!(replay(), replay());
    }

    #[test]
    fn invalid_state_and_stale_base_fail_before_any_io_plan_exists() {
        let mut invalid = DurableState::guided();
        invalid.state_after += 1;
        assert_eq!(
            plan_publication(None, None, invalid),
            Err(Error::InvalidState)
        );

        let current = Recovered {
            generation: 0,
            slot: Branch::A,
            root_hash: [0; 32],
            state: DurableState::guided(),
        };
        assert_eq!(
            plan_publication(Some(current), Some(DurableState::initial()), current.state),
            Err(Error::StaleBase)
        );
    }
}
