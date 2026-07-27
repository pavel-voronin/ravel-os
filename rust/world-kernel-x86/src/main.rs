#![cfg_attr(target_os = "none", no_std)]
#![cfg_attr(target_os = "none", no_main)]

#[cfg(not(target_os = "none"))]
fn main() {
    println!("world-kernel-x86 builds for x86_64-unknown-none");
}

#[cfg(target_os = "none")]
mod kernel {
    mod console;
    mod interrupts;
    mod keyboard;
    mod limine;
    mod shell;
    mod virtio_block;
    mod virtio_net;

    use self::{
        console::FramebufferConsole,
        keyboard::{Decoder, Key},
        limine::{
            BaseRevision, ExecutableAddressRequest, ExecutableCmdlineRequest, FramebufferRequest,
            HhdmRequest, RequestsEndMarker, RequestsStartMarker, StackSizeRequest,
        },
        shell::{Action, Shell},
        virtio_block::{Region, VirtioBlock},
        virtio_net::VirtioNet,
    };
    use core::{
        arch::asm,
        cell::UnsafeCell,
        fmt::{self, Write},
        panic::PanicInfo,
    };
    use world_fs::{
        WorldFs,
        durable::{REQUIRED_SECTORS, execute_publication, plan_publication, recover},
    };
    use world_net::{
        Broker, Configuration, DEFAULT_SERVICE_PORT, EndpointCapability, Ingress,
        Rights as NetworkRights,
    };

    #[used]
    #[unsafe(link_section = ".limine_requests")]
    static BASE_REVISION: BaseRevision = BaseRevision::new();

    #[used]
    #[unsafe(link_section = ".limine_requests_start")]
    static REQUESTS_START: RequestsStartMarker = RequestsStartMarker::new();

    #[used]
    #[unsafe(link_section = ".limine_requests")]
    static FRAMEBUFFER_REQUEST: FramebufferRequest = FramebufferRequest::new();

    #[used]
    #[unsafe(link_section = ".limine_requests")]
    static CMDLINE_REQUEST: ExecutableCmdlineRequest = ExecutableCmdlineRequest::new();

    #[used]
    #[unsafe(link_section = ".limine_requests")]
    static STACK_SIZE_REQUEST: StackSizeRequest = StackSizeRequest::new(512 * 1024);

    #[used]
    #[unsafe(link_section = ".limine_requests")]
    static HHDM_REQUEST: HhdmRequest = HhdmRequest::new();

    #[used]
    #[unsafe(link_section = ".limine_requests")]
    static EXECUTABLE_ADDRESS_REQUEST: ExecutableAddressRequest = ExecutableAddressRequest::new();

    #[used]
    #[unsafe(link_section = ".limine_requests_end")]
    static REQUESTS_END: RequestsEndMarker = RequestsEndMarker::new();

    const COM1: u16 = 0x3f8;
    const QEMU_DEBUG_EXIT: u16 = 0xf4;
    const INPUT_BYTES: usize = 128;
    const WORLDFS_START_SECTOR: u64 = 258_048;

    struct NetworkService {
        device: VirtioNet,
        broker: Broker,
        endpoint: EndpointCapability,
    }

    struct Serial;

    impl Serial {
        fn initialize() {
            unsafe {
                outb(COM1 + 1, 0x00);
                outb(COM1 + 3, 0x80);
                outb(COM1, 0x03);
                outb(COM1 + 1, 0x00);
                outb(COM1 + 3, 0x03);
                outb(COM1 + 2, 0xc7);
                outb(COM1 + 4, 0x0b);
            }
        }

        fn put(&mut self, byte: u8) {
            while unsafe { inb(COM1 + 5) } & 0x20 == 0 {
                core::hint::spin_loop();
            }
            unsafe { outb(COM1, byte) };
        }
    }

    impl Write for Serial {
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

    struct ConsoleCell(UnsafeCell<Option<FramebufferConsole>>);
    unsafe impl Sync for ConsoleCell {}

    impl ConsoleCell {
        const fn new() -> Self {
            Self(UnsafeCell::new(None))
        }

        fn initialize(&self, console: FramebufferConsole) {
            unsafe { *self.0.get() = Some(console) };
        }

        fn with(&self, operation: impl FnOnce(&mut FramebufferConsole)) {
            unsafe {
                if let Some(console) = (&mut *self.0.get()).as_mut() {
                    operation(console);
                }
            }
        }
    }

