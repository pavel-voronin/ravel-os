use core::{
    arch::asm,
    cell::UnsafeCell,
    ptr::{read_volatile, write_bytes, write_volatile},
    sync::atomic::{Ordering, fence},
};

use world_fs::durable::{SECTOR_BYTES, SectorDevice};

const VIRTIO_VENDOR: u16 = 0x1af4;
const VIRTIO_BLOCK_LEGACY_DEVICE: u16 = 0x1001;
const PCI_CONFIG_ADDRESS: u16 = 0xcf8;
const PCI_CONFIG_DATA: u16 = 0xcfc;
const PCI_COMMAND_IO: u32 = 1 << 0;
const PCI_COMMAND_BUS_MASTER: u32 = 1 << 2;

const DEVICE_FEATURES: u16 = 0;
const GUEST_FEATURES: u16 = 4;
const QUEUE_ADDRESS: u16 = 8;
const QUEUE_SIZE: u16 = 12;
const QUEUE_SELECT: u16 = 14;
const QUEUE_NOTIFY: u16 = 16;
const DEVICE_STATUS: u16 = 18;
const ISR_STATUS: u16 = 19;
const DEVICE_CAPACITY: u16 = 20;

const STATUS_ACKNOWLEDGE: u8 = 1;
const STATUS_DRIVER: u8 = 2;
const STATUS_DRIVER_OK: u8 = 4;
const STATUS_FEATURES_OK: u8 = 8;
const FEATURE_FLUSH: u32 = 1 << 9;

