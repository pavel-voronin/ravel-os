use core::{
    arch::{asm, global_asm},
    cell::UnsafeCell,
    ptr::{read_volatile, write_volatile},
    sync::atomic::{AtomicUsize, Ordering},
};

use super::keyboard;

const KEYBOARD_VECTOR: usize = 0x21;
const PIC_MASTER_COMMAND: u16 = 0x20;
const PIC_MASTER_DATA: u16 = 0x21;
const PIC_SLAVE_COMMAND: u16 = 0xa0;
const PIC_SLAVE_DATA: u16 = 0xa1;
const KEYBOARD_DATA: u16 = 0x60;
const KEYBOARD_STATUS: u16 = 0x64;
const IA32_APIC_BASE: u32 = 0x1b;
const LOCAL_APIC_ID: usize = 0x20;
const LOCAL_APIC_TPR: usize = 0x80;
const LOCAL_APIC_EOI: usize = 0xb0;
const LOCAL_APIC_SPURIOUS: usize = 0xf0;
const IO_APIC_PHYSICAL: u64 = 0xfec0_0000;
const IO_APIC_SELECT: usize = 0x00;
const IO_APIC_WINDOW: usize = 0x10;
const IO_APIC_VERSION: u32 = 0x01;
const IO_APIC_REDIRECTION: u32 = 0x10;
const PAGE_PRESENT: u64 = 1 << 0;
const PAGE_WRITE: u64 = 1 << 1;
const PAGE_WRITE_THROUGH: u64 = 1 << 3;
const PAGE_CACHE_DISABLE: u64 = 1 << 4;
const PAGE_HUGE: u64 = 1 << 7;
const PAGE_ADDRESS_MASK: u64 = 0x000f_ffff_ffff_f000;
const PAGE_TABLE_COUNT: usize = 8;

static LOCAL_APIC_ADDRESS: AtomicUsize = AtomicUsize::new(0);
static NEXT_PAGE_TABLE: AtomicUsize = AtomicUsize::new(0);

#[repr(C, align(4096))]
struct PageTable([u64; 512]);

struct PageTablePool(UnsafeCell<[PageTable; PAGE_TABLE_COUNT]>);
unsafe impl Sync for PageTablePool {}

static PAGE_TABLES: PageTablePool = PageTablePool(UnsafeCell::new(
    [const { PageTable([0; 512]) }; PAGE_TABLE_COUNT],
));

#[derive(Clone, Copy)]
#[repr(C)]
struct IdtEntry {
    offset_low: u16,
    selector: u16,
    options: u16,
    offset_middle: u16,
    offset_high: u32,
    reserved: u32,
}

impl IdtEntry {
    const MISSING: Self = Self {
        offset_low: 0,
        selector: 0,
        options: 0,
        offset_middle: 0,
        offset_high: 0,
        reserved: 0,
    };

    fn interrupt(handler: usize, selector: u16) -> Self {
        Self {
            offset_low: handler as u16,
            selector,
            options: 0x8e00,
            offset_middle: (handler >> 16) as u16,
            offset_high: (handler >> 32) as u32,
            reserved: 0,
        }
    }
}

#[repr(C, packed)]
struct IdtDescriptor {
    limit: u16,
    base: u64,
}

struct IdtCell(UnsafeCell<[IdtEntry; 256]>);
unsafe impl Sync for IdtCell {}

static IDT: IdtCell = IdtCell(UnsafeCell::new([IdtEntry::MISSING; 256]));

unsafe extern "C" {
    fn rwm_keyboard_interrupt_entry();
}

global_asm!(
    r#"
    .section .text
    .global rwm_keyboard_interrupt_entry
    .type rwm_keyboard_interrupt_entry, @function
rwm_keyboard_interrupt_entry:
    push rax
    push rbx
    push rcx
    push rdx
    push rsi
    push rdi
    push rbp
    push r8
    push r9
    push r10
    push r11
    push r12
    push r13
    push r14
    push r15
    mov r12, rsp
    and rsp, -16
    call rwm_keyboard_interrupt
    mov rsp, r12
    pop r15
    pop r14
    pop r13
    pop r12
    pop r11
    pop r10
    pop r9
    pop r8
    pop rbp
    pop rdi
    pop rsi
    pop rdx
    pop rcx
    pop rbx
    pop rax
    iretq
    .size rwm_keyboard_interrupt_entry, .-rwm_keyboard_interrupt_entry
"#
);

