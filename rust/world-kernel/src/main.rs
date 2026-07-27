#![cfg_attr(target_arch = "riscv64", no_std)]
#![cfg_attr(target_arch = "riscv64", no_main)]

#[cfg(not(target_arch = "riscv64"))]
fn main() {
    println!("world-kernel builds for riscv64gc-unknown-none-elf");
}

#[cfg(target_arch = "riscv64")]
mod kernel {
    use core::{
        arch::{asm, global_asm},
        fmt::{self, Write},
        panic::PanicInfo,
        ptr::{copy_nonoverlapping, read_volatile, write_bytes, write_volatile},
        sync::atomic::{AtomicBool, AtomicUsize, Ordering},
    };

    const UART_BASE: usize = 0x1000_0000;
    const UART_THR: usize = 0;
    const UART_LSR: usize = 5;
    const UART_LSR_THR_EMPTY: u8 = 1 << 5;
    const TEST_DEVICE: usize = 0x0010_0000;
    const FINISHER_PASS: u32 = 0x5555;
    const FINISHER_FAIL: u32 = 0x3333;

    const PAGE_SIZE: usize = 4096;
    const DRAM_END: usize = 0x8800_0000;
    const KERNEL_BASE: usize = 0x8020_0000;
    const USER_CODE_VA: usize = 0x0001_0000;
    const USER_DATA_VA: usize = 0x0002_0000;
    const USER_STACK_VA: usize = 0x0003_0000;
    const USER_STACK_TOP: usize = USER_STACK_VA + PAGE_SIZE - 16;

    const PTE_VALID: u64 = 1 << 0;
    const PTE_READ: u64 = 1 << 1;
    const PTE_WRITE: u64 = 1 << 2;
    const PTE_EXECUTE: u64 = 1 << 3;
    const PTE_USER: u64 = 1 << 4;
    const PTE_ACCESSED: u64 = 1 << 6;
    const PTE_DIRTY: u64 = 1 << 7;
    const SATP_SV39: usize = 8 << 60;

    const MSTATUS_MPP_MASK: usize = 3 << 11;
    const MSTATUS_MPP_MACHINE: usize = 3 << 11;
    const MSTATUS_MPIE: usize = 1 << 7;

    const EXCEPTION_USER_ECALL: usize = 8;
    const EXCEPTION_LOAD_PAGE_FAULT: usize = 13;
    const EXCEPTION_STORE_PAGE_FAULT: usize = 15;

    static NEXT_FRAME: AtomicUsize = AtomicUsize::new(0);
    static CURRENT_TASK: AtomicUsize = AtomicUsize::new(0);
    static USER_ECALL_SEEN: AtomicBool = AtomicBool::new(false);
    static KERNEL_READ_DENIED: AtomicBool = AtomicBool::new(false);
    static KERNEL_WRITE_DENIED: AtomicBool = AtomicBool::new(false);

    global_asm!(
        r#"
        .section .text.init
        .globl _start
        .option push
        .option norvc
    _start:
        la      t0, __bss_start
        la      t1, __bss_end
    1:
        bgeu    t0, t1, 2f
        sd      zero, 0(t0)
        addi    t0, t0, 8
        j       1b
    2:
        la      sp, __boot_stack_top
        tail    kernel_main
        .option pop

        .section .bss.stack, "aw", @nobits
        .align 12
    __boot_stack_start:
        .space 65536
    __boot_stack_top:
        "#
    );