    static CONSOLE: ConsoleCell = ConsoleCell::new();

    struct KernelOutput;

    impl Write for KernelOutput {
        fn write_str(&mut self, text: &str) -> fmt::Result {
            Serial.write_str(text)?;
            CONSOLE.with(|console| {
                let _ = console.write_str(text);
            });
            Ok(())
        }
    }

    macro_rules! kprint {
        ($($arg:tt)*) => {{
            let _ = write!(KernelOutput, $($arg)*);
        }};
    }

    macro_rules! kprintln {
        () => {{
            let _ = writeln!(KernelOutput);
        }};
        ($($arg:tt)*) => {{
            let _ = writeln!(KernelOutput, $($arg)*);
        }};
    }

    macro_rules! serial_println {
        ($($arg:tt)*) => {{
            let _ = writeln!(Serial, $($arg)*);
        }};
    }

    #[unsafe(no_mangle)]
    extern "C" fn _start() -> ! {
        Serial::initialize();
        serial_println!();
        serial_println!("Reversible World Machine x86_64");
        serial_println!("================================");
        serial_println!("[boot] Limine entered the freestanding kernel");

        if !BASE_REVISION.is_supported() {
            fail("unsupported Limine base revision");
        }

        let response = FRAMEBUFFER_REQUEST
            .get_response()
            .unwrap_or_else(|| fail("framebuffer response missing"));
        let framebuffer = response
            .first()
            .unwrap_or_else(|| fail("no graphical framebuffer"));
        let console = FramebufferConsole::new(framebuffer).unwrap_or_else(|message| fail(message));
        CONSOLE.initialize(console);

        kprintln!(
            "[graphics] linear framebuffer {}x{}x{} active",
            framebuffer.width,
            framebuffer.height,
            framebuffer.bpp
        );
        kprintln!("[image] x86_64 kernel reached a graphical boot screen");
        kprintln!("RWM-X86-X0 PASS");

        let mode = CMDLINE_REQUEST
            .get_response()
            .and_then(|response| response.cmdline())
            .unwrap_or("interactive");
        let executable = EXECUTABLE_ADDRESS_REQUEST
            .get_response()
            .unwrap_or_else(|| fail("executable address response missing"));
        if mode.contains("persist-create")
            || mode.contains("persist-update")
            || mode.contains("persist-recover")
        {
            run_persistence_mode(mode, executable.physical_base, executable.virtual_base);
        }
        if mode.contains("nettest") {
            run_network_mode(executable.physical_base, executable.virtual_base);
        }
        let mut shell = Shell::new();
        if mode.split_ascii_whitespace().any(|word| word == "selftest") {
            run_self_test(&mut shell);
        }

        let hhdm_offset = HHDM_REQUEST
            .get_response()
            .map(|response| response.offset)
            .unwrap_or_else(|| fail("higher-half direct map response missing"));
        interrupts::initialize(
            hhdm_offset,
            executable.physical_base,
            executable.virtual_base,
        );
        kprintln!("[input] IDT, I/O APIC, and PS/2 keyboard IRQ1 active");
        kprintln!("RWM-X86-X1 READY");
        match VirtioBlock::initialize(executable.physical_base, executable.virtual_base) {
            Ok(mut block) => {
                kprintln!(
                    "[block] interactive virtio-blk device: {} sectors",
                    block.capacity_sectors()
                );
                match Region::new(&mut block, WORLDFS_START_SECTOR, REQUIRED_SECTORS) {
                    Ok(mut region) => {
                        let shell = match recover(&mut region) {
                            Ok(Some(recovered)) => {
                                kprintln!(
                                    "[worldfs] recovered durable publication {}",
                                    recovered.publication_generation
                                );
                                Shell::from_recovered(
                                    recovered.filesystem,
                                    recovered.capability,
                                    recovered.publication_generation,
                                )
                            }
                            Ok(None) => {
                                kprintln!("[worldfs] no durable root; starting an unsynced world");
                                shell
                            }
                            Err(_) => {
                                kprintln!(
                                    "[worldfs] storage read failed; continuing memory-resident"
                                );
                                shell
                            }
                        };
                        launch_interactive(
                            shell,
                            Some(&mut region),
                            executable.physical_base,
                            executable.virtual_base,
                        )
                    }
                    Err(_) => {
                        kprintln!("[worldfs] reserved storage region unavailable");
                        launch_interactive(
                            shell,
                            None,
                            executable.physical_base,
                            executable.virtual_base,
                        )
                    }
                }
            }
            Err(_) => {
                kprintln!("[block] no supported virtio device; WorldFS is memory-resident");
                launch_interactive(
                    shell,
                    None,
                    executable.physical_base,
                    executable.virtual_base,
                )
            }
        }
    }

