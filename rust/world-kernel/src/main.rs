#![cfg_attr(target_arch = "riscv64", no_std)]
#![cfg_attr(target_arch = "riscv64", no_main)]

#[cfg(not(target_arch = "riscv64"))]
fn main() {
    println!("world-kernel builds for riscv64gc-unknown-none-elf");
}

#[cfg(target_arch = "riscv64")]
mod kernel {
    mod virtio_block;

    use core::{
        arch::{asm, global_asm},
        cell::UnsafeCell,
        fmt::{self, Write},
        panic::PanicInfo,
        ptr::{copy_nonoverlapping, read_volatile, write_bytes, write_volatile},
        sync::atomic::{AtomicBool, AtomicUsize, Ordering},
    };
    use world_durable::{
        Branch, DurableState, ExternalOutcome, Recovered, execute_publication, plan_publication,
        recover,
    };
    use world_kernel_core::{
        CapabilityError, CapabilitySystem, Handle, ObjectId, ObjectKind, Rights,
    };
    use world_user_runtime::{EXPECTED_OBSERVATION, TRACE_MARKER, WorldTrace, run_guided_world};

    use self::virtio_block::VirtioBlock;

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

    const SYSCALL_EXIT: usize = 0;
    const SYSCALL_ENDPOINT_SEND: usize = 1;
    const SYSCALL_ENDPOINT_RECEIVE: usize = 2;
    const SYSCALL_OK: usize = 0;
    const SYSCALL_CAPABILITY_DENIED: usize = 1;
    const ENDPOINT_OBJECT: ObjectId = ObjectId::new(42);
    const WORLD_ENDPOINT_OBJECT: ObjectId = ObjectId::new(43);

    const FRAME_A0: usize = 8;
    const FRAME_A1: usize = 9;
    const FRAME_A7: usize = 15;

    static NEXT_FRAME: AtomicUsize = AtomicUsize::new(0);
    static CURRENT_TASK: AtomicUsize = AtomicUsize::new(0);
    static USER_ECALL_SEEN: AtomicBool = AtomicBool::new(false);
    static KERNEL_READ_DENIED: AtomicBool = AtomicBool::new(false);
    static KERNEL_WRITE_DENIED: AtomicBool = AtomicBool::new(false);
    static IPC_RECEIVER_WAITING: AtomicBool = AtomicBool::new(false);
    static IPC_MESSAGE_READY: AtomicBool = AtomicBool::new(false);
    static IPC_MESSAGE: AtomicUsize = AtomicUsize::new(0);
    static IPC_UNAUTHORIZED_DENIED: AtomicBool = AtomicBool::new(false);
    static WORLD_RECEIVER_WAITING: AtomicBool = AtomicBool::new(false);
    static WORLD_MESSAGE_READY: AtomicBool = AtomicBool::new(false);
    static WORLD_MESSAGE: AtomicUsize = AtomicUsize::new(0);

    struct CapabilityCell(UnsafeCell<CapabilitySystem>);

    // M4 remains single-hart. Only kernel code with interrupts disabled enters
    // this cell, so the closure provides the sole temporary mutable reference.
    unsafe impl Sync for CapabilityCell {}

    impl CapabilityCell {
        const fn new() -> Self {
            Self(UnsafeCell::new(CapabilitySystem::new()))
        }

        fn with<T>(&self, operation: impl FnOnce(&mut CapabilitySystem) -> T) -> T {
            unsafe { operation(&mut *self.0.get()) }
        }
    }

    static CAPABILITIES: CapabilityCell = CapabilityCell::new();