pub fn initialize(hhdm_offset: u64, executable_physical: u64, executable_virtual: u64) {
    unsafe {
        asm!("cli", options(nomem, nostack));
        remap_pic();
        outb(PIC_MASTER_DATA, 0xff);
        outb(PIC_SLAVE_DATA, 0xff);
        wait_for_controller();
        outb(KEYBOARD_STATUS, 0xad);
        while inb(KEYBOARD_STATUS) & 1 != 0 {
            let _ = inb(KEYBOARD_DATA);
        }

        wait_for_controller();
        outb(KEYBOARD_STATUS, 0x20);
        while inb(KEYBOARD_STATUS) & 1 == 0 {
            core::hint::spin_loop();
        }
        let mut configuration = inb(KEYBOARD_DATA);
        configuration |= 1 << 0;
        configuration |= 1 << 6;
        configuration &= !(1 << 4);
        configuration &= !(1 << 1);
        wait_for_controller();
        outb(KEYBOARD_STATUS, 0x60);
        wait_for_controller();
        outb(KEYBOARD_DATA, configuration);
        wait_for_controller();
        outb(KEYBOARD_STATUS, 0xae);

        wait_for_controller();
        outb(KEYBOARD_DATA, 0xf4);
        while inb(KEYBOARD_STATUS) & 1 == 0 {
            core::hint::spin_loop();
        }
        let _acknowledgement = inb(KEYBOARD_DATA);

        let code_segment: u64;
        asm!("mov {0:x}, cs", out(reg) code_segment, options(nomem, nostack));
        (*IDT.0.get())[KEYBOARD_VECTOR] = IdtEntry::interrupt(
            rwm_keyboard_interrupt_entry as *const () as usize,
            code_segment as u16,
        );
        let descriptor = IdtDescriptor {
            limit: (core::mem::size_of::<[IdtEntry; 256]>() - 1) as u16,
            base: IDT.0.get() as u64,
        };
        asm!("lidt [{}]", in(reg) &descriptor, options(readonly, nostack));

        configure_apic(hhdm_offset, executable_physical, executable_virtual);
        asm!("sti", options(nomem, nostack));
    }
}

pub fn wait() {
    unsafe {
        asm!("cli", options(nomem, nostack));
        if keyboard::has_pending() {
            asm!("sti", options(nomem, nostack));
        } else {
            asm!("sti; hlt", options(nomem, nostack));
        }
    }
}

#[unsafe(no_mangle)]
extern "C" fn rwm_keyboard_interrupt() {
    unsafe {
        if inb(KEYBOARD_STATUS) & 1 != 0 {
            keyboard::push_scancode(inb(KEYBOARD_DATA));
        }
        let local_apic = LOCAL_APIC_ADDRESS.load(Ordering::Relaxed);
        if local_apic != 0 {
            write_volatile((local_apic + LOCAL_APIC_EOI) as *mut u32, 0);
        }
    }
}

unsafe fn configure_apic(hhdm_offset: u64, executable_physical: u64, executable_virtual: u64) {
    let mut base = unsafe { read_msr(IA32_APIC_BASE) };
    base &= !(1 << 10);
    base |= 1 << 11;
    unsafe { write_msr(IA32_APIC_BASE, base) };

    let local_physical = base & PAGE_ADDRESS_MASK;
    let local = unsafe {
        map_mmio(
            local_physical,
            hhdm_offset,
            executable_physical,
            executable_virtual,
        )
    };
    let io = unsafe {
        map_mmio(
            IO_APIC_PHYSICAL,
            hhdm_offset,
            executable_physical,
            executable_virtual,
        )
    };
    LOCAL_APIC_ADDRESS.store(local, Ordering::Relaxed);

    unsafe {
        write_volatile((local + LOCAL_APIC_TPR) as *mut u32, 0);
        let spurious = read_volatile((local + LOCAL_APIC_SPURIOUS) as *const u32);
        write_volatile(
            (local + LOCAL_APIC_SPURIOUS) as *mut u32,
            spurious | 0x100 | 0xf0,
        );

        let apic_id = read_volatile((local + LOCAL_APIC_ID) as *const u32) >> 24;
        let version = io_apic_read(io, IO_APIC_VERSION);
        let redirection_entries = ((version >> 16) & 0xff) + 1;
        for entry in 0..redirection_entries {
            io_apic_write(io, IO_APIC_REDIRECTION + entry * 2 + 1, 0);
            io_apic_write(
                io,
                IO_APIC_REDIRECTION + entry * 2,
                1 << 16 | (0x30 + entry),
            );
        }
        io_apic_write(io, IO_APIC_REDIRECTION + 3, apic_id << 24);
        io_apic_write(io, IO_APIC_REDIRECTION + 2, KEYBOARD_VECTOR as u32);
    }
}