const REQUEST_READ: u32 = 0;
const REQUEST_WRITE: u32 = 1;
const REQUEST_FLUSH: u32 = 4;
const DESCRIPTOR_NEXT: u16 = 1;
const DESCRIPTOR_DEVICE_WRITES: u16 = 2;
const MAX_QUEUE_SIZE: usize = 256;
const QUEUE_MEMORY_BYTES: usize = 16 * 1024;
const REQUEST_SPIN_LIMIT: usize = 100_000_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    DeviceNotFound,
    ModernOnlyDevice,
    InvalidQueue,
    DmaAddress,
    MissingFlush,
    FeatureNegotiation,
    Capacity,
    RequestTimeout,
    RequestFailed,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct Descriptor {
    address: u64,
    length: u32,
    flags: u16,
    next: u16,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct RequestHeader {
    request_type: u32,
    reserved: u32,
    sector: u64,
}

#[repr(C, align(4096))]
struct QueueMemory([u8; QUEUE_MEMORY_BYTES]);

#[repr(C, align(16))]
struct RequestMemory {
    header: RequestHeader,
    data: [u8; SECTOR_BYTES],
    status: u8,
}

struct DmaCell<T>(UnsafeCell<T>);
unsafe impl<T> Sync for DmaCell<T> {}

static QUEUE_MEMORY: DmaCell<QueueMemory> =
    DmaCell(UnsafeCell::new(QueueMemory([0; QUEUE_MEMORY_BYTES])));
static REQUEST_MEMORY: DmaCell<RequestMemory> = DmaCell(UnsafeCell::new(RequestMemory {
    header: RequestHeader {
        request_type: 0,
        reserved: 0,
        sector: 0,
    },
    data: [0; SECTOR_BYTES],
    status: 0xff,
}));

pub struct VirtioBlock {
    io_base: u16,
    queue_size: usize,
    avail_offset: usize,
    used_offset: usize,
    next_avail: u16,
    observed_used: u16,
    capacity_sectors: u64,
    executable_physical: u64,
    executable_virtual: u64,
}

impl VirtioBlock {
    pub fn initialize(executable_physical: u64, executable_virtual: u64) -> Result<Self, Error> {
        let (configuration, bar) = find_legacy_device()?;
        if bar & 1 == 0 {
            return Err(Error::ModernOnlyDevice);
        }
        let io_base = (bar & !3).try_into().map_err(|_| Error::ModernOnlyDevice)?;
        let command = pci_read(configuration, 0x04);
        pci_write(
            configuration,
            0x04,
            command | PCI_COMMAND_IO | PCI_COMMAND_BUS_MASTER,
        );

        unsafe {
            outb(io_base + DEVICE_STATUS, 0);
            outb(io_base + DEVICE_STATUS, STATUS_ACKNOWLEDGE);
            outb(io_base + DEVICE_STATUS, STATUS_ACKNOWLEDGE | STATUS_DRIVER);
        }
        let features = unsafe { inl(io_base + DEVICE_FEATURES) };
        if features & FEATURE_FLUSH == 0 {
            return Err(Error::MissingFlush);
        }
        unsafe {
            outl(io_base + GUEST_FEATURES, FEATURE_FLUSH);
            outb(
                io_base + DEVICE_STATUS,
                STATUS_ACKNOWLEDGE | STATUS_DRIVER | STATUS_FEATURES_OK,
            );
            if inb(io_base + DEVICE_STATUS) & STATUS_FEATURES_OK == 0 {
                return Err(Error::FeatureNegotiation);
            }
            outw(io_base + QUEUE_SELECT, 0);
        }
        let queue_size = usize::from(unsafe { inw(io_base + QUEUE_SIZE) });
        if !(3..=MAX_QUEUE_SIZE).contains(&queue_size) {
            return Err(Error::InvalidQueue);
        }
        let descriptor_bytes = queue_size * core::mem::size_of::<Descriptor>();
        let avail_offset = descriptor_bytes;
        let avail_bytes = 4 + queue_size * 2;
        let used_offset = align_up(avail_offset + avail_bytes, 4096);
        let used_bytes = 4 + queue_size * 8;
        if used_offset + used_bytes > QUEUE_MEMORY_BYTES {
            return Err(Error::InvalidQueue);
        }

        unsafe {
            write_bytes(
                (*QUEUE_MEMORY.0.get()).0.as_mut_ptr(),
                0,
                QUEUE_MEMORY_BYTES,
            );
        }
        let queue_virtual = unsafe { (*QUEUE_MEMORY.0.get()).0.as_ptr() as u64 };
        let queue_physical =
            virtual_to_physical(queue_virtual, executable_physical, executable_virtual)?;
        if !queue_physical.is_multiple_of(4096) || queue_physical >> 32 != 0 {
            return Err(Error::DmaAddress);
        }
        unsafe {
            outl(io_base + QUEUE_ADDRESS, (queue_physical >> 12) as u32);
            outb(
                io_base + DEVICE_STATUS,
                STATUS_ACKNOWLEDGE | STATUS_DRIVER | STATUS_FEATURES_OK | STATUS_DRIVER_OK,
            );
        }
        let capacity_sectors = unsafe { inq_via_two_ports(io_base + DEVICE_CAPACITY) };
        if capacity_sectors == 0 {
            return Err(Error::Capacity);
        }

        Ok(Self {
            io_base,
            queue_size,
            avail_offset,
            used_offset,
            next_avail: 0,
            observed_used: 0,
            capacity_sectors,
            executable_physical,
            executable_virtual,
        })
    }

    pub const fn capacity_sectors(&self) -> u64 {
        self.capacity_sectors
    }

    fn request(
        &mut self,
        request_type: u32,
        sector: u64,
        data: Option<&mut [u8; SECTOR_BYTES]>,
    ) -> Result<(), Error> {
        if request_type != REQUEST_FLUSH && sector >= self.capacity_sectors {
            return Err(Error::Capacity);
        }
        let request = unsafe { &mut *REQUEST_MEMORY.0.get() };
        request.header = RequestHeader {
            request_type,
            reserved: 0,
            sector,
        };
        if request_type == REQUEST_WRITE {
            request
                .data
                .copy_from_slice(data.as_deref().ok_or(Error::RequestFailed)?);
        }
        request.status = 0xff;

        let header_physical = virtual_to_physical(
            core::ptr::addr_of!(request.header) as u64,
            self.executable_physical,
            self.executable_virtual,
        )?;
        let data_physical = virtual_to_physical(
            request.data.as_ptr() as u64,
            self.executable_physical,
            self.executable_virtual,
        )?;
        let status_physical = virtual_to_physical(
            core::ptr::addr_of!(request.status) as u64,
            self.executable_physical,
            self.executable_virtual,
        )?;
        let descriptors = unsafe { (*QUEUE_MEMORY.0.get()).0.as_mut_ptr().cast::<Descriptor>() };
        let has_data = request_type != REQUEST_FLUSH;
        let status_index = if has_data { 2 } else { 1 };
        unsafe {
            write_volatile(
                descriptors,
                Descriptor {
                    address: header_physical,
                    length: core::mem::size_of::<RequestHeader>() as u32,
                    flags: DESCRIPTOR_NEXT,
                    next: if has_data { 1 } else { status_index },
                },
            );
            if has_data {
                write_volatile(
                    descriptors.add(1),
                    Descriptor {
                        address: data_physical,
                        length: SECTOR_BYTES as u32,
                        flags: if request_type == REQUEST_READ {
                            DESCRIPTOR_NEXT | DESCRIPTOR_DEVICE_WRITES
                        } else {
                            DESCRIPTOR_NEXT
                        },
                        next: status_index,
                    },
                );
            }
            write_volatile(
                descriptors.add(status_index as usize),
                Descriptor {
                    address: status_physical,
                    length: 1,
                    flags: DESCRIPTOR_DEVICE_WRITES,
                    next: 0,
                },
            );
        }

        let queue = unsafe { (*QUEUE_MEMORY.0.get()).0.as_mut_ptr() };
        let ring_slot = usize::from(self.next_avail) % self.queue_size;
        unsafe {
            write_volatile(
                queue
                    .add(self.avail_offset + 4 + ring_slot * 2)
                    .cast::<u16>(),
                0,
            );
        }
        self.next_avail = self.next_avail.wrapping_add(1);
        fence(Ordering::SeqCst);
        unsafe {
            write_volatile(
                queue.add(self.avail_offset + 2).cast::<u16>(),
                self.next_avail,
            );
            outw(self.io_base + QUEUE_NOTIFY, 0);
        }

        let expected_used = self.observed_used.wrapping_add(1);
        let used_index = unsafe { queue.add(self.used_offset + 2).cast::<u16>() };
        let mut completed = false;
        for _ in 0..REQUEST_SPIN_LIMIT {
            fence(Ordering::SeqCst);
            if unsafe { read_volatile(used_index) } == expected_used {
                completed = true;
                break;
            }
            core::hint::spin_loop();
        }
        if !completed {
            return Err(Error::RequestTimeout);
        }
        self.observed_used = expected_used;
        let _ = unsafe { inb(self.io_base + ISR_STATUS) };
        if unsafe { read_volatile(core::ptr::addr_of!(request.status)) } != 0 {
            return Err(Error::RequestFailed);
        }
        if request_type == REQUEST_READ {
            data.ok_or(Error::RequestFailed)?
                .copy_from_slice(&request.data);
        }
        Ok(())
    }
}

pub struct Region<'a> {
    device: &'a mut VirtioBlock,
    first_sector: u64,
}

