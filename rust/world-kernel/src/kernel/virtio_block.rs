use core::{
    ptr::{copy_nonoverlapping, read_volatile, write_volatile},
    sync::atomic::{Ordering, fence},
};
use world_durable::{BlockDevice, Error, REQUIRED_SECTORS, SECTOR_SIZE};

use super::{PAGE_SIZE, allocate_frame};

const VIRTIO_MMIO_START: usize = 0x1000_1000;
const VIRTIO_MMIO_STRIDE: usize = 0x1000;
const VIRTIO_MMIO_COUNT: usize = 8;

const MAGIC_VALUE: usize = 0x000;
const VERSION: usize = 0x004;
const DEVICE_ID: usize = 0x008;
const DEVICE_FEATURES: usize = 0x010;
const DEVICE_FEATURES_SELECT: usize = 0x014;
const DRIVER_FEATURES: usize = 0x020;
const DRIVER_FEATURES_SELECT: usize = 0x024;
const QUEUE_SELECT: usize = 0x030;
const QUEUE_SIZE_MAX: usize = 0x034;
const QUEUE_SIZE: usize = 0x038;
const QUEUE_READY: usize = 0x044;
const QUEUE_NOTIFY: usize = 0x050;
const INTERRUPT_STATUS: usize = 0x060;
const INTERRUPT_ACK: usize = 0x064;
const STATUS: usize = 0x070;
const QUEUE_DESCRIPTOR_LOW: usize = 0x080;
const QUEUE_DRIVER_LOW: usize = 0x090;
const QUEUE_DEVICE_LOW: usize = 0x0a0;
const DEVICE_CONFIG: usize = 0x100;

const VIRTIO_MAGIC: u32 = 0x7472_6976;
const VIRTIO_VERSION_MODERN: u32 = 2;
const VIRTIO_DEVICE_BLOCK: u32 = 2;

const STATUS_ACKNOWLEDGE: u32 = 1;
const STATUS_DRIVER: u32 = 2;
const STATUS_DRIVER_OK: u32 = 4;
const STATUS_FEATURES_OK: u32 = 8;

const FEATURE_FLUSH: u32 = 1 << 9;
const FEATURE_VERSION_1_HIGH: u32 = 1;

const QUEUE_ENTRIES: usize = 8;
const DESCRIPTOR_NEXT: u16 = 1;
const DESCRIPTOR_DEVICE_WRITES: u16 = 2;
const REQUEST_READ: u32 = 0;
const REQUEST_WRITE: u32 = 1;
const REQUEST_FLUSH: u32 = 4;
const REQUEST_OK: u8 = 0;
const POLL_LIMIT: usize = 10_000_000;

#[repr(C)]
#[derive(Clone, Copy)]
struct Descriptor {
    address: u64,
    length: u32,
    flags: u16,
    next: u16,
}

#[repr(C)]
struct Available {
    flags: u16,
    index: u16,
    ring: [u16; QUEUE_ENTRIES],
}

#[repr(C)]
#[derive(Clone, Copy)]
struct UsedElement {
    identifier: u32,
    length: u32,
}

#[repr(C)]
struct Used {
    flags: u16,
    index: u16,
    ring: [UsedElement; QUEUE_ENTRIES],
}

#[repr(C)]
struct RequestHeader {
    request_type: u32,
    reserved: u32,
    sector: u64,
}

pub struct VirtioBlock {
    base: usize,
    descriptors: *mut Descriptor,
    available: *mut Available,
    used: *mut Used,
    request: *mut RequestHeader,
    status: *mut u8,
    data: *mut u8,
    last_used_index: u16,
}

