use core::{fmt::Write, str};

use world_fs::{Capability, Error, Rights, WorldFs};
use world_net::DispatchRecord;

const MAX_SNAPSHOTS: usize = 12;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Continue,
    Clear,
    Sync,
    NetworkStatus,
    NetworkReadonly,
    Shutdown,
}

pub struct Shell {
    filesystem: WorldFs,
    current: Capability,
    snapshots: [Option<Capability>; MAX_SNAPSHOTS],
    snapshot_count: usize,
    publication_generation: u64,
}

impl Shell {
    pub fn new() -> Self {
        let mut filesystem = WorldFs::new();
        let root = filesystem.root_capability();
        let current = filesystem
            .write(
                root,
                b"/readme",
                b"Reversible World Machine x86_64. Type help for commands.",
            )
            .and_then(|root| {
                filesystem.write(
                    root,
                    b"/world/contract",
                    b"Paths are names. Capabilities grant authority. Writes create new roots.",
                )
            })
            .unwrap_or(root);
        Self {
            filesystem,
            current,
            snapshots: [None; MAX_SNAPSHOTS],
            snapshot_count: 0,
            publication_generation: 0,
        }
    }

    pub fn from_recovered(
        filesystem: WorldFs,
        current: Capability,
        publication_generation: u64,
    ) -> Self {
        Self {
            filesystem,
            current,
            snapshots: [None; MAX_SNAPSHOTS],
            snapshot_count: 0,
            publication_generation,
        }
    }

    pub const fn filesystem(&self) -> &WorldFs {
        &self.filesystem
    }

    pub const fn current(&self) -> Capability {
        self.current
    }

    pub const fn publication_generation(&self) -> u64 {
        self.publication_generation
    }

    pub fn mark_published(&mut self, generation: u64) {
        self.publication_generation = generation;
    }

    pub fn record_network_dispatch(&mut self, record: DispatchRecord) -> bool {
        let mut bytes = ByteBuffer::new();
        if write!(
            bytes,
            "DispatchStarted observation={} intent={} endpoint={} frontier={}",
            record.observation_id(),
            record.intent_id(),
            record.endpoint(),
            record.frontier_position()
        )
        .is_err()
        {
            return false;
        }
        match self
            .filesystem
            .write(self.current, b"/network/dispatch-started", bytes.as_bytes())
        {
            Ok(next) => {
                self.current = next;
                true
            }
            Err(_) => false,
        }
    }

    pub fn network_frontier(&self) -> u64 {
        let Ok(record) = self
            .filesystem
            .read(self.current, b"/network/dispatch-started")
        else {
            return 0;
        };
        let Some(index) = find_bytes(record, b" frontier=") else {
            return 0;
        };
        parse_u64(&record[index + b" frontier=".len()..]).unwrap_or(0)
    }

    pub fn banner(&self, output: &mut impl Write) {
        let _ = writeln!(output);
        let _ = writeln!(output, "RWM capability shell");
        let _ = writeln!(
            output,
            "WorldFS root {} logical generation {}; disk publication {}",
            self.current.root().0,
            self.filesystem.generation(self.current).unwrap_or(0),
            self.publication_generation
        );
        let _ = writeln!(output, "Type help. Paths alone never grant authority.");
    }

    pub fn prompt(&self, output: &mut impl Write) {
        let _ = write!(output, "world:{}> ", self.current.root().0);
    }