    fn run_persistence_mode(mode: &str, executable_physical: u64, executable_virtual: u64) -> ! {
        let mut block = VirtioBlock::initialize(executable_physical, executable_virtual)
            .unwrap_or_else(|_| fail_x2("legacy virtio-blk device initialization failed"));
        kprintln!(
            "[block] legacy virtio-blk PCI device: {} sectors",
            block.capacity_sectors()
        );
        let mut region = Region::new(&mut block, WORLDFS_START_SECTOR, REQUIRED_SECTORS)
            .unwrap_or_else(|_| fail_x2("reserved WorldFS region is outside the disk"));

        if mode.contains("persist-create") {
            if recover(&mut region)
                .unwrap_or_else(|_| fail_x2("blank-media recovery failed"))
                .is_some()
            {
                fail_x2("create mode found an unexpected durable root");
            }
            let mut filesystem = WorldFs::new();
            let initial = filesystem.root_capability();
            let current = filesystem
                .write(initial, b"/persistent", b"survives-reboot")
                .unwrap_or_else(|_| fail_x2("initial durable file creation failed"));
            let publication = plan_publication(&filesystem, current, 0)
                .unwrap_or_else(|_| fail_x2("initial publication plan failed"));
            execute_publication(&publication, &mut region)
                .unwrap_or_else(|_| fail_x2("initial publication I/O failed"));
            kprintln!(
                "[worldfs] published generation {} with flush-before-head ordering",
                publication.generation()
            );
            kprintln!("RWM-X86-X2 CREATE PASS");
            shutdown(0x10);
        }

        let recovered = recover(&mut region)
            .unwrap_or_else(|_| fail_x2("durable recovery I/O failed"))
            .unwrap_or_else(|| fail_x2("durable WorldFS root missing"));
        if mode.contains("persist-update") {
            if recovered
                .filesystem
                .read(recovered.capability, b"/persistent")
                != Ok(&b"survives-reboot"[..])
                || recovered.publication_generation != 1
            {
                fail_x2("first reboot did not recover generation one");
            }
            kprintln!("[worldfs] reboot recovered generation 1 and /persistent: PASS");
            let mut filesystem = recovered.filesystem;
            let current = filesystem
                .write(recovered.capability, b"/persistent", b"second-generation")
                .unwrap_or_else(|_| fail_x2("second durable file write failed"));
            let publication =
                plan_publication(&filesystem, current, recovered.publication_generation)
                    .unwrap_or_else(|_| fail_x2("second publication plan failed"));
            execute_publication(&publication, &mut region)
                .unwrap_or_else(|_| fail_x2("second publication I/O failed"));
            kprintln!("[worldfs] replacement generation 2 flushed: PASS");
            kprintln!("RWM-X86-X2 UPDATE PASS");
            shutdown(0x10);
        }

        if recovered.publication_generation != 2
            || recovered
                .filesystem
                .read(recovered.capability, b"/persistent")
                != Ok(&b"second-generation"[..])
        {
            fail_x2("second reboot did not recover generation two");
        }
        kprintln!("[worldfs] second reboot recovered generation 2 exactly: PASS");
        kprintln!("RWM-X86-X2 RECOVER PASS");
        shutdown(0x10)
    }