impl VirtioBlock {
    pub fn probe() -> Result<Option<Self>, &'static str> {
        for index in 0..VIRTIO_MMIO_COUNT {
            let base = VIRTIO_MMIO_START + index * VIRTIO_MMIO_STRIDE;
            if register_read(base, MAGIC_VALUE) == VIRTIO_MAGIC
                && register_read(base, VERSION) == VIRTIO_VERSION_MODERN
                && register_read(base, DEVICE_ID) == VIRTIO_DEVICE_BLOCK
            {
                return Self::initialize(base).map(Some);
            }
        }
        Ok(None)
    }

    fn initialize(base: usize) -> Result<Self, &'static str> {
        register_write(base, STATUS, 0);
        register_write(base, STATUS, STATUS_ACKNOWLEDGE);
        register_write(base, STATUS, STATUS_ACKNOWLEDGE | STATUS_DRIVER);

        register_write(base, DEVICE_FEATURES_SELECT, 0);
        let low_features = register_read(base, DEVICE_FEATURES);
        register_write(base, DEVICE_FEATURES_SELECT, 1);
        let high_features = register_read(base, DEVICE_FEATURES);
        if low_features & FEATURE_FLUSH == 0 || high_features & FEATURE_VERSION_1_HIGH == 0 {
            register_write(base, STATUS, 0);
            return Err("device lacks flush or VERSION_1");
        }

        register_write(base, DRIVER_FEATURES_SELECT, 0);
        register_write(base, DRIVER_FEATURES, FEATURE_FLUSH);
        register_write(base, DRIVER_FEATURES_SELECT, 1);
        register_write(base, DRIVER_FEATURES, FEATURE_VERSION_1_HIGH);

        let features_status = STATUS_ACKNOWLEDGE | STATUS_DRIVER | STATUS_FEATURES_OK;
        register_write(base, STATUS, features_status);
        if register_read(base, STATUS) & STATUS_FEATURES_OK == 0 {
            register_write(base, STATUS, 0);
            return Err("device rejected negotiated features");
        }

        let capacity = u64::from(register_read(base, DEVICE_CONFIG))
            | (u64::from(register_read(base, DEVICE_CONFIG + 4)) << 32);
        if capacity < REQUIRED_SECTORS {
            register_write(base, STATUS, 0);
            return Err("device is smaller than the durable layout");
        }

        register_write(base, QUEUE_SELECT, 0);
        if register_read(base, QUEUE_READY) != 0
            || register_read(base, QUEUE_SIZE_MAX) < QUEUE_ENTRIES as u32
        {
            register_write(base, STATUS, 0);
            return Err("virtqueue zero is unavailable");
        }

        let descriptor_frame = allocate_frame();
        let available_frame = allocate_frame();
        let used_frame = allocate_frame();
        let request_frame = allocate_frame();
        let data_frame = allocate_frame();

        register_write(base, QUEUE_SIZE, QUEUE_ENTRIES as u32);
        write_address(base, QUEUE_DESCRIPTOR_LOW, descriptor_frame as u64);
        write_address(base, QUEUE_DRIVER_LOW, available_frame as u64);
        write_address(base, QUEUE_DEVICE_LOW, used_frame as u64);
        register_write(base, QUEUE_READY, 1);

        let driver_status = features_status | STATUS_DRIVER_OK;
        register_write(base, STATUS, driver_status);
        if register_read(base, STATUS) != driver_status {
            register_write(base, STATUS, 0);
            return Err("device did not enter DRIVER_OK");
        }

        Ok(Self {
            base,
            descriptors: descriptor_frame as *mut Descriptor,
            available: available_frame as *mut Available,
            used: used_frame as *mut Used,
            request: request_frame as *mut RequestHeader,
            status: (request_frame + core::mem::size_of::<RequestHeader>()) as *mut u8,
            data: data_frame as *mut u8,
            last_used_index: 0,
        })
    }

    fn request(&mut self, request_type: u32, sector: u64, data: bool) -> Result<(), Error> {
        unsafe {
            write_volatile(
                self.request,
                RequestHeader {
                    request_type,
                    reserved: 0,
                    sector,
                },
            );
            write_volatile(self.status, u8::MAX);

            write_volatile(
                self.descriptors.add(0),
                Descriptor {
                    address: self.request as u64,
                    length: core::mem::size_of::<RequestHeader>() as u32,
                    flags: DESCRIPTOR_NEXT,
                    next: 1,
                },
            );

            let status_descriptor = if data {
                write_volatile(
                    self.descriptors.add(1),
                    Descriptor {
                        address: self.data as u64,
                        length: SECTOR_SIZE as u32,
                        flags: DESCRIPTOR_NEXT
                            | if request_type == REQUEST_READ {
                                DESCRIPTOR_DEVICE_WRITES
                            } else {
                                0
                            },
                        next: 2,
                    },
                );
                2
            } else {
                1
            };
            write_volatile(
                self.descriptors.add(status_descriptor),
                Descriptor {
                    address: self.status as u64,
                    length: 1,
                    flags: DESCRIPTOR_DEVICE_WRITES,
                    next: 0,
                },
            );

            let available_index = read_volatile(core::ptr::addr_of!((*self.available).index));
            write_volatile(
                core::ptr::addr_of_mut!(
                    (*self.available).ring[usize::from(available_index) % QUEUE_ENTRIES]
                ),
                0,
            );
            fence(Ordering::Release);
            write_volatile(
                core::ptr::addr_of_mut!((*self.available).index),
                available_index.wrapping_add(1),
            );
        }
        fence(Ordering::SeqCst);
        register_write(self.base, QUEUE_NOTIFY, 0);

        for _ in 0..POLL_LIMIT {
            let used_index = unsafe { read_volatile(core::ptr::addr_of!((*self.used).index)) };
            if used_index != self.last_used_index {
                fence(Ordering::Acquire);
                let completed = unsafe {
                    read_volatile(core::ptr::addr_of!(
                        (*self.used).ring[usize::from(self.last_used_index) % QUEUE_ENTRIES]
                    ))
                };
                self.last_used_index = self.last_used_index.wrapping_add(1);
                let interrupts = register_read(self.base, INTERRUPT_STATUS);
                if interrupts != 0 {
                    register_write(self.base, INTERRUPT_ACK, interrupts);
                }
                let status = unsafe { read_volatile(self.status) };
                return if completed.identifier == 0 && status == REQUEST_OK {
                    Ok(())
                } else {
                    Err(Error::Io)
                };
            }
            core::hint::spin_loop();
        }
        Err(Error::Io)
    }
}