impl<'a> Region<'a> {
    pub fn new(
        device: &'a mut VirtioBlock,
        first_sector: u64,
        sectors: u64,
    ) -> Result<Self, Error> {
        if first_sector
            .checked_add(sectors)
            .is_none_or(|end| end > device.capacity_sectors())
        {
            return Err(Error::Capacity);
        }
        Ok(Self {
            device,
            first_sector,
        })
    }
}

impl SectorDevice for Region<'_> {
    type Error = Error;

    fn read_sector(
        &mut self,
        sector: u64,
        output: &mut [u8; SECTOR_BYTES],
    ) -> Result<(), Self::Error> {
        self.device.request(
            REQUEST_READ,
            self.first_sector
                .checked_add(sector)
                .ok_or(Error::Capacity)?,
            Some(output),
        )
    }

    fn write_sector(&mut self, sector: u64, input: &[u8; SECTOR_BYTES]) -> Result<(), Self::Error> {
        let mut copy = *input;
        self.device.request(
            REQUEST_WRITE,
            self.first_sector
                .checked_add(sector)
                .ok_or(Error::Capacity)?,
            Some(&mut copy),
        )
    }

    fn flush(&mut self) -> Result<(), Self::Error> {
        self.device.request(REQUEST_FLUSH, 0, None)
    }
}

fn find_legacy_device() -> Result<(u32, u32), Error> {
    for device in 0_u32..32 {
        for function in 0_u32..8 {
            let configuration = 0x8000_0000 | device << 11 | function << 8;
            let identity = pci_read(configuration, 0);
            if identity == u32::MAX {
                continue;
            }
            if identity as u16 == VIRTIO_VENDOR
                && (identity >> 16) as u16 == VIRTIO_BLOCK_LEGACY_DEVICE
            {
                return Ok((configuration, pci_read(configuration, 0x10)));
            }
        }
    }
    Err(Error::DeviceNotFound)
}

fn pci_read(configuration: u32, offset: u8) -> u32 {
    unsafe {
        outl(PCI_CONFIG_ADDRESS, configuration | u32::from(offset & 0xfc));
        inl(PCI_CONFIG_DATA)
    }
}

fn pci_write(configuration: u32, offset: u8, value: u32) {
    unsafe {
        outl(PCI_CONFIG_ADDRESS, configuration | u32::from(offset & 0xfc));
        outl(PCI_CONFIG_DATA, value);
    }
}

fn virtual_to_physical(
    virtual_address: u64,
    executable_physical: u64,
    executable_virtual: u64,
) -> Result<u64, Error> {
    virtual_address
        .checked_sub(executable_virtual)
        .and_then(|offset| executable_physical.checked_add(offset))
        .ok_or(Error::DmaAddress)
}

const fn align_up(value: usize, alignment: usize) -> usize {
    (value + alignment - 1) & !(alignment - 1)
}

unsafe fn outb(port: u16, value: u8) {
    unsafe { asm!("out dx, al", in("dx") port, in("al") value, options(nomem, nostack)) };
}

unsafe fn outw(port: u16, value: u16) {
    unsafe { asm!("out dx, ax", in("dx") port, in("ax") value, options(nomem, nostack)) };
}

unsafe fn outl(port: u16, value: u32) {
    unsafe { asm!("out dx, eax", in("dx") port, in("eax") value, options(nomem, nostack)) };
}

unsafe fn inb(port: u16) -> u8 {
    let value;
    unsafe { asm!("in al, dx", in("dx") port, out("al") value, options(nomem, nostack)) };
    value
}

unsafe fn inw(port: u16) -> u16 {
    let value;
    unsafe { asm!("in ax, dx", in("dx") port, out("ax") value, options(nomem, nostack)) };
    value
}

unsafe fn inl(port: u16) -> u32 {
    let value;
    unsafe { asm!("in eax, dx", in("dx") port, out("eax") value, options(nomem, nostack)) };
    value
}

unsafe fn inq_via_two_ports(port: u16) -> u64 {
    let low = unsafe { inl(port) };
    let high = unsafe { inl(port + 4) };
    u64::from(low) | u64::from(high) << 32
}
