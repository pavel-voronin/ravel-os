#![no_std]

use core::ops::{BitOr, BitOrAssign};

pub const MAX_TASKS: usize = 8;
pub const CAP_SLOTS_PER_TASK: usize = 8;
pub const MAX_CAPABILITY_NODES: usize = MAX_TASKS * CAP_SLOTS_PER_TASK;

pub type TaskId = u8;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ObjectId(u16);

impl ObjectId {
    pub const fn new(raw: u16) -> Self {
        Self(raw)
    }

    pub const fn raw(self) -> u16 {
        self.0
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ObjectKind {
    Frame,
    AddressSpace,
    Task,
    Endpoint,
    Irq,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Rights(u16);

impl Rights {
    pub const NONE: Self = Self(0);
    pub const READ: Self = Self(1 << 0);
    pub const WRITE: Self = Self(1 << 1);
    pub const MAP: Self = Self(1 << 2);
    pub const SEND: Self = Self(1 << 3);
    pub const RECEIVE: Self = Self(1 << 4);
    pub const CONTROL: Self = Self(1 << 5);
    pub const ACK_IRQ: Self = Self(1 << 6);

    pub const fn bits(self) -> u16 {
        self.0
    }

    pub const fn contains(self, required: Self) -> bool {
        self.0 & required.0 == required.0
    }

    pub const fn is_subset_of(self, parent: Self) -> bool {
        parent.contains(self)
    }
}

impl BitOr for Rights {
    type Output = Self;

    fn bitor(self, rhs: Self) -> Self::Output {
        Self(self.0 | rhs.0)
    }
}

impl BitOrAssign for Rights {
    fn bitor_assign(&mut self, rhs: Self) {
        self.0 |= rhs.0;
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Handle(u32);

impl Handle {
    pub const fn from_raw(raw: u32) -> Self {
        Self(raw)
    }

    pub const fn raw(self) -> u32 {
        self.0
    }

    const fn new(slot: usize, generation: u16) -> Self {
        Self(((generation as u32) << 16) | slot as u32)
    }

    const fn slot(self) -> usize {
        (self.0 & 0xffff) as usize
    }

    const fn generation(self) -> u16 {
        (self.0 >> 16) as u16
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CapabilityError {
    InvalidTask,
    InvalidHandle,
    WrongObjectKind,
    MissingRight,
    RightsAmplification,
    InvalidRightsForObject,
    TableFull,
    LineageFull,
    RevocationBudgetExceeded,
}

#[derive(Clone, Copy)]
struct Capability {
    object: ObjectId,
    kind: ObjectKind,
    rights: Rights,
    node: u16,
}

#[derive(Clone, Copy)]
struct Slot {
    generation: u16,
    capability: Option<Capability>,
}

impl Slot {
    const EMPTY: Self = Self {
        generation: 1,
        capability: None,
    };
}

#[derive(Clone, Copy)]
struct LineageNode {
    allocated: bool,
    parent: Option<u16>,
}

impl LineageNode {
    const EMPTY: Self = Self {
        allocated: false,
        parent: None,
    };
}

pub struct CapabilitySystem {
    tables: [[Slot; CAP_SLOTS_PER_TASK]; MAX_TASKS],
    lineage: [LineageNode; MAX_CAPABILITY_NODES],
    next_node: usize,
}

impl Default for CapabilitySystem {
    fn default() -> Self {
        Self::new()
    }
}

impl CapabilitySystem {
    pub const fn new() -> Self {
        Self {
            tables: [[Slot::EMPTY; CAP_SLOTS_PER_TASK]; MAX_TASKS],
            lineage: [LineageNode::EMPTY; MAX_CAPABILITY_NODES],
            next_node: 0,
        }
    }

    pub fn bootstrap(
        &mut self,
        task: TaskId,
        object: ObjectId,
        kind: ObjectKind,
        rights: Rights,
    ) -> Result<Handle, CapabilityError> {
        self.install(task, object, kind, rights, None)
    }

    pub fn authorize(
        &self,
        task: TaskId,
        handle: Handle,
        expected_kind: ObjectKind,
        required: Rights,
    ) -> Result<ObjectId, CapabilityError> {
        let capability = self.resolve(task, handle)?;
        if capability.kind != expected_kind {
            return Err(CapabilityError::WrongObjectKind);
        }
        if !capability.rights.contains(required) {
            return Err(CapabilityError::MissingRight);
        }
        Ok(capability.object)
    }

    pub fn attenuate(
        &mut self,
        task: TaskId,
        source: Handle,
        rights: Rights,
    ) -> Result<Handle, CapabilityError> {
        let parent = self.resolve(task, source)?;
        if !rights.is_subset_of(parent.rights) {
            return Err(CapabilityError::RightsAmplification);
        }
        self.install(task, parent.object, parent.kind, rights, Some(parent.node))
    }

    pub fn transfer(
        &mut self,
        source_task: TaskId,
        source: Handle,
        destination_task: TaskId,
        rights: Rights,
    ) -> Result<Handle, CapabilityError> {
        let parent = self.resolve(source_task, source)?;
        if !rights.is_subset_of(parent.rights) {
            return Err(CapabilityError::RightsAmplification);
        }
        self.install(
            destination_task,
            parent.object,
            parent.kind,
            rights,
            Some(parent.node),
        )
    }

    pub fn delete(&mut self, task: TaskId, handle: Handle) -> Result<(), CapabilityError> {
        self.resolve(task, handle)?;
        self.remove_slot(task as usize, handle.slot());
        Ok(())
    }

    pub fn revoke_descendants(
        &mut self,
        task: TaskId,
        authority: Handle,
        budget: usize,
    ) -> Result<usize, CapabilityError> {
        let ancestor = self.resolve(task, authority)?.node;
        let mut required = 0;

        for table in &self.tables {
            for slot in table {
                if let Some(capability) = slot.capability
                    && self.is_descendant(capability.node, ancestor)
                {
                    required += 1;
                }
            }
        }

        if required > budget {
            return Err(CapabilityError::RevocationBudgetExceeded);
        }

        let mut removed = 0;
        for task_index in 0..MAX_TASKS {
            for slot_index in 0..CAP_SLOTS_PER_TASK {
                let is_descendant = self.tables[task_index][slot_index]
                    .capability
                    .is_some_and(|capability| self.is_descendant(capability.node, ancestor));
                if is_descendant {
                    self.remove_slot(task_index, slot_index);
                    removed += 1;
                }
            }
        }
        Ok(removed)
    }

    pub fn rights(&self, task: TaskId, handle: Handle) -> Result<Rights, CapabilityError> {
        Ok(self.resolve(task, handle)?.rights)
    }

    pub fn active_capabilities(&self) -> usize {
        self.tables
            .iter()
            .flat_map(|table| table.iter())
            .filter(|slot| slot.capability.is_some())
            .count()
    }

    fn install(
        &mut self,
        task: TaskId,
        object: ObjectId,
        kind: ObjectKind,
        rights: Rights,
        parent: Option<u16>,
    ) -> Result<Handle, CapabilityError> {
        let task_index = self.task_index(task)?;
        if !rights.is_subset_of(allowed_rights(kind)) {
            return Err(CapabilityError::InvalidRightsForObject);
        }
        let slot_index = self.tables[task_index]
            .iter()
            .position(|slot| slot.capability.is_none() && slot.generation != u16::MAX)
            .ok_or(CapabilityError::TableFull)?;
        if self.next_node >= MAX_CAPABILITY_NODES {
            return Err(CapabilityError::LineageFull);
        }

        let node = self.next_node as u16;
        self.next_node += 1;
        self.lineage[node as usize] = LineageNode {
            allocated: true,
            parent,
        };
        let slot = &mut self.tables[task_index][slot_index];
        slot.capability = Some(Capability {
            object,
            kind,
            rights,
            node,
        });
        Ok(Handle::new(slot_index, slot.generation))
    }

    fn resolve(&self, task: TaskId, handle: Handle) -> Result<Capability, CapabilityError> {
        let task_index = self.task_index(task)?;
        let slot = self.tables[task_index]
            .get(handle.slot())
            .ok_or(CapabilityError::InvalidHandle)?;
        if slot.generation != handle.generation() {
            return Err(CapabilityError::InvalidHandle);
        }
        slot.capability.ok_or(CapabilityError::InvalidHandle)
    }

    fn task_index(&self, task: TaskId) -> Result<usize, CapabilityError> {
        let task_index = task as usize;
        if task_index >= MAX_TASKS {
            return Err(CapabilityError::InvalidTask);
        }
        Ok(task_index)
    }

    fn is_descendant(&self, node: u16, ancestor: u16) -> bool {
        let mut cursor = node;
        for _ in 0..MAX_CAPABILITY_NODES {
            let Some(entry) = self.lineage.get(cursor as usize) else {
                return false;
            };
            if !entry.allocated {
                return false;
            }
            let Some(parent) = entry.parent else {
                return false;
            };
            if parent == ancestor {
                return true;
            }
            cursor = parent;
        }
        false
    }

    fn remove_slot(&mut self, task_index: usize, slot_index: usize) {
        let slot = &mut self.tables[task_index][slot_index];
        slot.capability = None;
        slot.generation = slot.generation.saturating_add(1);
    }
}

const fn allowed_rights(kind: ObjectKind) -> Rights {
    match kind {
        ObjectKind::Frame => Rights(
            Rights::READ.bits()
                | Rights::WRITE.bits()
                | Rights::MAP.bits()
                | Rights::CONTROL.bits(),
        ),
        ObjectKind::AddressSpace => Rights(Rights::MAP.bits() | Rights::CONTROL.bits()),
        ObjectKind::Task => Rights::CONTROL,
        ObjectKind::Endpoint => {
            Rights(Rights::SEND.bits() | Rights::RECEIVE.bits() | Rights::CONTROL.bits())
        }
        ObjectKind::Irq => Rights(Rights::ACK_IRQ.bits() | Rights::CONTROL.bits()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ENDPOINT: ObjectId = ObjectId::new(7);

    #[test]
    fn handles_are_task_local_and_cannot_be_copied_as_integers() {
        let mut system = CapabilitySystem::new();
        let sender = system
            .bootstrap(1, ENDPOINT, ObjectKind::Endpoint, Rights::SEND)
            .unwrap();

        assert_eq!(
            system.authorize(1, sender, ObjectKind::Endpoint, Rights::SEND),
            Ok(ENDPOINT)
        );
        assert_eq!(
            system.authorize(
                2,
                Handle::from_raw(sender.raw()),
                ObjectKind::Endpoint,
                Rights::SEND
            ),
            Err(CapabilityError::InvalidHandle)
        );
    }

    #[test]
    fn attenuation_can_only_remove_rights() {
        let mut system = CapabilitySystem::new();
        let root = system
            .bootstrap(
                0,
                ENDPOINT,
                ObjectKind::Endpoint,
                Rights::SEND | Rights::RECEIVE | Rights::CONTROL,
            )
            .unwrap();
        let send_only = system.attenuate(0, root, Rights::SEND).unwrap();

        assert_eq!(system.rights(0, send_only), Ok(Rights::SEND));
        assert_eq!(
            system.attenuate(0, send_only, Rights::SEND | Rights::RECEIVE),
            Err(CapabilityError::RightsAmplification)
        );
    }

    #[test]
    fn transfer_preserves_the_object_and_cannot_amplify_rights() {
        let mut system = CapabilitySystem::new();
        let root = system
            .bootstrap(
                0,
                ENDPOINT,
                ObjectKind::Endpoint,
                Rights::SEND | Rights::RECEIVE,
            )
            .unwrap();
        let delegated = system.transfer(0, root, 3, Rights::SEND).unwrap();

        assert_eq!(
            system.authorize(3, delegated, ObjectKind::Endpoint, Rights::SEND),
            Ok(ENDPOINT)
        );
        assert_eq!(
            system.transfer(3, delegated, 4, Rights::RECEIVE),
            Err(CapabilityError::RightsAmplification)
        );
    }

    #[test]
    fn deletion_invalidates_stale_handles_even_after_slot_reuse() {
        let mut system = CapabilitySystem::new();
        let first = system
            .bootstrap(1, ENDPOINT, ObjectKind::Endpoint, Rights::SEND)
            .unwrap();
        system.delete(1, first).unwrap();
        let replacement = system
            .bootstrap(1, ENDPOINT, ObjectKind::Endpoint, Rights::SEND)
            .unwrap();

        assert_ne!(first, replacement);
        assert_eq!(
            system.authorize(1, first, ObjectKind::Endpoint, Rights::SEND),
            Err(CapabilityError::InvalidHandle)
        );
    }

    #[test]
    fn bounded_revocation_is_atomic_and_removes_all_descendants() {
        let mut system = CapabilitySystem::new();
        let root = system
            .bootstrap(
                0,
                ENDPOINT,
                ObjectKind::Endpoint,
                Rights::SEND | Rights::CONTROL,
            )
            .unwrap();
        let child = system.transfer(0, root, 1, Rights::SEND).unwrap();
        let grandchild = system.transfer(1, child, 2, Rights::SEND).unwrap();

        assert_eq!(
            system.revoke_descendants(0, root, 1),
            Err(CapabilityError::RevocationBudgetExceeded)
        );
        assert_eq!(
            system.authorize(2, grandchild, ObjectKind::Endpoint, Rights::SEND),
            Ok(ENDPOINT)
        );
        assert_eq!(system.revoke_descendants(0, root, 2), Ok(2));
        assert_eq!(
            system.authorize(1, child, ObjectKind::Endpoint, Rights::SEND),
            Err(CapabilityError::InvalidHandle)
        );
        assert_eq!(
            system.authorize(2, grandchild, ObjectKind::Endpoint, Rights::SEND),
            Err(CapabilityError::InvalidHandle)
        );
        assert_eq!(
            system.authorize(0, root, ObjectKind::Endpoint, Rights::SEND),
            Ok(ENDPOINT)
        );
    }

    #[test]
    fn object_kinds_reject_incompatible_rights_and_authorization() {
        let mut system = CapabilitySystem::new();
        let frame = system
            .bootstrap(
                0,
                ObjectId::new(1),
                ObjectKind::Frame,
                Rights::READ | Rights::MAP,
            )
            .unwrap();
        assert_eq!(
            system.authorize(0, frame, ObjectKind::Endpoint, Rights::READ),
            Err(CapabilityError::WrongObjectKind)
        );
        assert_eq!(
            system.bootstrap(0, ObjectId::new(2), ObjectKind::AddressSpace, Rights::SEND),
            Err(CapabilityError::InvalidRightsForObject)
        );

        for (id, kind, rights) in [
            (3, ObjectKind::AddressSpace, Rights::MAP),
            (4, ObjectKind::Task, Rights::CONTROL),
            (5, ObjectKind::Endpoint, Rights::RECEIVE),
            (6, ObjectKind::Irq, Rights::ACK_IRQ),
        ] {
            assert!(system.bootstrap(1, ObjectId::new(id), kind, rights).is_ok());
        }
    }
}