impl BlockDevice for VirtioBlock {
    fn read_sector(&mut self, sector: u64, bytes: &mut [u8; SECTOR_SIZE]) -> Result<(), Error> {
        self.request(REQUEST_READ, sector, true)?;
        unsafe {
            copy_nonoverlapping(self.data, bytes.as_mut_ptr(), SECTOR_SIZE);
        }
        Ok(())
    }

    fn write_sector(&mut self, sector: u64, bytes: &[u8; SECTOR_SIZE]) -> Result<(), Error> {
        unsafe {
            copy_nonoverlapping(bytes.as_ptr(), self.data, SECTOR_SIZE);
        }
        self.request(REQUEST_WRITE, sector, true)
    }

    fn flush(&mut self) -> Result<(), Error> {
        self.request(REQUEST_FLUSH, 0, false)
    }
}

fn register_read(base: usize, offset: usize) -> u32 {
    unsafe { read_volatile((base + offset) as *const u32) }
}

fn register_write(base: usize, offset: usize, value: u32) {
    unsafe {
        write_volatile((base + offset) as *mut u32, value);
    }
}

fn write_address(base: usize, low_offset: usize, address: u64) {
    register_write(base, low_offset, address as u32);
    register_write(base, low_offset + 4, (address >> 32) as u32);
}

const _: () = assert!(core::mem::size_of::<Available>() <= PAGE_SIZE);
const _: () = assert!(core::mem::size_of::<Used>() <= PAGE_SIZE);