    global_asm!(
        r#"
        .section .text
        .align 4
        .globl machine_trap_entry
        .option push
        .option norvc
    machine_trap_entry:
        csrrw   sp, mscratch, sp
        addi    sp, sp, -256
        sd      ra,   0(sp)
        sd      gp,   8(sp)
        sd      tp,  16(sp)
        sd      t0,  24(sp)
        sd      t1,  32(sp)
        sd      t2,  40(sp)
        sd      s0,  48(sp)
        sd      s1,  56(sp)
        sd      a0,  64(sp)
        sd      a1,  72(sp)
        sd      a2,  80(sp)
        sd      a3,  88(sp)
        sd      a4,  96(sp)
        sd      a5, 104(sp)
        sd      a6, 112(sp)
        sd      a7, 120(sp)
        sd      s2, 128(sp)
        sd      s3, 136(sp)
        sd      s4, 144(sp)
        sd      s5, 152(sp)
        sd      s6, 160(sp)
        sd      s7, 168(sp)
        sd      s8, 176(sp)
        sd      s9, 184(sp)
        sd      s10,192(sp)
        sd      s11,200(sp)
        sd      t3, 208(sp)
        sd      t4, 216(sp)
        sd      t5, 224(sp)
        sd      t6, 232(sp)
        csrr    t0, mscratch
        sd      t0, 240(sp)

        mv      a0, sp
        call    machine_trap
        bnez    a0, 3f

        ld      ra,   0(sp)
        ld      gp,   8(sp)
        ld      tp,  16(sp)
        ld      t0,  24(sp)
        ld      t1,  32(sp)
        ld      t2,  40(sp)
        ld      s0,  48(sp)
        ld      s1,  56(sp)
        ld      a0,  64(sp)
        ld      a1,  72(sp)
        ld      a2,  80(sp)
        ld      a3,  88(sp)
        ld      a4,  96(sp)
        ld      a5, 104(sp)
        ld      a6, 112(sp)
        ld      a7, 120(sp)
        ld      s2, 128(sp)
        ld      s3, 136(sp)
        ld      s4, 144(sp)
        ld      s5, 152(sp)
        ld      s6, 160(sp)
        ld      s7, 168(sp)
        ld      s8, 176(sp)
        ld      s9, 184(sp)
        ld      s10,192(sp)
        ld      s11,200(sp)
        ld      t3, 208(sp)
        ld      t4, 216(sp)
        ld      t5, 224(sp)
        ld      t6, 232(sp)
        addi    sp, sp, 256
        csrrw   sp, mscratch, sp
        mret

    3:
        addi    sp, sp, 256
        csrw    mscratch, zero
        mret

        .globl enter_user
    enter_user:
        addi    sp, sp, -16
        sd      ra, 8(sp)
        csrw    mscratch, sp
        csrw    mepc, a0
        csrr    t0, mstatus
        li      t1, -6145
        and     t0, t0, t1
        ori     t0, t0, 128
        csrw    mstatus, t0
        mv      sp, a1
        mv      a0, a2
        mret

        .globl user_return
    user_return:
        ld      ra, 8(sp)
        addi    sp, sp, 16
        ret
        .option pop
        "#
    );

    global_asm!(
        r#"
        .section .user, "ax"
        .align 4
        .option push
        .option norvc
    user_program:
        li      t2, 2
        bne     a0, t2, 1f
        li      t0, 0x80200000
        ld      t1, 0(t0)
        sd      t1, 0(t0)
    1:
        li      t0, 0x20000
        sd      a0, 0(t0)
        ecall
    2:
        j       2b
        .option pop
        "#
    );

    unsafe extern "C" {
        static __kernel_end: u8;
        static __user_code_start: u8;
        static __user_code_end: u8;
        fn machine_trap_entry();
        fn enter_user(entry: usize, stack_top: usize, task_id: usize);
        fn user_return();
    }

    #[repr(C)]
    struct TrapFrame {
        registers: [usize; 31],
    }

    #[repr(C, align(4096))]
    struct PageTable {
        entries: [u64; 512],
    }

    struct UserTask {
        id: usize,
        root_frame: usize,
        data_frame: usize,
    }

    struct Uart;

    impl Uart {
        fn put(&mut self, byte: u8) {
            unsafe {
                while read_volatile((UART_BASE + UART_LSR) as *const u8) & UART_LSR_THR_EMPTY == 0 {
                    core::hint::spin_loop();
                }
                write_volatile((UART_BASE + UART_THR) as *mut u8, byte);
            }
        }
    }

    impl Write for Uart {
        fn write_str(&mut self, text: &str) -> fmt::Result {
            for byte in text.bytes() {
                if byte == b'\n' {
                    self.put(b'\r');
                }
                self.put(byte);
            }
            Ok(())
        }
    }

    macro_rules! kprint {
        ($($arg:tt)*) => {{
            let _ = write!(Uart, $($arg)*);
        }};
    }

    macro_rules! kprintln {
        () => { kprint!("\n") };
        ($($arg:tt)*) => {{
            let _ = writeln!(Uart, $($arg)*);
        }};
    }

