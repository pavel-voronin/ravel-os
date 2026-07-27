//! Minimal Limine protocol ABI needed by the first x86 boot milestone.
//!
//! Keeping this module deliberately small avoids coupling the freestanding
//! kernel to a nightly-only convenience crate. The layouts and identifiers are
//! part of the Limine boot protocol; no bootloader implementation lives here.

use core::{
    cell::UnsafeCell,
    ffi::{CStr, c_char},
    ptr,
};

const COMMON_MAGIC: [u64; 2] = [0xc7b1_dd30_df4c_8b88, 0x0a82_e883_a194_f07b];

#[repr(C)]
pub struct BaseRevision {
    magic: UnsafeCell<[u64; 3]>,
}

unsafe impl Sync for BaseRevision {}

impl BaseRevision {
    pub const fn new() -> Self {
        Self {
            magic: UnsafeCell::new([0xf956_2b2d_5c95_a6c8, 0x6a7b_3849_4453_6bdc, 6]),
        }
    }

    pub fn is_supported(&self) -> bool {
        unsafe { (self.magic.get().cast::<u64>().add(2)).read_volatile() == 0 }
    }
}

#[repr(C)]
pub struct RequestsStartMarker([u64; 4]);

impl RequestsStartMarker {
    pub const fn new() -> Self {
        Self([
            0xf6b8_f4b3_9de7_d1ae,
            0xfab9_1a69_40fc_b9cf,
            0x785c_6ed0_15d3_e316,
            0x181e_920a_7852_b9d9,
        ])
    }
}

#[repr(C)]
pub struct RequestsEndMarker([u64; 2]);

impl RequestsEndMarker {
    pub const fn new() -> Self {
        Self([0xadc0_e053_1bb1_0d03, 0x9572_709f_3176_4c62])
    }
}

#[repr(C)]
pub struct FramebufferRequest {
    magic: [u64; 2],
    id: [u64; 2],
    revision: u64,
    response: UnsafeCell<*mut FramebufferResponse>,
}

unsafe impl Sync for FramebufferRequest {}

impl FramebufferRequest {
    pub const fn new() -> Self {
        Self {
            magic: COMMON_MAGIC,
            id: [0x9d58_27dc_d881_dd75, 0xa314_8604_f6fa_b11b],
            revision: 0,
            response: UnsafeCell::new(ptr::null_mut()),
        }
    }

    pub fn get_response(&self) -> Option<&'static FramebufferResponse> {
        unsafe { self.response.get().read_volatile().as_ref() }
    }
}

#[repr(C)]
pub struct ExecutableCmdlineRequest {
    magic: [u64; 2],
    id: [u64; 2],
    revision: u64,
    response: UnsafeCell<*mut ExecutableCmdlineResponse>,
}

unsafe impl Sync for ExecutableCmdlineRequest {}

impl ExecutableCmdlineRequest {
    pub const fn new() -> Self {
        Self {
            magic: COMMON_MAGIC,
            id: [0x4b16_1536_e598_651e, 0xb390_ad4a_2f1f_303a],
            revision: 0,
            response: UnsafeCell::new(ptr::null_mut()),
        }
    }

    pub fn get_response(&self) -> Option<&'static ExecutableCmdlineResponse> {
        unsafe { self.response.get().read_volatile().as_ref() }
    }
}

#[repr(C)]
pub struct ExecutableCmdlineResponse {
    _revision: u64,
    cmdline: *const c_char,
}

impl ExecutableCmdlineResponse {
    pub fn cmdline(&self) -> Option<&'static str> {
        if self.cmdline.is_null() {
            return None;
        }
        unsafe { CStr::from_ptr(self.cmdline).to_str().ok() }
    }
}

#[repr(C)]
pub struct StackSizeRequest {
    magic: [u64; 2],
    id: [u64; 2],
    revision: u64,
    response: UnsafeCell<*mut StackSizeResponse>,
    stack_size: u64,
}

unsafe impl Sync for StackSizeRequest {}