unsafe fn map_mmio(
    physical: u64,
    hhdm_offset: u64,
    executable_physical: u64,
    executable_virtual: u64,
) -> usize {
    let virtual_address = hhdm_offset.wrapping_add(physical);
    let mut table_physical: u64;
    unsafe {
        asm!("mov {}, cr3", out(reg) table_physical, options(nomem, nostack));
    }
    table_physical &= PAGE_ADDRESS_MASK;
    let indices = [
        ((virtual_address >> 39) & 0x1ff) as usize,
        ((virtual_address >> 30) & 0x1ff) as usize,
        ((virtual_address >> 21) & 0x1ff) as usize,
        ((virtual_address >> 12) & 0x1ff) as usize,
    ];

    for (level, index) in indices[..3].iter().copied().enumerate() {
        let table = hhdm_offset.wrapping_add(table_physical) as *mut u64;
        let entry = unsafe { table.add(index) };
        let mut value = unsafe { read_volatile(entry) };
        if value & PAGE_PRESENT == 0 {
            let next = NEXT_PAGE_TABLE.fetch_add(1, Ordering::Relaxed);
            assert!(
                next < PAGE_TABLE_COUNT,
                "x86 MMIO page-table pool exhausted"
            );
            let new_table = unsafe { &mut (*PAGE_TABLES.0.get())[next] };
            new_table.0.fill(0);
            let table_virtual = new_table.0.as_ptr() as u64;
            let new_physical = table_virtual
                .checked_sub(executable_virtual)
                .and_then(|offset| executable_physical.checked_add(offset))
                .expect("x86 page-table address is outside the executable");
            value = new_physical | PAGE_PRESENT | PAGE_WRITE;
            unsafe { write_volatile(entry, value) };
        } else {
            assert!(
                value & PAGE_HUGE == 0,
                "unexpected huge page while extending HHDM at level {level}"
            );
        }
        table_physical = value & PAGE_ADDRESS_MASK;
    }

    let table = hhdm_offset.wrapping_add(table_physical) as *mut u64;
    let leaf = unsafe { table.add(indices[3]) };
    unsafe {
        write_volatile(
            leaf,
            (physical & PAGE_ADDRESS_MASK)
                | PAGE_PRESENT
                | PAGE_WRITE
                | PAGE_WRITE_THROUGH
                | PAGE_CACHE_DISABLE,
        );
        asm!("invlpg [{}]", in(reg) virtual_address, options(nostack));
    }
    virtual_address as usize
}

unsafe fn io_apic_read(base: usize, register: u32) -> u32 {
    unsafe {
        write_volatile((base + IO_APIC_SELECT) as *mut u32, register);
        read_volatile((base + IO_APIC_WINDOW) as *const u32)
    }
}

unsafe fn io_apic_write(base: usize, register: u32, value: u32) {
    unsafe {
        write_volatile((base + IO_APIC_SELECT) as *mut u32, register);
        write_volatile((base + IO_APIC_WINDOW) as *mut u32, value);
    }
}

unsafe fn read_msr(register: u32) -> u64 {
    let low: u32;
    let high: u32;
    unsafe {
        asm!(
            "rdmsr",
            in("ecx") register,
            out("eax") low,
            out("edx") high,
            options(nomem, nostack)
        );
    }
    u64::from(low) | u64::from(high) << 32
}

unsafe fn write_msr(register: u32, value: u64) {
    unsafe {
        asm!(
            "wrmsr",
            in("ecx") register,
            in("eax") value as u32,
            in("edx") (value >> 32) as u32,
            options(nomem, nostack)
        );
    }
}

unsafe fn remap_pic() {
    unsafe {
        outb(PIC_MASTER_COMMAND, 0x11);
        io_wait();
        outb(PIC_SLAVE_COMMAND, 0x11);
        io_wait();
        outb(PIC_MASTER_DATA, 0x20);
        io_wait();
        outb(PIC_SLAVE_DATA, 0x28);
        io_wait();
        outb(PIC_MASTER_DATA, 0x04);
        io_wait();
        outb(PIC_SLAVE_DATA, 0x02);
        io_wait();
        outb(PIC_MASTER_DATA, 0x01);
        io_wait();
        outb(PIC_SLAVE_DATA, 0x01);
        io_wait();
    }
}

unsafe fn wait_for_controller() {
    while unsafe { inb(KEYBOARD_STATUS) } & 2 != 0 {
        core::hint::spin_loop();
    }
}

unsafe fn io_wait() {
    unsafe { outb(0x80, 0) };
}

unsafe fn outb(port: u16, value: u8) {
    unsafe { asm!("out dx, al", in("dx") port, in("al") value, options(nomem, nostack)) };
}

unsafe fn inb(port: u16) -> u8 {
    let value;
    unsafe {
        asm!("in al, dx", in("dx") port, out("al") value, options(nomem, nostack));
    }
    value
}