    #[unsafe(no_mangle)]
    extern "C" fn kernel_main(hart_id: usize, _device_tree: usize) -> ! {
        kprintln!();
        kprintln!("Reversible World Machine — M3 boot nucleus");
        kprintln!("==========================================");
        kprintln!("[boot] QEMU virt hart {hart_id} entered machine mode");

        configure_machine();
        kprintln!("[trap] machine trap vector installed");

        let frame_start = align_up(unsafe { &__kernel_end as *const u8 as usize }, PAGE_SIZE);
        NEXT_FRAME.store(frame_start, Ordering::SeqCst);
        kprintln!("[memory] deterministic 4 KiB physical frame allocator ready");

        let task_a = UserTask::new(1);
        let task_b = UserTask::new(2);
        kprintln!("[paging] two private Sv39 address spaces created");

        task_a.run();
        let task_a_value = task_a.data_value();
        require(task_a_value == 1, "task A private page mismatch");
        kprintln!("[user] task A entered U-mode and wrote private value 1");

        task_b.run();
        let task_b_value = task_b.data_value();
        require(task_b_value == 2, "task B private page mismatch");
        require(
            KERNEL_READ_DENIED.load(Ordering::SeqCst),
            "task B kernel read was not denied",
        );
        require(
            KERNEL_WRITE_DENIED.load(Ordering::SeqCst),
            "task B kernel write was not denied",
        );
        kprintln!("[isolation] task B kernel read denied by a load page fault");
        kprintln!("[isolation] task B kernel write denied by a store page fault");
        kprintln!("[user] task B resumed and wrote private value 2");

        require(
            task_a.data_frame != task_b.data_frame,
            "tasks share a physical data frame",
        );
        require(
            task_a.data_value() == 1 && task_b.data_value() == 2,
            "task pages are not isolated",
        );
        kprintln!("[isolation] same user VA maps distinct physical frames: PASS");
        kprintln!("[shutdown] controlled QEMU finisher");
        kprintln!("RWM-M3 PASS");
        shutdown(FINISHER_PASS)
    }

    fn configure_machine() {
        unsafe {
            asm!("csrw mie, zero");
            asm!("csrw medeleg, zero");
            asm!("csrw mideleg, zero");
            asm!("csrw satp, zero");
            asm!("sfence.vma zero, zero");
            asm!(
                "csrw mtvec, {vector}",
                vector = in(reg) machine_trap_entry as *const () as usize
            );
            asm!(
                "csrw pmpaddr0, {top}",
                "csrw pmpcfg0, {cfg}",
                top = in(reg) usize::MAX >> 2,
                cfg = in(reg) 0x0f_usize,
            );
        }
    }

    impl UserTask {
        fn new(id: usize) -> Self {
            let root_frame = allocate_frame();
            let code_frame = allocate_frame();
            let data_frame = allocate_frame();
            let stack_frame = allocate_frame();
            let code_start = unsafe { &__user_code_start as *const u8 };
            let code_size = unsafe {
                (&__user_code_end as *const u8 as usize)
                    - (&__user_code_start as *const u8 as usize)
            };
            require(code_size <= PAGE_SIZE, "user program exceeds one page");
            unsafe {
                copy_nonoverlapping(code_start, code_frame as *mut u8, code_size);
            }
            map_page(
                root_frame,
                USER_CODE_VA,
                code_frame,
                PTE_READ | PTE_EXECUTE | PTE_USER,
            );
            map_page(
                root_frame,
                USER_DATA_VA,
                data_frame,
                PTE_READ | PTE_WRITE | PTE_USER,
            );
            map_page(
                root_frame,
                USER_STACK_VA,
                stack_frame,
                PTE_READ | PTE_WRITE | PTE_USER,
            );
            Self {
                id,
                root_frame,
                data_frame,
            }
        }

        fn run(&self) {
            CURRENT_TASK.store(self.id, Ordering::SeqCst);
            USER_ECALL_SEEN.store(false, Ordering::SeqCst);
            activate_address_space(self.root_frame);
            unsafe {
                enter_user(USER_CODE_VA, USER_STACK_TOP, self.id);
            }
            deactivate_address_space();
            require(
                USER_ECALL_SEEN.load(Ordering::SeqCst),
                "user task returned without ecall",
            );
        }

        fn data_value(&self) -> usize {
            unsafe { read_volatile(self.data_frame as *const usize) }
        }
    }

    #[unsafe(no_mangle)]
    extern "C" fn machine_trap(_frame: *mut TrapFrame) -> usize {
        let cause = read_csr_mcause();
        let task = CURRENT_TASK.load(Ordering::SeqCst);
        match cause {
            EXCEPTION_LOAD_PAGE_FAULT if task == 2 && read_csr_mtval() == KERNEL_BASE => {
                KERNEL_READ_DENIED.store(true, Ordering::SeqCst);
                write_csr_mepc(read_csr_mepc() + 4);
                0
            }
            EXCEPTION_STORE_PAGE_FAULT if task == 2 && read_csr_mtval() == KERNEL_BASE => {
                KERNEL_WRITE_DENIED.store(true, Ordering::SeqCst);
                write_csr_mepc(read_csr_mepc() + 4);
                0
            }
            EXCEPTION_USER_ECALL => {
                USER_ECALL_SEEN.store(true, Ordering::SeqCst);
                let mut status = read_csr_mstatus();
                status = (status & !MSTATUS_MPP_MASK) | MSTATUS_MPP_MACHINE | MSTATUS_MPIE;
                write_csr_mstatus(status);
                write_csr_mepc(user_return as *const () as usize);
                1
            }
            _ => {
                kprintln!(
                    "[trap] unexpected cause={} mepc={:#x} mtval={:#x}",
                    cause,
                    read_csr_mepc(),
                    read_csr_mtval()
                );
                kprintln!("RWM-M3 FAIL");
                shutdown(FINISHER_FAIL)
            }
        }
    }