    #[unsafe(no_mangle)]
    #[unsafe(link_section = ".user")]
    #[inline(never)]
    extern "C" fn user_world_runtime(output: *mut usize, observation: usize) -> usize {
        let trace = run_guided_world(observation);
        unsafe {
            write_volatile(output.add(0), trace.marker);
            write_volatile(output.add(1), trace.state_before);
            write_volatile(output.add(2), trace.observation);
            write_volatile(output.add(3), trace.state_after);
            write_volatile(output.add(4), trace.fault_state_before);
            write_volatile(output.add(5), trace.fault_state_after);
            write_volatile(output.add(6), trace.supervisor_faults);
            write_volatile(output.add(7), trace.branch_a_state);
            write_volatile(output.add(8), trace.branch_b_state);
            write_volatile(output.add(9), trace.frontier_position);
            write_volatile(output.add(10), trace.winning_branch);
            write_volatile(output.add(11), trace.stale_branch_denied);
            write_volatile(output.add(12), trace.reversible_intent);
            write_volatile(output.add(13), trace.provenance_parent_state);
            write_volatile(output.add(14), trace.provenance_observation);
            write_volatile(output.add(15), trace.completed);
        }
        trace.completed
    }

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
        mv      a1, a3
        mv      a2, a4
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
        li      t2, 3
        beq     a0, t2, .Lreceiver
        li      t2, 4
        beq     a0, t2, .Lsender
        li      t2, 5
        beq     a0, t2, .Lintruder
        li      t2, 6
        beq     a0, t2, .Lworld_runtime
        li      t2, 7
        beq     a0, t2, .Lobservation_source

        li      t2, 2
        bne     a0, t2, .Lm3_write
        li      t0, 0x80200000
        ld      t1, 0(t0)
        sd      t1, 0(t0)
    .Lm3_write:
        li      t0, 0x20000
        sd      a0, 0(t0)
        li      a7, 0
        ecall

    .Lreceiver:
        bnez    a1, .Lreceiver_resumed
        mv      a0, a2
        li      a7, 2
        ecall
        j       .Luser_failure
    .Lreceiver_resumed:
        li      t0, 42
        bne     a2, t0, .Luser_failure
        li      t1, 3
        j       .Lrecord_success

    .Lsender:
        mv      a0, a1
        li      a1, 42
        li      a7, 1
        ecall
        bnez    a0, .Luser_failure
        li      t1, 4
        j       .Lrecord_success

    .Lintruder:
        mv      a0, a1
        li      a1, 42
        li      a7, 1
        ecall
        li      t0, 1
        bne     a0, t0, .Luser_failure
        li      t1, 5
        j       .Lrecord_success

    .Lworld_runtime:
        bnez    a1, .Lworld_runtime_resumed
        mv      a0, a2
        li      a7, 2
        ecall
        j       .Luser_failure
    .Lworld_runtime_resumed:
        mv      a1, a2
        li      a0, 0x20000
        call    user_world_runtime
        li      t0, 1
        bne     a0, t0, .Luser_failure
        li      a7, 0
        ecall

    .Lobservation_source:
        mv      a0, a1
        li      a1, 35
        li      a7, 1
        ecall
        bnez    a0, .Luser_failure
        li      t1, 7

    .Lrecord_success:
        li      t0, 0x20000
        sd      t1, 0(t0)
        li      a7, 0
        ecall

    .Luser_failure:
        li      t0, 0x20000
        li      t1, 99
        sd      t1, 0(t0)
        li      a7, 0
        ecall