    fn run_network_mode(executable_physical: u64, executable_virtual: u64) -> ! {
        let mut block = VirtioBlock::initialize(executable_physical, executable_virtual)
            .unwrap_or_else(|_| fail_x3("legacy virtio-blk initialization failed"));
        let mut region = Region::new(&mut block, WORLDFS_START_SECTOR, REQUIRED_SECTORS)
            .unwrap_or_else(|_| fail_x3("durable dispatch region unavailable"));
        let mut shell = match recover(&mut region) {
            Ok(Some(recovered)) => Shell::from_recovered(
                recovered.filesystem,
                recovered.capability,
                recovered.publication_generation,
            ),
            Ok(None) => Shell::new(),
            Err(_) => fail_x3("WorldFS recovery failed"),
        };
        let mut device = VirtioNet::initialize(executable_physical, executable_virtual)
            .unwrap_or_else(|_| fail_x3("legacy virtio-net initialization failed"));
        let configuration = Configuration {
            mac: device.mac(),
            ipv4: [10, 0, 2, 15],
            service_port: DEFAULT_SERVICE_PORT,
        };
        let mut broker = Broker::recover(configuration, shell.network_frontier())
            .unwrap_or_else(|_| fail_x3("network frontier is exhausted"));
        let endpoint = broker.endpoint();
        kprintln!(
            "[network] virtio-net {:02x}:{:02x}:{:02x}:{:02x}:{:02x}:{:02x}",
            configuration.mac[0],
            configuration.mac[1],
            configuration.mac[2],
            configuration.mac[3],
            configuration.mac[4],
            configuration.mac[5]
        );
        kprintln!(
            "[network] endpoint capability receive={} send={} at 10.0.2.15:{}",
            endpoint.rights().contains(world_net::Rights::RECEIVE),
            endpoint.rights().contains(world_net::Rights::SEND),
            configuration.service_port
        );
        kprintln!("RWM-X86-X3 READY");

        loop {
            let frame = match device.receive() {
                Ok(Some(frame)) => frame,
                Ok(None) => {
                    core::hint::spin_loop();
                    continue;
                }
                Err(_) => fail_x3("virtio-net receive failed"),
            };
            match broker
                .observe(endpoint, frame.as_bytes())
                .unwrap_or(Ingress::Dropped(world_net::Error::MalformedFrame))
            {
                Ingress::Control(reply) => {
                    device
                        .transmit_control(&reply)
                        .unwrap_or_else(|_| fail_x3("control-plane transmission failed"));
                }
                Ingress::Dropped(_) => {}
                Ingress::Application {
                    observation,
                    intent,
                } => {
                    kprintln!(
                        "[network] recorded observation {} from {}.{}.{}.{}:{}",
                        observation.id(),
                        observation.source_ipv4()[0],
                        observation.source_ipv4()[1],
                        observation.source_ipv4()[2],
                        observation.source_ipv4()[3],
                        observation.source_port()
                    );
                    let expected_frontier = broker.frontier();
                    let reserved = broker
                        .reserve(endpoint, intent, expected_frontier)
                        .unwrap_or_else(|_| fail_x3("endpoint capability denied reservation"));
                    let dispatch = broker
                        .publish_dispatch(reserved, |record| {
                            if !shell.record_network_dispatch(record) {
                                return Err(());
                            }
                            let publication = plan_publication(
                                shell.filesystem(),
                                shell.current(),
                                shell.publication_generation(),
                            )
                            .map_err(|_| ())?;
                            execute_publication(&publication, &mut region).map_err(|_| ())?;
                            shell.mark_published(publication.generation());
                            Ok(publication.generation())
                        })
                        .unwrap_or_else(|_| fail_x3("DispatchStarted publication failed"));
                    kprintln!(
                        "[network] DispatchStarted {} durable in WorldFS publication {}",
                        dispatch.record().intent_id(),
                        dispatch.publication_generation()
                    );
                    device
                        .transmit_application(&dispatch)
                        .unwrap_or_else(|_| fail_x3("authorized UDP transmission failed"));
                    kprintln!("[network] authorized UDP response transmitted: PASS");
                    kprintln!("RWM-X86-X3 PASS");
                    loop {
                        core::hint::spin_loop();
                    }
                }
            }
        }
    }

    fn run_self_test(shell: &mut Shell) -> ! {
        let mut decoder = Decoder::new();
        let decoder_pass = decoder.feed(0x2a).is_none()
            && decoder.feed(0x1e) == Some(Key::Character(b'A'))
            && decoder.feed(0xaa).is_none()
            && decoder.feed(0x1c) == Some(Key::Enter)
            && decoder.feed(0x0e) == Some(Key::Backspace);
        kprintln!(
            "[keyboard] set-1 decoder handles shift, enter, and backspace: {}",
            pass(decoder_pass)
        );
        let filesystem_pass = shell.self_test(&mut KernelOutput);
        if !decoder_pass || !filesystem_pass {
            kprintln!("RWM-X86-X1 FAIL");
            shutdown(0x11);
        }
        kprintln!("[shell] capability-oriented command runtime initialized: PASS");
        kprintln!("RWM-X86-X1 PASS");
        kprintln!("RWM-X86-X2-PREVIEW PASS");
        shutdown(0x10)
    }

