#![cfg_attr(target_os = "none", no_std)]
#![cfg_attr(target_os = "none", no_main)]

#[cfg(not(target_os = "none"))]
fn main() {
    println!("world-kernel-x86 builds for x86_64-unknown-none");
}

#[cfg(target_os = "none")]
mod kernel {
    mod limine;

    use self::limine::{
        BaseRevision, Framebuffer, FramebufferRequest, RequestsEndMarker, RequestsStartMarker,
    };
    use core::{
        arch::asm,
        fmt::{self, Write},
        panic::PanicInfo,
        ptr::write_volatile,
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
    #[unsafe(link_section = ".limine_requests_end")]
    static REQUESTS_END: RequestsEndMarker = RequestsEndMarker::new();

    const COM1: u16 = 0x3f8;
    const QEMU_DEBUG_EXIT: u16 = 0xf4;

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
        paint_boot_screen(framebuffer);
        serial_println!(
            "[graphics] linear framebuffer {}x{}x{} active",
            framebuffer.width,
            framebuffer.height,
            framebuffer.bpp
        );
        serial_println!("[image] x86_64 kernel reached a graphical boot screen");
        serial_println!("RWM-X86-X0 PASS");
        shutdown(0x10)
    }

    fn paint_boot_screen(framebuffer: &Framebuffer) {
        let width = framebuffer.width as usize;
        let height = framebuffer.height as usize;
        let stride = framebuffer.pitch as usize / 4;
        let address = framebuffer.address() as *mut u32;
        if framebuffer.bpp != 32 || !framebuffer.is_rgb() {
            fail("framebuffer is not 32-bit RGB");
        }
        if width < 400 || height < 240 || width > 16_384 || height > 16_384 {
            fail("framebuffer dimensions are outside the X0 bounds");
        }
        if !framebuffer.pitch.is_multiple_of(4) || stride < width || address.is_null() {
            fail("framebuffer memory layout is invalid");
        }
        let navy = framebuffer.rgb(11, 16, 32);
        let blue = framebuffer.rgb(36, 53, 88);
        let teal = framebuffer.rgb(17, 156, 139);
        let white = framebuffer.rgb(238, 242, 255);
        let muted = framebuffer.rgb(151, 163, 190);

        for y in 0..height {
            let band = if y < height / 7 {
                blue
            } else if y < height * 6 / 7 {
                navy
            } else {
                teal
            };
            for x in 0..width {
                let accent = if x < width / 64 || x >= width - width / 64 {
                    teal
                } else {
                    band
                };
                unsafe {
                    write_volatile(address.add(y * stride + x), accent);
                }
            }
        }

        let scale = (width / 220).clamp(2, 5);
        let left = width / 12;
        let first_line = height / 3;
        draw_text(
            address,
            stride,
            left,
            first_line,
            scale,
            white,
            "REVERSIBLE WORLD MACHINE",
        );
        draw_text(
            address,
            stride,
            left,
            first_line + scale * 12,
            scale,
            teal,
            "BOOTABLE X86_64 KERNEL",
        );
        draw_text(
            address,
            stride,
            left,
            first_line + scale * 24,
            scale,
            muted,
            "BIOS / UEFI / FRAMEBUFFER",
        );
        draw_text(
            address,
            stride,
            left,
            first_line + scale * 40,
            scale,
            white,
            "MILESTONE X0 READY",
        );
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_text(
        address: *mut u32,
        stride: usize,
        left: usize,
        top: usize,
        scale: usize,
        color: u32,
        text: &str,
    ) {
        let mut cursor = left;
        for character in text.bytes() {
            let glyph = glyph(character);
            for (row, bits) in glyph.into_iter().enumerate() {
                for column in 0..5 {
                    if bits & (1 << (4 - column)) == 0 {
                        continue;
                    }
                    for pixel_y in 0..scale {
                        for pixel_x in 0..scale {
                            unsafe {
                                write_volatile(
                                    address.add(
                                        (top + row * scale + pixel_y) * stride
                                            + cursor
                                            + column * scale
                                            + pixel_x,
                                    ),
                                    color,
                                );
                            }
                        }
                    }
                }
            }
            cursor += scale * 6;
        }
    }

    fn glyph(character: u8) -> [u8; 7] {
        match character {
            b'A' => [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
            b'B' => [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
            b'C' => [0x0f, 0x10, 0x10, 0x10, 0x10, 0x10, 0x0f],
            b'D' => [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
            b'E' => [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
            b'F' => [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
            b'I' => [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x1f],
            b'K' => [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
            b'L' => [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
            b'M' => [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
            b'N' => [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
            b'O' => [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
            b'R' => [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
            b'S' => [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
            b'T' => [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
            b'U' => [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
            b'V' => [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
            b'W' => [0x11, 0x11, 0x11, 0x15, 0x15, 0x15, 0x0a],
            b'X' => [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
            b'Y' => [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
            b'0' => [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
            b'4' => [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
            b'6' => [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
            b'8' => [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
            b'_' => [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1f],
            b'/' => [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
            b' ' => [0; 7],
            _ => [0x1f, 0x01, 0x02, 0x04, 0x00, 0x04, 0x00],
        }
    }

    fn fail(message: &str) -> ! {
        serial_println!("[x86] FAIL: {message}");
        serial_println!("RWM-X86-X0 FAIL");
        shutdown(0x11)
    }

    fn shutdown(code: u8) -> ! {
        unsafe { outb(QEMU_DEBUG_EXIT, code) };
        loop {
            unsafe { asm!("hlt") };
        }
    }

    unsafe fn outb(port: u16, value: u8) {
        unsafe { asm!("out dx, al", in("dx") port, in("al") value) };
    }

    unsafe fn inb(port: u16) -> u8 {
        let value;
        unsafe { asm!("in al, dx", in("dx") port, out("al") value) };
        value
    }

    #[panic_handler]
    fn panic(info: &PanicInfo<'_>) -> ! {
        serial_println!("[panic] {info}");
        serial_println!("RWM-X86-X0 FAIL");
        shutdown(0x12)
    }
}