    .Luser_hang:
        j       .Luser_hang
        .option pop
        "#
    );

    unsafe extern "C" {
        static __kernel_end: u8;
        static __user_code_start: u8;
        static __user_code_end: u8;
        fn machine_trap_entry();
        fn enter_user(
            entry: usize,
            stack_top: usize,
            argument_0: usize,
            argument_1: usize,
            argument_2: usize,
        );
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

    struct CapabilityDemo {
        root: Handle,
        receiver: Handle,
        sender: Handle,
        forged_sender: Handle,
    }

    struct WorldEndpointCaps {
        receiver: Handle,
        sender: Handle,
    }

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum DemoTaskState {
        Runnable,
        Waiting,
        Finished,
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
        kprintln!("Reversible World Machine — M5 world runtime on capability IPC");
        kprintln!("===============================================================");
        kprintln!("[boot] QEMU virt hart {hart_id} entered machine mode");

        configure_machine();
        kprintln!("[trap] machine trap vector installed");

        let frame_start = align_up(unsafe { &__kernel_end as *const u8 as usize }, PAGE_SIZE);
        NEXT_FRAME.store(frame_start, Ordering::SeqCst);
        kprintln!("[memory] deterministic 4 KiB physical frame allocator ready");

        let task_a = UserTask::new(1);
        let task_b = UserTask::new(2);
        kprintln!("[paging] two private Sv39 address spaces created");

        task_a.run(0, 0);
        let task_a_value = task_a.data_value();
        require(task_a_value == 1, "task A private page mismatch");
        kprintln!("[user] task A entered U-mode and wrote private value 1");

        task_b.run(0, 0);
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

        let capability_demo = bootstrap_capability_demo();
        kprintln!("[objects] frame/address-space/task/endpoint/IRQ kinds registered");
        kprintln!("[capability] attenuation and transfer cannot amplify rights: PASS");
        kprintln!("[capability] deleted handles cannot regain meaning after slot reuse: PASS");

        run_capability_ipc_demo(capability_demo);

        let world_trace = run_world_runtime_demo();

        match VirtioBlock::probe() {
            Ok(Some(mut disk)) => run_durable_demo(&mut disk, world_trace),
            Ok(None) => {}
            Err(message) => durable_fail(message),
        }

        kprintln!("[shutdown] controlled QEMU finisher");
        kprintln!("RWM-M5 PASS");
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

        fn run(&self, argument_1: usize, argument_2: usize) {
            CURRENT_TASK.store(self.id, Ordering::SeqCst);
            USER_ECALL_SEEN.store(false, Ordering::SeqCst);
            activate_address_space(self.root_frame);
            unsafe {
                enter_user(
                    USER_CODE_VA,
                    USER_STACK_TOP,
                    self.id,
                    argument_1,
                    argument_2,
                );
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

        fn world_trace(&self) -> WorldTrace {
            unsafe { read_volatile(self.data_frame as *const WorldTrace) }
        }
    }

    fn bootstrap_capability_demo() -> CapabilityDemo {
        CAPABILITIES.with(|system| {
            let root = cap_ok(
                system.bootstrap(
                    0,
                    ENDPOINT_OBJECT,
                    ObjectKind::Endpoint,
                    Rights::SEND | Rights::RECEIVE | Rights::CONTROL,
                ),
                "cannot create endpoint authority root",
            );

            for (object, kind, rights) in [
                (ObjectId::new(1), ObjectKind::Frame, Rights::MAP),
                (ObjectId::new(2), ObjectKind::AddressSpace, Rights::MAP),
                (ObjectId::new(3), ObjectKind::Task, Rights::CONTROL),
                (ObjectId::new(4), ObjectKind::Irq, Rights::ACK_IRQ),
            ] {
                cap_ok(
                    system.bootstrap(0, object, kind, rights),
                    "cannot register a kernel object capability",
                );
            }

            let send_only = cap_ok(
                system.attenuate(0, root, Rights::SEND),
                "cannot attenuate endpoint authority",
            );
            require(
                system.attenuate(0, send_only, Rights::SEND | Rights::RECEIVE)
                    == Err(CapabilityError::RightsAmplification),
                "attenuation amplified endpoint authority",
            );
            cap_ok(
                system.delete(0, send_only),
                "cannot delete attenuated capability",
            );
            require(
                system.authorize(0, send_only, ObjectKind::Endpoint, Rights::SEND)
                    == Err(CapabilityError::InvalidHandle),
                "deleted capability remained usable",
            );

            let receiver = cap_ok(
                system.transfer(0, root, 3, Rights::RECEIVE),
                "cannot transfer receive authority",
            );
            let sender = cap_ok(
                system.transfer(0, root, 4, Rights::SEND),
                "cannot transfer send authority",
            );
            require(
                system.transfer(4, sender, 6, Rights::RECEIVE)
                    == Err(CapabilityError::RightsAmplification),
                "capability transfer amplified rights",
            );

            let child = cap_ok(
                system.transfer(0, root, 6, Rights::SEND),
                "cannot create revocation child",
            );
            cap_ok(
                system.transfer(6, child, 7, Rights::SEND),
                "cannot create revocation grandchild",
            );

            CapabilityDemo {
                root,
                receiver,
                sender,
                forged_sender: Handle::from_raw(sender.raw()),
            }
        })
    }

    fn run_capability_ipc_demo(capabilities: CapabilityDemo) {
        let receiver = UserTask::new(3);
        let sender = UserTask::new(4);
        let intruder = UserTask::new(5);
        let mut states = [
            DemoTaskState::Runnable,
            DemoTaskState::Runnable,
            DemoTaskState::Runnable,
        ];
        let mut receiver_phase = 0;
        let mut decisions = 0;

        while let Some(index) = states
            .iter()
            .position(|state| *state == DemoTaskState::Runnable)
        {
            decisions += 1;
            require(decisions <= 4, "scheduler exceeded deterministic bound");
            match index {
                0 if receiver_phase == 0 => {
                    receiver.run(0, capabilities.receiver.raw() as usize);
                    require(
                        IPC_RECEIVER_WAITING.load(Ordering::SeqCst),
                        "receiver did not block at rendezvous",
                    );
                    states[0] = DemoTaskState::Waiting;
                    receiver_phase = 1;
                    kprintln!("[scheduler] receiver blocked at endpoint rendezvous");
                }
                0 => {
                    let message = IPC_MESSAGE.load(Ordering::SeqCst);
                    receiver.run(receiver_phase, message);
                    require(
                        receiver.data_value() == 3,
                        "receiver did not accept message",
                    );
                    states[0] = DemoTaskState::Finished;
                    kprintln!("[ipc] receiver resumed in U-mode and accepted message 42");
                }
                1 => {
                    sender.run(capabilities.sender.raw() as usize, 0);
                    require(sender.data_value() == 4, "authorized sender failed");
                    require(
                        IPC_MESSAGE_READY.load(Ordering::SeqCst)
                            && IPC_MESSAGE.load(Ordering::SeqCst) == 42,
                        "endpoint rendezvous lost its message",
                    );
                    states[1] = DemoTaskState::Finished;
                    if states[0] == DemoTaskState::Waiting {
                        states[0] = DemoTaskState::Runnable;
                    }
                    kprintln!("[ipc] endpoint capability authorized sender message 42");
                }
                2 => {
                    intruder.run(capabilities.forged_sender.raw() as usize, 0);
                    require(
                        intruder.data_value() == 5
                            && IPC_UNAUTHORIZED_DENIED.load(Ordering::SeqCst),
                        "task without endpoint authority was not denied",
                    );
                    states[2] = DemoTaskState::Finished;
                    kprintln!("[capability] copied raw handle denied in another task: PASS");
                }
                _ => require(false, "invalid scheduler state"),
            }
        }

        require(
            decisions == 4 && states.iter().all(|state| *state == DemoTaskState::Finished),
            "deterministic scheduler did not finish all tasks",
        );
        kprintln!("[scheduler] order receiver(block) -> sender -> receiver -> intruder: PASS");

        CAPABILITIES.with(|system| {
            require(
                system.revoke_descendants(0, capabilities.root, 3)
                    == Err(CapabilityError::RevocationBudgetExceeded),
                "undersized revocation budget changed authority",
            );
            require(
                system.authorize(4, capabilities.sender, ObjectKind::Endpoint, Rights::SEND)
                    == Ok(ENDPOINT_OBJECT),
                "failed revocation changed a descendant",
            );
            require(
                system.revoke_descendants(0, capabilities.root, 4) == Ok(4),
                "bounded revocation did not remove every descendant",
            );
            require(
                system.authorize(4, capabilities.sender, ObjectKind::Endpoint, Rights::SEND)
                    == Err(CapabilityError::InvalidHandle),
                "revoked sender authority remained usable",
            );
        });
        kprintln!("[revocation] budget 3 changed nothing; budget 4 removed 4 descendants");
    }

    fn run_world_runtime_demo() -> WorldTrace {
        let capabilities = CAPABILITIES.with(|system| {
            let root = cap_ok(
                system.bootstrap(
                    0,
                    WORLD_ENDPOINT_OBJECT,
                    ObjectKind::Endpoint,
                    Rights::SEND | Rights::RECEIVE | Rights::CONTROL,
                ),
                "cannot create world mailbox endpoint",
            );
            WorldEndpointCaps {
                receiver: cap_ok(
                    system.transfer(0, root, 6, Rights::RECEIVE),
                    "cannot delegate world mailbox receive authority",
                ),
                sender: cap_ok(
                    system.transfer(0, root, 7, Rights::SEND),
                    "cannot delegate observation send authority",
                ),
            }
        });

        let runtime = UserTask::new(6);
        let observation_source = UserTask::new(7);

        runtime.run(0, capabilities.receiver.raw() as usize);
        require(
            WORLD_RECEIVER_WAITING.load(Ordering::SeqCst),
            "world runtime did not block on its mailbox",
        );
        kprintln!("[mailbox] U-mode world runtime blocked awaiting one observation");

        observation_source.run(capabilities.sender.raw() as usize, 0);
        require(
            observation_source.data_value() == 7
                && WORLD_MESSAGE_READY.load(Ordering::SeqCst)
                && WORLD_MESSAGE.load(Ordering::SeqCst) == EXPECTED_OBSERVATION,
            "observation source did not deliver through capability IPC",
        );
        kprintln!("[mailbox] capability IPC delivered explicit observation 35");

        runtime.run(1, WORLD_MESSAGE.load(Ordering::SeqCst));
        let trace = runtime.world_trace();
        require(
            trace.marker == TRACE_MARKER,
            "user runtime trace marker mismatch",
        );
        require(
            trace.state_before == 7 && trace.observation == 35 && trace.state_after == 42,
            "atomic actor turn produced the wrong state",
        );
        require(
            trace.fault_state_before == trace.fault_state_after && trace.supervisor_faults == 1,
            "supervised fault exposed a partial state delta",
        );
        require(
            trace.branch_a_state == 42
                && trace.branch_b_state == 42
                && trace.frontier_position == 1
                && trace.winning_branch == 1
                && trace.stale_branch_denied == 1,
            "fork/frontier trace is incomplete",
        );
        require(
            trace.reversible_intent == 350
                && trace.provenance_parent_state == 7
                && trace.provenance_observation == 35
                && trace.completed == 1,
            "intent provenance trace is incomplete",
        );

        kprintln!("[turn] atomic Rust actor turn committed state 7 + 35 = 42");
        kprintln!("[supervisor] faulted turn left state byte-for-byte at 42");
        kprintln!("[fork] branches A and B retained equivalent execution state 42");
        kprintln!("[frontier] branch A claimed position 1; stale branch B was denied");
        kprintln!("[intent] reversible intent 350 recorded; no external adapter called");
        kprintln!("[explain] state 42 <- observation 35 <- parent state 7");
        trace
    }

    fn run_durable_demo(disk: &mut VirtioBlock, trace: WorldTrace) -> ! {
        kprintln!("[storage] virtio block device accepted durable read/write/flush");
        let current = durable_ok(recover(disk), "cannot recover durable heads");
        match current {
            None => first_durable_boot(disk, trace),
            Some(recovered) if recovered.generation == 1 => {
                second_durable_boot(disk, trace, recovered)
            }
            Some(recovered)
                if recovered.generation == 3
                    && recovered.state.outcome == ExternalOutcome::Ambiguous =>
            {
                kprintln!("[recovery] generation 3 restored the terminal ambiguous outcome");
                kprintln!("[ambiguity] automatic retry remains forbidden after another reboot");
                kprintln!("[shutdown] controlled QEMU finisher");
                kprintln!("RWM-M6 PASS");
                shutdown(FINISHER_PASS)
            }
            Some(_) => durable_fail("unexpected durable generation or state"),
        }
    }

    fn first_durable_boot(disk: &mut VirtioBlock, trace: WorldTrace) -> ! {
        kprintln!("[recovery] empty disk has no published world; initialization is explicit");
        let snapshot = DurableState::from_trace(trace);
        let first_plan = durable_ok(
            plan_publication(None, None, snapshot),
            "cannot plan initial snapshot",
        );
        durable_ok(
            execute_publication(disk, &first_plan),
            "cannot publish initial snapshot",
        );
        let first = durable_recovered(disk, "initial snapshot did not recover");
        require(
            first.generation == 0 && first.state == snapshot,
            "initial durable snapshot mismatch",
        );
        kprintln!("[snapshot] immutable generation 0 recorded complete world state 42");

        let claimed = durable_ok(
            first.state.claim_frontier(Branch::A),
            "branch A cannot claim the durable frontier",
        );
        require(
            first.state.claim_frontier(Branch::B).is_ok(),
            "forked branch B cannot form its competing proposal",
        );
        let claim_plan = durable_ok(
            plan_publication(Some(first), Some(first.state), claimed),
            "cannot plan frontier publication",
        );
        durable_ok(
            execute_publication(disk, &claim_plan),
            "cannot publish frontier claim",
        );
        let winner = durable_recovered(disk, "frontier claim did not recover");
        require(
            winner.generation == 1
                && winner.state.claim_owner == Some(Branch::A)
                && plan_publication(
                    Some(winner),
                    Some(first.state),
                    durable_ok(
                        first.state.claim_frontier(Branch::B),
                        "cannot reconstruct branch B proposal",
                    ),
                )
                .is_err(),
            "competing branch reused a claimed frontier",
        );
        kprintln!("[frontier] durable branch A won position 1; stale branch B is rejected");
        kprintln!("[reboot] generation 1 flushed; the next boot must recover it");
        kprintln!("[shutdown] controlled QEMU finisher");
        kprintln!("RWM-M6 BOOT1 PASS");
        shutdown(FINISHER_PASS)
    }

    fn second_durable_boot(disk: &mut VirtioBlock, trace: WorldTrace, recovered: Recovered) -> ! {
        require(
            recovered.state.state_after == trace.state_after as u64
                && recovered.state.claim_owner == Some(Branch::A)
                && !recovered.state.dispatch_started,
            "reboot did not restore the claimed world",
        );
        kprintln!("[recovery] generation 1 restored state 42 and branch A's frontier claim");

        let started = durable_ok(
            recovered.state.start_dispatch(Branch::A),
            "cannot start external dispatch",
        );
        require(
            !recovered.state.adapter_call_authorized(Branch::A),
            "adapter was authorized before DispatchStarted",
        );
        let dispatch_plan = durable_ok(
            plan_publication(Some(recovered), Some(recovered.state), started),
            "cannot plan DispatchStarted",
        );
        durable_ok(
            execute_publication(disk, &dispatch_plan),
            "cannot publish DispatchStarted",
        );
        let durable_dispatch = durable_recovered(disk, "DispatchStarted did not recover");
        require(
            durable_dispatch.generation == 2
                && durable_dispatch.state.adapter_call_authorized(Branch::A),
            "adapter was not authorized by durable DispatchStarted",
        );
        kprintln!("[dispatch] generation 2 flushed before the simulated adapter call");

        let ambiguous = durable_ok(
            durable_dispatch
                .state
                .record_outcome(Branch::A, ExternalOutcome::Ambiguous),
            "cannot record ambiguous adapter outcome",
        );
        let outcome_plan = durable_ok(
            plan_publication(
                Some(durable_dispatch),
                Some(durable_dispatch.state),
                ambiguous,
            ),
            "cannot plan ambiguous outcome",
        );
        durable_ok(
            execute_publication(disk, &outcome_plan),
            "cannot publish ambiguous outcome",
        );
        let terminal = durable_recovered(disk, "ambiguous outcome did not recover");
        require(
            terminal.generation == 3
                && terminal.state.outcome == ExternalOutcome::Ambiguous
                && !terminal.state.adapter_call_authorized(Branch::A),
            "ambiguous outcome remained retryable",
        );
        kprintln!("[adapter] simulated external result was ambiguous, not guessed");
        kprintln!("[ambiguity] generation 3 forbids automatic retry after uncertainty");
        kprintln!("[shutdown] controlled QEMU finisher");
        kprintln!("RWM-M6 PASS");
        shutdown(FINISHER_PASS)
    }

    fn durable_recovered(disk: &mut VirtioBlock, message: &str) -> Recovered {
        match durable_ok(recover(disk), message) {
            Some(recovered) => recovered,
            None => durable_fail(message),
        }
    }

    fn durable_ok<T>(result: Result<T, world_durable::Error>, message: &str) -> T {
        match result {
            Ok(value) => value,
            Err(error) => {
                kprintln!("[durability] {message}: {error:?}");
                durable_fail(message)
            }
        }
    }

    fn durable_fail(message: &str) -> ! {
        kprintln!("[durability] FAIL: {message}");
        kprintln!("RWM-M6 FAIL");
        shutdown(FINISHER_FAIL)
    }

    fn cap_ok<T>(result: Result<T, CapabilityError>, message: &str) -> T {
        match result {
            Ok(value) => value,
            Err(error) => {
                kprintln!("[capability] {message}: {error:?}");
                kprintln!("RWM-M5 FAIL");
                shutdown(FINISHER_FAIL)
            }
        }
    }

    #[unsafe(no_mangle)]
    extern "C" fn machine_trap(frame: *mut TrapFrame) -> usize {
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
            EXCEPTION_USER_ECALL => handle_user_ecall(unsafe { &mut *frame }, task),
            _ => {
                kprintln!(
                    "[trap] unexpected cause={} mepc={:#x} mtval={:#x}",
                    cause,
                    read_csr_mepc(),
                    read_csr_mtval()
                );
                kprintln!("RWM-M5 FAIL");
                shutdown(FINISHER_FAIL)
            }
        }
    }

    fn handle_user_ecall(frame: &mut TrapFrame, task: usize) -> usize {
        match frame.registers[FRAME_A7] {
            SYSCALL_EXIT => return_to_kernel(),
            SYSCALL_ENDPOINT_SEND => {
                let handle = Handle::from_raw(frame.registers[FRAME_A0] as u32);
                let authorized = CAPABILITIES.with(|system| {
                    system.authorize(task as u8, handle, ObjectKind::Endpoint, Rights::SEND)
                });
                let Ok(object) = authorized else {
                    IPC_UNAUTHORIZED_DENIED.store(true, Ordering::SeqCst);
                    return resume_after_syscall(frame, SYSCALL_CAPABILITY_DENIED);
                };
                let (receiver_waiting, message_ready, message) = endpoint_state(object);
                require(
                    receiver_waiting.load(Ordering::SeqCst),
                    "synchronous sender ran without a waiting receiver",
                );
                message.store(frame.registers[FRAME_A1], Ordering::SeqCst);
                message_ready.store(true, Ordering::SeqCst);
                receiver_waiting.store(false, Ordering::SeqCst);
                resume_after_syscall(frame, SYSCALL_OK)
            }
            SYSCALL_ENDPOINT_RECEIVE => {
                let handle = Handle::from_raw(frame.registers[FRAME_A0] as u32);
                let authorized = CAPABILITIES.with(|system| {
                    system.authorize(task as u8, handle, ObjectKind::Endpoint, Rights::RECEIVE)
                });
                let Ok(object) = authorized else {
                    return resume_after_syscall(frame, SYSCALL_CAPABILITY_DENIED);
                };
                let (receiver_waiting, _, _) = endpoint_state(object);
                require(
                    !receiver_waiting.swap(true, Ordering::SeqCst),
                    "endpoint already has a waiting receiver",
                );
                return_to_kernel()
            }
            syscall => {
                kprintln!("[syscall] unknown number {syscall} from task {task}");
                kprintln!("RWM-M5 FAIL");
                shutdown(FINISHER_FAIL)
            }
        }
    }

    fn endpoint_state(
        object: ObjectId,
    ) -> (
        &'static AtomicBool,
        &'static AtomicBool,
        &'static AtomicUsize,
    ) {
        if object == ENDPOINT_OBJECT {
            (&IPC_RECEIVER_WAITING, &IPC_MESSAGE_READY, &IPC_MESSAGE)
        } else if object == WORLD_ENDPOINT_OBJECT {
            (
                &WORLD_RECEIVER_WAITING,
                &WORLD_MESSAGE_READY,
                &WORLD_MESSAGE,
            )
        } else {
            kprintln!("[ipc] capability names unknown endpoint {}", object.raw());
            kprintln!("RWM-M5 FAIL");
            shutdown(FINISHER_FAIL)
        }
    }

    fn resume_after_syscall(frame: &mut TrapFrame, result: usize) -> usize {
        frame.registers[FRAME_A0] = result;
        write_csr_mepc(read_csr_mepc() + 4);
        0
    }

    fn return_to_kernel() -> usize {
        USER_ECALL_SEEN.store(true, Ordering::SeqCst);
        let mut status = read_csr_mstatus();
        status = (status & !MSTATUS_MPP_MASK) | MSTATUS_MPP_MACHINE | MSTATUS_MPIE;
        write_csr_mstatus(status);
        write_csr_mepc(user_return as *const () as usize);
        1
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
            kprintln!("RWM-M5 FAIL");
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
        kprintln!("RWM-M5 FAIL");
        shutdown(FINISHER_FAIL)
    }
}
