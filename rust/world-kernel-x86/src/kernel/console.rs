use core::{
    fmt,
    ptr::{read_volatile, write_volatile},
};

use super::limine::Framebuffer;

pub struct FramebufferConsole {
    address: *mut u32,
    width: usize,
    height: usize,
    stride: usize,
    scale: usize,
    margin: usize,
    content_top: usize,
    cursor_column: usize,
    cursor_row: usize,
    columns: usize,
    rows: usize,
    background: u32,
    header: u32,
    foreground: u32,
    accent: u32,
    muted: u32,
}

impl FramebufferConsole {
    pub fn new(framebuffer: &Framebuffer) -> Result<Self, &'static str> {
        let width = framebuffer.width as usize;
        let height = framebuffer.height as usize;
        let stride = framebuffer.pitch as usize / 4;
        let address = framebuffer.address().cast::<u32>();
        if framebuffer.bpp != 32 || !framebuffer.is_rgb() {
            return Err("framebuffer is not 32-bit RGB");
        }
        if width < 400 || height < 240 || width > 16_384 || height > 16_384 {
            return Err("framebuffer dimensions are outside the X1 bounds");
        }
        if !framebuffer.pitch.is_multiple_of(4) || stride < width || address.is_null() {
            return Err("framebuffer memory layout is invalid");
        }

        let scale = if width >= 800 && height >= 480 { 2 } else { 1 };
        let margin = scale * 8;
        let content_top = (height / 6).max(scale * 42);
        let columns = (width - margin * 2) / (scale * 6);
        let rows = (height - content_top - margin) / (scale * 9);
        if columns < 40 || rows < 10 {
            return Err("framebuffer cannot hold the bounded console");
        }

        let mut console = Self {
            address,
            width,
            height,
            stride,
            scale,
            margin,
            content_top,
            cursor_column: 0,
            cursor_row: 0,
            columns,
            rows,
            background: framebuffer.rgb(8, 12, 26),
            header: framebuffer.rgb(36, 53, 88),
            foreground: framebuffer.rgb(238, 242, 255),
            accent: framebuffer.rgb(24, 184, 164),
            muted: framebuffer.rgb(142, 154, 183),
        };
        console.paint_chrome();
        Ok(console)
    }

    pub fn put_byte(&mut self, byte: u8) {
        match byte {
            b'\r' => {}
            b'\n' => self.newline(),
            8 | 127 => self.backspace(),
            b'\t' => {
                for _ in 0..4 {
                    self.put_byte(b' ');
                }
            }
            0x20..=0x7e => {
                if self.cursor_column >= self.columns {
                    self.newline();
                }
                self.draw_console_glyph(self.cursor_column, self.cursor_row, byte, self.foreground);
                self.cursor_column += 1;
            }
            _ => {}
        }
    }

    pub fn clear_content(&mut self) {
        self.fill_rect(
            self.margin,
            self.content_top,
            self.width - self.margin,
            self.height - self.margin,
            self.background,
        );
        self.cursor_column = 0;
        self.cursor_row = 0;
    }

    fn paint_chrome(&mut self) {
        self.fill_rect(0, 0, self.width, self.height, self.background);
        self.fill_rect(0, 0, self.width, self.height / 7, self.header);
        self.fill_rect(
            0,
            self.height - self.margin,
            self.width,
            self.height,
            self.accent,
        );
        self.fill_rect(0, 0, self.margin, self.height, self.accent);
        self.fill_rect(
            self.width - self.margin,
            0,
            self.width,
            self.height,
            self.accent,
        );
        self.draw_text(
            self.margin * 2,
            self.margin * 2,
            self.scale + 1,
            self.foreground,
            b"REVERSIBLE WORLD MACHINE",
        );
        self.draw_text(
            self.margin * 2,
            self.margin * 2 + (self.scale + 1) * 9,
            self.scale,
            self.accent,
            b"X86_64 CAPABILITY CONSOLE",
        );
        self.draw_text(
            self.width.saturating_sub(self.margin * 21),
            self.margin * 2 + (self.scale + 1) * 9,
            self.scale,
            self.muted,
            b"X1 INTERACTIVE",
        );
    }

    fn newline(&mut self) {
        self.cursor_column = 0;
        if self.cursor_row + 1 < self.rows {
            self.cursor_row += 1;
        } else {
            self.scroll();
        }
    }

    fn backspace(&mut self) {
        if self.cursor_column == 0 {
            return;
        }
        self.cursor_column -= 1;
        self.draw_console_glyph(self.cursor_column, self.cursor_row, b' ', self.foreground);
    }

    fn scroll(&mut self) {
        let line_height = self.scale * 9;
        let bottom = self.content_top + self.rows * line_height;
        for y in self.content_top..bottom - line_height {
            for x in self.margin..self.width - self.margin {
                unsafe {
                    let color =
                        read_volatile(self.address.add((y + line_height) * self.stride + x));
                    write_volatile(self.address.add(y * self.stride + x), color);
                }
            }
        }
        self.fill_rect(
            self.margin,
            bottom - line_height,
            self.width - self.margin,
            bottom,
            self.background,
        );
    }

    fn draw_console_glyph(&mut self, column: usize, row: usize, byte: u8, color: u32) {
        let left = self.margin + column * self.scale * 6;
        let top = self.content_top + row * self.scale * 9;
        self.fill_rect(
            left,
            top,
            left + self.scale * 6,
            top + self.scale * 8,
            self.background,
        );
        self.draw_glyph(left, top, self.scale, color, byte);
    }

    fn draw_text(&mut self, left: usize, top: usize, scale: usize, color: u32, text: &[u8]) {
        for (index, byte) in text.iter().copied().enumerate() {
            self.draw_glyph(left + index * scale * 6, top, scale, color, byte);
        }
    }

    fn draw_glyph(&mut self, left: usize, top: usize, scale: usize, color: u32, byte: u8) {
        let byte = byte.to_ascii_uppercase();
        for (row, bits) in glyph(byte).into_iter().enumerate() {
            for column in 0..5 {
                if bits & (1 << (4 - column)) == 0 {
                    continue;
                }
                self.fill_rect(
                    left + column * scale,
                    top + row * scale,
                    left + (column + 1) * scale,
                    top + (row + 1) * scale,
                    color,
                );
            }
        }
    }

    fn fill_rect(&mut self, left: usize, top: usize, right: usize, bottom: usize, color: u32) {
        for y in top.min(self.height)..bottom.min(self.height) {
            for x in left.min(self.width)..right.min(self.width) {
                unsafe { write_volatile(self.address.add(y * self.stride + x), color) };
            }
        }
    }
}