impl StackSizeRequest {
    pub const fn new(stack_size: u64) -> Self {
        Self {
            magic: COMMON_MAGIC,
            id: [0x224e_f046_0a8e_8926, 0xe1cb_0fc2_5f46_ea3d],
            revision: 0,
            response: UnsafeCell::new(ptr::null_mut()),
            stack_size,
        }
    }
}

#[repr(C)]
pub struct StackSizeResponse {
    _revision: u64,
}

#[repr(C)]
pub struct HhdmRequest {
    magic: [u64; 2],
    id: [u64; 2],
    revision: u64,
    response: UnsafeCell<*mut HhdmResponse>,
}

unsafe impl Sync for HhdmRequest {}

impl HhdmRequest {
    pub const fn new() -> Self {
        Self {
            magic: COMMON_MAGIC,
            id: [0x48dc_f1cb_8ad2_b852, 0x6398_4e95_9a98_244b],
            revision: 0,
            response: UnsafeCell::new(ptr::null_mut()),
        }
    }

    pub fn get_response(&self) -> Option<&'static HhdmResponse> {
        unsafe { self.response.get().read_volatile().as_ref() }
    }
}

#[repr(C)]
pub struct HhdmResponse {
    _revision: u64,
    pub offset: u64,
}

#[repr(C)]
pub struct ExecutableAddressRequest {
    magic: [u64; 2],
    id: [u64; 2],
    revision: u64,
    response: UnsafeCell<*mut ExecutableAddressResponse>,
}

unsafe impl Sync for ExecutableAddressRequest {}

impl ExecutableAddressRequest {
    pub const fn new() -> Self {
        Self {
            magic: COMMON_MAGIC,
            id: [0x71ba_7686_3cc5_5f63, 0xb264_4a48_c516_a487],
            revision: 0,
            response: UnsafeCell::new(ptr::null_mut()),
        }
    }

    pub fn get_response(&self) -> Option<&'static ExecutableAddressResponse> {
        unsafe { self.response.get().read_volatile().as_ref() }
    }
}

#[repr(C)]
pub struct ExecutableAddressResponse {
    _revision: u64,
    pub physical_base: u64,
    pub virtual_base: u64,
}

#[repr(C)]
pub struct FramebufferResponse {
    _revision: u64,
    framebuffer_count: u64,
    framebuffers: *const *const Framebuffer,
}

impl FramebufferResponse {
    pub fn first(&self) -> Option<&'static Framebuffer> {
        if self.framebuffer_count == 0 || self.framebuffers.is_null() {
            return None;
        }
        unsafe { self.framebuffers.read().as_ref() }
    }
}

#[repr(C)]
pub struct Framebuffer {
    address: *mut (),
    pub width: u64,
    pub height: u64,
    pub pitch: u64,
    pub bpp: u16,
    pub memory_model: u8,
    pub red_mask_size: u8,
    pub red_mask_shift: u8,
    pub green_mask_size: u8,
    pub green_mask_shift: u8,
    pub blue_mask_size: u8,
    pub blue_mask_shift: u8,
    _reserved: [u8; 7],
    _edid_size: u64,
    _edid: *const (),
}

impl Framebuffer {
    pub fn address(&self) -> *mut () {
        self.address
    }

    pub fn rgb(&self, red: u8, green: u8, blue: u8) -> u32 {
        encode_channel(red, self.red_mask_size, self.red_mask_shift)
            | encode_channel(green, self.green_mask_size, self.green_mask_shift)
            | encode_channel(blue, self.blue_mask_size, self.blue_mask_shift)
    }

    pub fn is_rgb(&self) -> bool {
        self.memory_model == 1
            && valid_channel(self.red_mask_size, self.red_mask_shift)
            && valid_channel(self.green_mask_size, self.green_mask_shift)
            && valid_channel(self.blue_mask_size, self.blue_mask_shift)
    }
}

fn encode_channel(value: u8, bits: u8, shift: u8) -> u32 {
    if !valid_channel(bits, shift) {
        return 0;
    }
    let maximum = (1_u32 << bits) - 1;
    ((u32::from(value) * maximum + 127) / 255) << shift
}

fn valid_channel(bits: u8, shift: u8) -> bool {
    bits != 0 && bits <= 8 && u16::from(bits) + u16::from(shift) <= 32
}