    fn launch_interactive(
        shell: Shell,
        storage: Option<&mut Region<'_>>,
        executable_physical: u64,
        executable_virtual: u64,
    ) -> ! {
        let network = match VirtioNet::initialize(executable_physical, executable_virtual) {
            Ok(device) => {
                let configuration = Configuration {
                    mac: device.mac(),
                    ipv4: [10, 0, 2, 15],
                    service_port: DEFAULT_SERVICE_PORT,
                };
                match Broker::recover(configuration, shell.network_frontier()) {
                    Ok(broker) => {
                        let endpoint = broker.endpoint();
                        kprintln!(
                            "[network] virtio-net online at 10.0.2.15:{}; frontier {}",
                            configuration.service_port,
                            broker.frontier()
                        );
                        Some(NetworkService {
                            device,
                            broker,
                            endpoint,
                        })
                    }
                    Err(_) => {
                        kprintln!("[network] durable frontier exhausted; service disabled");
                        None
                    }
                }
            }
            Err(_) => {
                kprintln!("[network] no supported virtio-net device");
                None
            }
        };
        shell.banner(&mut KernelOutput);
        shell.prompt(&mut KernelOutput);
        interactive_shell(shell, storage, network)
    }

    fn interactive_shell(
        mut shell: Shell,
        mut storage: Option<&mut Region<'_>>,
        mut network: Option<NetworkService>,
    ) -> ! {
        let mut decoder = Decoder::new();
        let mut input = [0_u8; INPUT_BYTES];
        let mut length = 0_usize;
        loop {
            while let Some(scancode) = keyboard::pop_scancode() {
                let Some(key) = decoder.feed(scancode) else {
                    continue;
                };
                match key {
                    Key::Character(byte) if length < input.len() => {
                        input[length] = byte;
                        length += 1;
                        kprint!("{}", byte as char);
                    }
                    Key::Character(_) => {}
                    Key::Backspace if length != 0 => {
                        length -= 1;
                        kprint!("\u{8}");
                    }
                    Key::Backspace => {}
                    Key::Enter => {
                        kprintln!();
                        match shell.execute(&input[..length], &mut KernelOutput) {
                            Action::Continue => {}
                            Action::Clear => {
                                CONSOLE.with(FramebufferConsole::clear_content);
                                shell.banner(&mut KernelOutput);
                            }
                            Action::Sync => match storage.as_deref_mut() {
                                Some(region) => {
                                    match plan_publication(
                                        shell.filesystem(),
                                        shell.current(),
                                        shell.publication_generation(),
                                    ) {
                                        Ok(publication) => {
                                            match execute_publication(&publication, region) {
                                                Ok(()) => {
                                                    shell.mark_published(publication.generation());
                                                    kprintln!(
                                                        "durable WorldFS publication {} flushed",
                                                        publication.generation()
                                                    );
                                                }
                                                Err(_) => {
                                                    kprintln!(
                                                        "WorldFS sync failed during device I/O"
                                                    );
                                                }
                                            }
                                        }
                                        Err(_) => {
                                            kprintln!("WorldFS sync rejected before device I/O");
                                        }
                                    }
                                }
                                None => {
                                    kprintln!(
                                        "no supported block capability; WorldFS remains in memory"
                                    );
                                }
                            },
                            Action::NetworkStatus => match network.as_ref() {
                                Some(service) => {
                                    let rights = service.endpoint.rights();
                                    kprintln!(
                                        "network 10.0.2.15:{} receive={} send={} frontier={}",
                                        DEFAULT_SERVICE_PORT,
                                        rights.contains(NetworkRights::RECEIVE),
                                        rights.contains(NetworkRights::SEND),
                                        service.broker.frontier()
                                    );
                                }
                                None => {
                                    kprintln!("no supported network device capability");
                                }
                            },
                            Action::NetworkReadonly => match network.as_mut() {
                                Some(service) => {
                                    service.endpoint =
                                        service.endpoint.attenuate(NetworkRights::RECEIVE);
                                    kprintln!(
                                        "network endpoint attenuated to receive-only; send cannot be regained"
                                    );
                                }
                                None => {
                                    kprintln!("no supported network device capability");
                                }
                            },
                            Action::Shutdown => {
                                kprintln!("System halted. On hardware, power off safely.");
                                shutdown(0x10);
                            }
                        }
                        input.fill(0);
                        length = 0;
                        shell.prompt(&mut KernelOutput);
                    }
                }
            }
            if let Some(service) = network.as_mut() {
                poll_network(service, &mut shell, storage.as_deref_mut());
                core::hint::spin_loop();
            } else {
                interrupts::wait();
            }
        }
    }