impl fmt::Write for FramebufferConsole {
    fn write_str(&mut self, text: &str) -> fmt::Result {
        for byte in text.bytes() {
            self.put_byte(byte);
        }
        Ok(())
    }
}

fn glyph(byte: u8) -> [u8; 7] {
    match byte {
        b'A' => [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
        b'B' => [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
        b'C' => [0x0f, 0x10, 0x10, 0x10, 0x10, 0x10, 0x0f],
        b'D' => [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
        b'E' => [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
        b'F' => [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
        b'G' => [0x0f, 0x10, 0x10, 0x17, 0x11, 0x11, 0x0f],
        b'H' => [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
        b'I' => [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x1f],
        b'J' => [0x01, 0x01, 0x01, 0x01, 0x11, 0x11, 0x0e],
        b'K' => [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
        b'L' => [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
        b'M' => [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
        b'N' => [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
        b'O' => [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
        b'P' => [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
        b'Q' => [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
        b'R' => [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
        b'S' => [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
        b'T' => [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
        b'U' => [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
        b'V' => [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
        b'W' => [0x11, 0x11, 0x11, 0x15, 0x15, 0x15, 0x0a],
        b'X' => [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
        b'Y' => [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
        b'Z' => [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
        b'0' => [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
        b'1' => [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
        b'2' => [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f],
        b'3' => [0x1e, 0x01, 0x01, 0x0e, 0x01, 0x01, 0x1e],
        b'4' => [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
        b'5' => [0x1f, 0x10, 0x10, 0x1e, 0x01, 0x01, 0x1e],
        b'6' => [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
        b'7' => [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
        b'8' => [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
        b'9' => [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
        b'.' => [0, 0, 0, 0, 0, 0x0c, 0x0c],
        b',' => [0, 0, 0, 0, 0x0c, 0x04, 0x08],
        b':' => [0, 0x0c, 0x0c, 0, 0x0c, 0x0c, 0],
        b';' => [0, 0x0c, 0x0c, 0, 0x0c, 0x04, 0x08],
        b'!' => [0x04, 0x04, 0x04, 0x04, 0x04, 0, 0x04],
        b'?' => [0x0e, 0x11, 0x01, 0x02, 0x04, 0, 0x04],
        b'-' => [0, 0, 0, 0x1f, 0, 0, 0],
        b'_' => [0, 0, 0, 0, 0, 0, 0x1f],
        b'=' => [0, 0x1f, 0, 0x1f, 0, 0, 0],
        b'/' => [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
        b'\\' => [0x10, 0x08, 0x08, 0x04, 0x02, 0x02, 0x01],
        b'>' => [0x10, 0x08, 0x04, 0x02, 0x04, 0x08, 0x10],
        b'<' => [0x01, 0x02, 0x04, 0x08, 0x04, 0x02, 0x01],
        b'[' => [0x0e, 0x08, 0x08, 0x08, 0x08, 0x08, 0x0e],
        b']' => [0x0e, 0x02, 0x02, 0x02, 0x02, 0x02, 0x0e],
        b'(' => [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
        b')' => [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
        b' ' => [0; 7],
        _ => [0x1f, 0x01, 0x02, 0x04, 0, 0x04, 0],
    }
}