    pub fn execute(&mut self, line: &[u8], output: &mut impl Write) -> Action {
        let line = trim(line);
        if line.is_empty() {
            return Action::Continue;
        }
        let (command, arguments) = split_once(line);
        match command {
            b"help" => self.help(output),
            b"about" => {
                let _ = writeln!(
                    output,
                    "A freestanding kernel: graphics, IRQ input, durable WorldFS, brokered network."
                );
            }
            b"ls" => self.list(output),
            b"cat" => self.cat(trim(arguments), output),
            b"write" => self.write_file(arguments, output),
            b"snapshot" => self.snapshot(output),
            b"snapshots" => self.snapshots(output),
            b"revert" => self.revert(trim(arguments), output),
            b"readonly" => {
                self.current = self.current.attenuate(Rights::READ_LIST);
                let _ = writeln!(
                    output,
                    "capability attenuated; write authority cannot be regained"
                );
            }
            b"cap" => {
                let rights = self.current.rights();
                let _ = writeln!(
                    output,
                    "root={} read={} list={} write={}",
                    self.current.root().0,
                    rights.contains(Rights::READ),
                    rights.contains(Rights::LIST),
                    rights.contains(Rights::WRITE)
                );
            }
            b"status" => {
                let _ = writeln!(
                    output,
                    "logical root {} generation {}; durable publication {}",
                    self.current.root().0,
                    self.filesystem.generation(self.current).unwrap_or(0),
                    self.publication_generation
                );
            }
            b"sync" => return Action::Sync,
            b"net" => match trim(arguments) {
                b"" | b"status" => return Action::NetworkStatus,
                b"readonly" => return Action::NetworkReadonly,
                _ => {
                    let _ = writeln!(output, "usage: net [status|readonly]");
                }
            },
            b"clear" => return Action::Clear,
            b"shutdown" => return Action::Shutdown,
            _ => {
                let _ = writeln!(output, "unknown command; type help");
            }
        }
        Action::Continue
    }

    pub fn self_test(&mut self, output: &mut impl Write) -> bool {
        let before = self.current;
        let Ok(after) = self
            .filesystem
            .write(before, b"/demo.txt", b"copy-on-write")
        else {
            return false;
        };
        let new_visible = self.filesystem.read(after, b"/demo.txt") == Ok(&b"copy-on-write"[..]);
        let old_isolated = self.filesystem.read(before, b"/demo.txt") == Err(Error::FileNotFound);
        let read_only = after.attenuate(Rights::READ);
        let denied = self
            .filesystem
            .write(read_only, b"/denied", b"must not commit")
            == Err(Error::AccessDenied);
        self.current = after;

        let _ = writeln!(
            output,
            "[worldfs] immutable root {} -> {} exposes new content: {}",
            before.root().0,
            after.root().0,
            pass(new_visible)
        );
        let _ = writeln!(
            output,
            "[worldfs] old snapshot does not observe the write: {}",
            pass(old_isolated)
        );
        let _ = writeln!(
            output,
            "[capability] read-only WorldFS write denied: {}",
            pass(denied)
        );
        new_visible && old_isolated && denied
    }

    fn help(&self, output: &mut impl Write) {
        let _ = writeln!(output, "help/about       explain this kernel");
        let _ = writeln!(output, "ls/cat PATH      inspect current WorldFS root");
        let _ = writeln!(output, "write PATH TEXT  create a copy-on-write root");
        let _ = writeln!(output, "snapshot         retain current root capability");
        let _ = writeln!(output, "snapshots        list retained capabilities");
        let _ = writeln!(output, "revert N         select retained root capability");
        let _ = writeln!(
            output,
            "cap/readonly     show or irreversibly attenuate rights"
        );
        let _ = writeln!(output, "status/sync      show or publish the durable root");
        let _ = writeln!(
            output,
            "net [status|readonly] inspect or attenuate endpoint"
        );
        let _ = writeln!(output, "clear/shutdown   clear console or halt QEMU");
    }

    fn list(&self, output: &mut impl Write) {
        if let Err(error) = self.filesystem.visit(self.current, |path, bytes| {
            let path = str::from_utf8(path).unwrap_or("<invalid>");
            let _ = writeln!(output, "{path}  {bytes} bytes");
        }) {
            print_error(output, error);
        }
    }

    fn cat(&self, path: &[u8], output: &mut impl Write) {
        match self.filesystem.read(self.current, path) {
            Ok(bytes) => {
                let _ = writeln!(output, "{}", str::from_utf8(bytes).unwrap_or("<binary>"));
            }
            Err(error) => print_error(output, error),
        }
    }