    fn poll_network(
        service: &mut NetworkService,
        shell: &mut Shell,
        storage: Option<&mut Region<'_>>,
    ) {
        let frame = match service.device.receive() {
            Ok(Some(frame)) => frame,
            Ok(None) => return,
            Err(_) => {
                kprintln!("[network] receive error; packet ignored");
                return;
            }
        };
        let ingress = match service.broker.observe(service.endpoint, frame.as_bytes()) {
            Ok(ingress) => ingress,
            Err(_) => {
                kprintln!("[network] endpoint receive capability denied input");
                return;
            }
        };
        match ingress {
            Ingress::Control(reply) => {
                if service.device.transmit_control(&reply).is_err() {
                    kprintln!("[network] control-plane transmit failed");
                }
            }
            Ingress::Dropped(_) => {}
            Ingress::Application {
                observation,
                intent,
            } => {
                kprintln!(
                    "[network] observation {} requests the delegated UDP endpoint",
                    observation.id()
                );
                let Some(region) = storage else {
                    kprintln!(
                        "[network] reply denied: durable DispatchStarted storage unavailable"
                    );
                    return;
                };
                let expected_frontier = service.broker.frontier();
                let reserved =
                    match service
                        .broker
                        .reserve(service.endpoint, intent, expected_frontier)
                    {
                        Ok(reserved) => reserved,
                        Err(_) => {
                            kprintln!("[network] reply denied by endpoint send capability");
                            return;
                        }
                    };
                let dispatch = match service.broker.publish_dispatch(reserved, |record| {
                    if !shell.record_network_dispatch(record) {
                        return Err(());
                    }
                    let publication = plan_publication(
                        shell.filesystem(),
                        shell.current(),
                        shell.publication_generation(),
                    )
                    .map_err(|_| ())?;
                    execute_publication(&publication, region).map_err(|_| ())?;
                    shell.mark_published(publication.generation());
                    Ok(publication.generation())
                }) {
                    Ok(dispatch) => dispatch,
                    Err(_) => {
                        kprintln!("[network] reply denied: DispatchStarted did not become durable");
                        return;
                    }
                };
                if service.device.transmit_application(&dispatch).is_err() {
                    kprintln!("[network] authorized reply transmission failed");
                    return;
                }
                kprintln!(
                    "[network] durable authorized reply {} transmitted at frontier {}",
                    dispatch.record().intent_id(),
                    dispatch.record().frontier_position()
                );
            }
        }
    }

    fn fail(message: &str) -> ! {
        serial_println!("[x86] FAIL: {message}");
        serial_println!("RWM-X86-X0 FAIL");
        shutdown(0x11)
    }

    fn fail_x2(message: &str) -> ! {
        kprintln!("[x86 storage] FAIL: {message}");
        kprintln!("RWM-X86-X2 FAIL");
        shutdown(0x11)
    }

    fn fail_x3(message: &str) -> ! {
        kprintln!("[x86 network] FAIL: {message}");
        kprintln!("RWM-X86-X3 FAIL");
        shutdown(0x11)
    }

    fn shutdown(code: u8) -> ! {
        unsafe { outb(QEMU_DEBUG_EXIT, code) };
        loop {
            unsafe { asm!("cli; hlt") };
        }
    }

    fn pass(condition: bool) -> &'static str {
        if condition { "PASS" } else { "FAIL" }
    }

    unsafe fn outb(port: u16, value: u8) {
        unsafe {
            asm!("out dx, al", in("dx") port, in("al") value, options(nomem, nostack));
        }
    }

    unsafe fn inb(port: u16) -> u8 {
        let value;
        unsafe {
            asm!("in al, dx", in("dx") port, out("al") value, options(nomem, nostack));
        }
        value
    }

    #[panic_handler]
    fn panic(info: &PanicInfo<'_>) -> ! {
        serial_println!("[panic] {info}");
        serial_println!("RWM-X86-X1 FAIL");
        shutdown(0x12)
    }
}