    fn allocate_frame() -> usize {
        let frame = NEXT_FRAME.fetch_add(PAGE_SIZE, Ordering::SeqCst);
        require(
            frame >= KERNEL_BASE && frame + PAGE_SIZE <= DRAM_END,
            "out of physical memory",
        );
        unsafe {
            write_bytes(frame as *mut u8, 0, PAGE_SIZE);
        }
        frame
    }

    fn map_page(root_frame: usize, virtual_address: usize, physical_frame: usize, flags: u64) {
        require(
            virtual_address.is_multiple_of(PAGE_SIZE) && physical_frame.is_multiple_of(PAGE_SIZE),
            "unaligned page mapping",
        );
        let indices = [
            (virtual_address >> 12) & 0x1ff,
            (virtual_address >> 21) & 0x1ff,
            (virtual_address >> 30) & 0x1ff,
        ];
        let mut table_frame = root_frame;
        for level in (1..=2).rev() {
            let table = unsafe { &mut *(table_frame as *mut PageTable) };
            let index = indices[level];
            let entry = table.entries[index];
            if entry & PTE_VALID == 0 {
                let child = allocate_frame();
                table.entries[index] = pte(child, PTE_VALID);
                table_frame = child;
            } else {
                table_frame = ((entry >> 10) as usize) << 12;
            }
        }
        let leaf = unsafe { &mut *(table_frame as *mut PageTable) };
        require(
            leaf.entries[indices[0]] & PTE_VALID == 0,
            "duplicate page mapping",
        );
        leaf.entries[indices[0]] =
            pte(physical_frame, flags | PTE_VALID | PTE_ACCESSED | PTE_DIRTY);
    }

    const fn pte(physical_frame: usize, flags: u64) -> u64 {
        (((physical_frame >> 12) as u64) << 10) | flags
    }

    fn activate_address_space(root_frame: usize) {
        let value = SATP_SV39 | (root_frame >> 12);
        unsafe {
            asm!("csrw satp, {value}", value = in(reg) value);
            asm!("sfence.vma zero, zero");
        }
    }

    fn deactivate_address_space() {
        unsafe {
            asm!("csrw satp, zero");
            asm!("sfence.vma zero, zero");
        }
    }

    fn read_csr_mcause() -> usize {
        let value;
        unsafe { asm!("csrr {value}, mcause", value = out(reg) value) };
        value
    }

    fn read_csr_mepc() -> usize {
        let value;
        unsafe { asm!("csrr {value}, mepc", value = out(reg) value) };
        value
    }

    fn write_csr_mepc(value: usize) {
        unsafe { asm!("csrw mepc, {value}", value = in(reg) value) };
    }

    fn read_csr_mtval() -> usize {
        let value;
        unsafe { asm!("csrr {value}, mtval", value = out(reg) value) };
        value
    }

    fn read_csr_mstatus() -> usize {
        let value;
        unsafe { asm!("csrr {value}, mstatus", value = out(reg) value) };
        value
    }

    fn write_csr_mstatus(value: usize) {
        unsafe { asm!("csrw mstatus, {value}", value = in(reg) value) };
    }

    fn require(condition: bool, message: &str) {
        if !condition {
            kprintln!("[kernel] assertion failed: {message}");
            kprintln!("RWM-M3 FAIL");
            shutdown(FINISHER_FAIL)
        }
    }

    const fn align_up(value: usize, alignment: usize) -> usize {
        (value + alignment - 1) & !(alignment - 1)
    }

    fn shutdown(code: u32) -> ! {
        unsafe {
            write_volatile(TEST_DEVICE as *mut u32, code);
        }
        loop {
            unsafe { asm!("wfi") };
        }
    }

    #[panic_handler]
    fn panic(info: &PanicInfo<'_>) -> ! {
        kprintln!("[panic] {info}");
        kprintln!("RWM-M3 FAIL");
        shutdown(FINISHER_FAIL)
    }
}