    fn write_file(&mut self, arguments: &[u8], output: &mut impl Write) {
        let (path, contents) = split_once(trim(arguments));
        if path.is_empty() || contents.is_empty() {
            let _ = writeln!(output, "usage: write /path text");
            return;
        }
        match self.filesystem.write(self.current, path, trim(contents)) {
            Ok(next) => {
                let previous = self.current;
                self.current = next;
                let _ = writeln!(
                    output,
                    "new immutable root {} from {}; old snapshot unchanged",
                    next.root().0,
                    previous.root().0
                );
            }
            Err(error) => print_error(output, error),
        }
    }

    fn snapshot(&mut self, output: &mut impl Write) {
        if self.snapshot_count == MAX_SNAPSHOTS {
            let _ = writeln!(output, "snapshot table full");
            return;
        }
        let slot = self.snapshot_count;
        self.snapshots[slot] = Some(self.current);
        self.snapshot_count += 1;
        let _ = writeln!(
            output,
            "snapshot {slot} retains root {}",
            self.current.root().0
        );
    }

    fn snapshots(&self, output: &mut impl Write) {
        for slot in 0..self.snapshot_count {
            if let Some(capability) = self.snapshots[slot] {
                let generation = self.filesystem.generation(capability).unwrap_or(0);
                let _ = writeln!(
                    output,
                    "{slot}: root {} generation {generation}",
                    capability.root().0
                );
            }
        }
    }

    fn revert(&mut self, argument: &[u8], output: &mut impl Write) {
        let Some(slot) = parse_usize(argument) else {
            let _ = writeln!(output, "usage: revert N");
            return;
        };
        let Some(Some(capability)) = self.snapshots.get(slot) else {
            let _ = writeln!(output, "no retained capability in that slot");
            return;
        };
        self.current = *capability;
        let _ = writeln!(output, "selected immutable root {}", capability.root().0);
    }
}

fn trim(mut bytes: &[u8]) -> &[u8] {
    while bytes.first() == Some(&b' ') {
        bytes = &bytes[1..];
    }
    while bytes.last() == Some(&b' ') {
        bytes = &bytes[..bytes.len() - 1];
    }
    bytes
}

fn split_once(bytes: &[u8]) -> (&[u8], &[u8]) {
    match bytes.iter().position(|byte| *byte == b' ') {
        Some(index) => (&bytes[..index], &bytes[index + 1..]),
        None => (bytes, &[]),
    }
}

fn parse_usize(bytes: &[u8]) -> Option<usize> {
    if bytes.is_empty() {
        return None;
    }
    let mut value = 0_usize;
    for byte in bytes {
        if !byte.is_ascii_digit() {
            return None;
        }
        value = value
            .checked_mul(10)?
            .checked_add(usize::from(*byte - b'0'))?;
    }
    Some(value)
}

fn parse_u64(bytes: &[u8]) -> Option<u64> {
    if bytes.is_empty() {
        return None;
    }
    let mut value = 0_u64;
    for byte in bytes {
        if !byte.is_ascii_digit() {
            return None;
        }
        value = value
            .checked_mul(10)?
            .checked_add(u64::from(*byte - b'0'))?;
    }
    Some(value)
}

fn find_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    (0..=haystack.len() - needle.len())
        .find(|start| &haystack[*start..*start + needle.len()] == needle)
}

fn print_error(output: &mut impl Write, error: Error) {
    let _ = writeln!(output, "WorldFS error: {error:?}");
}

fn pass(condition: bool) -> &'static str {
    if condition { "PASS" } else { "FAIL" }
}

struct ByteBuffer {
    bytes: [u8; 128],
    length: usize,
}

impl ByteBuffer {
    const fn new() -> Self {
        Self {
            bytes: [0; 128],
            length: 0,
        }
    }

    fn as_bytes(&self) -> &[u8] {
        &self.bytes[..self.length]
    }
}

impl Write for ByteBuffer {
    fn write_str(&mut self, text: &str) -> core::fmt::Result {
        let end = self
            .length
            .checked_add(text.len())
            .filter(|end| *end <= self.bytes.len())
            .ok_or(core::fmt::Error)?;
        self.bytes[self.length..end].copy_from_slice(text.as_bytes());
        self.length = end;
        Ok(())
    }
}
