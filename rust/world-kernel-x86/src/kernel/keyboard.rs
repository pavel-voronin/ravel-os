use core::sync::atomic::{AtomicU8, AtomicUsize, Ordering};

const QUEUE_CAPACITY: usize = 64;
static QUEUE: [AtomicU8; QUEUE_CAPACITY] = [const { AtomicU8::new(0) }; QUEUE_CAPACITY];
static READ_INDEX: AtomicUsize = AtomicUsize::new(0);
static WRITE_INDEX: AtomicUsize = AtomicUsize::new(0);

pub fn push_scancode(scancode: u8) {
    let write = WRITE_INDEX.load(Ordering::Relaxed);
    let next = (write + 1) % QUEUE_CAPACITY;
    if next == READ_INDEX.load(Ordering::Acquire) {
        return;
    }
    QUEUE[write].store(scancode, Ordering::Relaxed);
    WRITE_INDEX.store(next, Ordering::Release);
}

pub fn pop_scancode() -> Option<u8> {
    let read = READ_INDEX.load(Ordering::Relaxed);
    if read == WRITE_INDEX.load(Ordering::Acquire) {
        return None;
    }
    let scancode = QUEUE[read].load(Ordering::Relaxed);
    READ_INDEX.store((read + 1) % QUEUE_CAPACITY, Ordering::Release);
    Some(scancode)
}

pub fn has_pending() -> bool {
    READ_INDEX.load(Ordering::Relaxed) != WRITE_INDEX.load(Ordering::Acquire)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Key {
    Character(u8),
    Enter,
    Backspace,
}

pub struct Decoder {
    left_shift: bool,
    right_shift: bool,
    extended: bool,
}

impl Decoder {
    pub const fn new() -> Self {
        Self {
            left_shift: false,
            right_shift: false,
            extended: false,
        }
    }

    pub fn feed(&mut self, scancode: u8) -> Option<Key> {
        if scancode == 0xe0 {
            self.extended = true;
            return None;
        }
        if self.extended {
            self.extended = false;
            return None;
        }

        let released = scancode & 0x80 != 0;
        let code = scancode & 0x7f;
        match code {
            0x2a => {
                self.left_shift = !released;
                return None;
            }
            0x36 => {
                self.right_shift = !released;
                return None;
            }
            _ if released => return None,
            0x0e => return Some(Key::Backspace),
            0x1c => return Some(Key::Enter),
            _ => {}
        }

        let shifted = self.left_shift || self.right_shift;
        set_one_character(code, shifted).map(Key::Character)
    }
}

fn set_one_character(code: u8, shifted: bool) -> Option<u8> {
    let pair = match code {
        0x02 => (b'1', b'!'),
        0x03 => (b'2', b'@'),
        0x04 => (b'3', b'#'),
        0x05 => (b'4', b'$'),
        0x06 => (b'5', b'%'),
        0x07 => (b'6', b'^'),
        0x08 => (b'7', b'&'),
        0x09 => (b'8', b'*'),
        0x0a => (b'9', b'('),
        0x0b => (b'0', b')'),
        0x0c => (b'-', b'_'),
        0x0d => (b'=', b'+'),
        0x10 => (b'q', b'Q'),
        0x11 => (b'w', b'W'),
        0x12 => (b'e', b'E'),
        0x13 => (b'r', b'R'),
        0x14 => (b't', b'T'),
        0x15 => (b'y', b'Y'),
        0x16 => (b'u', b'U'),
        0x17 => (b'i', b'I'),
        0x18 => (b'o', b'O'),
        0x19 => (b'p', b'P'),
        0x1a => (b'[', b'{'),
        0x1b => (b']', b'}'),
        0x1e => (b'a', b'A'),
        0x1f => (b's', b'S'),
        0x20 => (b'd', b'D'),
        0x21 => (b'f', b'F'),
        0x22 => (b'g', b'G'),
        0x23 => (b'h', b'H'),
        0x24 => (b'j', b'J'),
        0x25 => (b'k', b'K'),
        0x26 => (b'l', b'L'),
        0x27 => (b';', b':'),
        0x28 => (b'\'', b'"'),
        0x29 => (b'`', b'~'),
        0x2b => (b'\\', b'|'),
        0x2c => (b'z', b'Z'),
        0x2d => (b'x', b'X'),
        0x2e => (b'c', b'C'),
        0x2f => (b'v', b'V'),
        0x30 => (b'b', b'B'),
        0x31 => (b'n', b'N'),
        0x32 => (b'm', b'M'),
        0x33 => (b',', b'<'),
        0x34 => (b'.', b'>'),
        0x35 => (b'/', b'?'),
        0x39 => (b' ', b' '),
        _ => return None,
    };
    Some(if shifted { pair.1 } else { pair.0 })
}
