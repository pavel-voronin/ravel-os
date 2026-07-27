use core::{
    arch::asm,
    cell::UnsafeCell,
    ptr::{read_volatile, write_bytes, write_volatile},
    sync::atomic::{Ordering, fence},
};

use world_net::{DispatchStarted, Frame, MAX_FRAME_BYTES};

const VIRTIO_VENDOR: u16 = 0x1af4;
const VIRTIO_NET_LEGACY_DEVICE: u16 = 0x1000;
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
const DEVICE_CONFIGURATION: u16 = 20;

const STATUS_ACKNOWLEDGE: u8 = 1;
const STATUS_DRIVER: u8 = 2;
const STATUS_DRIVER_OK: u8 = 4;
const STATUS_FEATURES_OK: u8 = 8;
const FEATURE_MAC: u32 = 1 << 5;

const RX_QUEUE: u16 = 0;
const TX_QUEUE: u16 = 1;
const DESCRIPTOR_DEVICE_WRITES: u16 = 2;
const MAX_QUEUE_SIZE: usize = 256;
const QUEUE_MEMORY_BYTES: usize = 16 * 1024;
const VIRTIO_NET_HEADER_BYTES: usize = 10;
const PACKET_BUFFER_BYTES: usize = VIRTIO_NET_HEADER_BYTES + MAX_FRAME_BYTES;
const TRANSMIT_SPIN_LIMIT: usize = 100_000_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    DeviceNotFound,
    ModernOnlyDevice,
    MissingMac,
    InvalidQueue,
    DmaAddress,
    FeatureNegotiation,
    MalformedPacket,
    TransmitTimeout,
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
struct UsedElement {
    id: u32,
    length: u32,
}

#[repr(C, align(4096))]
struct QueueMemory([u8; QUEUE_MEMORY_BYTES]);

#[repr(C, align(16))]
struct PacketMemory([u8; PACKET_BUFFER_BYTES]);

struct DmaCell<T>(UnsafeCell<T>);
unsafe impl<T> Sync for DmaCell<T> {}

static RX_QUEUE_MEMORY: DmaCell<QueueMemory> =
    DmaCell(UnsafeCell::new(QueueMemory([0; QUEUE_MEMORY_BYTES])));
static TX_QUEUE_MEMORY: DmaCell<QueueMemory> =
    DmaCell(UnsafeCell::new(QueueMemory([0; QUEUE_MEMORY_BYTES])));
static RX_PACKET: DmaCell<PacketMemory> =
    DmaCell(UnsafeCell::new(PacketMemory([0; PACKET_BUFFER_BYTES])));
static TX_PACKET: DmaCell<PacketMemory> =
    DmaCell(UnsafeCell::new(PacketMemory([0; PACKET_BUFFER_BYTES])));

struct Queue {
    memory: *mut u8,
    size: usize,
    avail_offset: usize,
    used_offset: usize,
    next_avail: u16,
    observed_used: u16,
}

impl Queue {
    fn initialize(
        io_base: u16,
        index: u16,
        memory: *mut u8,
        executable_physical: u64,
        executable_virtual: u64,
    ) -> Result<Self, Error> {
        unsafe { outw(io_base + QUEUE_SELECT, index) };
        let size = usize::from(unsafe { inw(io_base + QUEUE_SIZE) });
        if !(1..=MAX_QUEUE_SIZE).contains(&size) {
            return Err(Error::InvalidQueue);
        }
        let descriptor_bytes = size * core::mem::size_of::<Descriptor>();
        let avail_offset = descriptor_bytes;
        let avail_bytes = 4 + size * 2;
        let used_offset = align_up(avail_offset + avail_bytes, 4096);
        let used_bytes = 4 + size * core::mem::size_of::<UsedElement>();
        if used_offset + used_bytes > QUEUE_MEMORY_BYTES {
            return Err(Error::InvalidQueue);
        }
        unsafe { write_bytes(memory, 0, QUEUE_MEMORY_BYTES) };
        let physical = virtual_to_physical(memory as u64, executable_physical, executable_virtual)?;
        if !physical.is_multiple_of(4096) || physical >> 32 != 0 {
            return Err(Error::DmaAddress);
        }
        unsafe { outl(io_base + QUEUE_ADDRESS, (physical >> 12) as u32) };
        Ok(Self {
            memory,
            size,
            avail_offset,
            used_offset,
            next_avail: 0,
            observed_used: 0,
        })
    }

    fn descriptor(&mut self) -> *mut Descriptor {
        self.memory.cast()
    }

    fn offer(&mut self, descriptor: u16) {
        let ring_slot = usize::from(self.next_avail) % self.size;
        unsafe {
            write_volatile(
                self.memory
                    .add(self.avail_offset + 4 + ring_slot * 2)
                    .cast::<u16>(),
                descriptor,
            );
        }
        self.next_avail = self.next_avail.wrapping_add(1);
        fence(Ordering::SeqCst);
        unsafe {
            write_volatile(
                self.memory.add(self.avail_offset + 2).cast::<u16>(),
                self.next_avail,
            );
        }
    }

    fn used_index(&self) -> u16 {
        fence(Ordering::SeqCst);
        unsafe { read_volatile(self.memory.add(self.used_offset + 2).cast::<u16>()) }
    }

    fn take_used(&mut self) -> Option<UsedElement> {
        if self.used_index() == self.observed_used {
            return None;
        }
        let slot = usize::from(self.observed_used) % self.size;
        let element = unsafe {
            read_volatile(
                self.memory
                    .add(self.used_offset + 4 + slot * core::mem::size_of::<UsedElement>())
                    .cast::<UsedElement>(),
            )
        };
        self.observed_used = self.observed_used.wrapping_add(1);
        Some(element)
    }
}

pub struct VirtioNet {
    io_base: u16,
    rx: Queue,
    tx: Queue,
    mac: [u8; 6],
    executable_physical: u64,
    executable_virtual: u64,
}

impl VirtioNet {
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
        if features & FEATURE_MAC == 0 {
            return Err(Error::MissingMac);
        }
        unsafe {
            outl(io_base + GUEST_FEATURES, FEATURE_MAC);
            outb(
                io_base + DEVICE_STATUS,
                STATUS_ACKNOWLEDGE | STATUS_DRIVER | STATUS_FEATURES_OK,
            );
            if inb(io_base + DEVICE_STATUS) & STATUS_FEATURES_OK == 0 {
                return Err(Error::FeatureNegotiation);
            }
        }

        let rx_memory = unsafe { (*RX_QUEUE_MEMORY.0.get()).0.as_mut_ptr() };
        let tx_memory = unsafe { (*TX_QUEUE_MEMORY.0.get()).0.as_mut_ptr() };
        let mut rx = Queue::initialize(
            io_base,
            RX_QUEUE,
            rx_memory,
            executable_physical,
            executable_virtual,
        )?;
        let tx = Queue::initialize(
            io_base,
            TX_QUEUE,
            tx_memory,
            executable_physical,
            executable_virtual,
        )?;

        let receive_virtual = unsafe { (*RX_PACKET.0.get()).0.as_mut_ptr() };
        let receive_physical = virtual_to_physical(
            receive_virtual as u64,
            executable_physical,
            executable_virtual,
        )?;
        unsafe {
            write_bytes(receive_virtual, 0, PACKET_BUFFER_BYTES);
            write_volatile(
                rx.descriptor(),
                Descriptor {
                    address: receive_physical,
                    length: PACKET_BUFFER_BYTES as u32,
                    flags: DESCRIPTOR_DEVICE_WRITES,
                    next: 0,
                },
            );
        }
        rx.offer(0);
        unsafe {
            outb(
                io_base + DEVICE_STATUS,
                STATUS_ACKNOWLEDGE | STATUS_DRIVER | STATUS_FEATURES_OK | STATUS_DRIVER_OK,
            );
            outw(io_base + QUEUE_NOTIFY, RX_QUEUE);
        }

        let mut mac = [0_u8; 6];
        for (index, byte) in mac.iter_mut().enumerate() {
            *byte = unsafe { inb(io_base + DEVICE_CONFIGURATION + index as u16) };
        }
        if mac == [0; 6] || mac == [0xff; 6] {
            return Err(Error::MissingMac);
        }
        Ok(Self {
            io_base,
            rx,
            tx,
            mac,
            executable_physical,
            executable_virtual,
        })
    }

    pub const fn mac(&self) -> [u8; 6] {
        self.mac
    }

    pub fn receive(&mut self) -> Result<Option<Frame>, Error> {
        let Some(element) = self.rx.take_used() else {
            return Ok(None);
        };
        if element.id != 0 {
            return Err(Error::MalformedPacket);
        }
        let length = usize::try_from(element.length).map_err(|_| Error::MalformedPacket)?;
        if !(VIRTIO_NET_HEADER_BYTES..=PACKET_BUFFER_BYTES).contains(&length) {
            return Err(Error::MalformedPacket);
        }
        let receive = unsafe { &(*RX_PACKET.0.get()).0 };
        let frame = Frame::from_bytes(&receive[VIRTIO_NET_HEADER_BYTES..length])
            .map_err(|_| Error::MalformedPacket)?;
        unsafe { write_bytes((*RX_PACKET.0.get()).0.as_mut_ptr(), 0, PACKET_BUFFER_BYTES) };
        self.rx.offer(0);
        fence(Ordering::SeqCst);
        unsafe {
            outw(self.io_base + QUEUE_NOTIFY, RX_QUEUE);
            let _ = inb(self.io_base + ISR_STATUS);
        }
        Ok(Some(frame))
    }

    pub fn transmit_control(&mut self, frame: &Frame) -> Result<(), Error> {
        self.transmit(frame.as_bytes())
    }

    pub fn transmit_application(&mut self, dispatch: &DispatchStarted) -> Result<(), Error> {
        self.transmit(dispatch.frame())
    }

    fn transmit(&mut self, frame: &[u8]) -> Result<(), Error> {
        if frame.len() > MAX_FRAME_BYTES {
            return Err(Error::MalformedPacket);
        }
        let transmit = unsafe { &mut (*TX_PACKET.0.get()).0 };
        transmit.fill(0);
        transmit[VIRTIO_NET_HEADER_BYTES..VIRTIO_NET_HEADER_BYTES + frame.len()]
            .copy_from_slice(frame);
        let transmit_physical = virtual_to_physical(
            transmit.as_ptr() as u64,
            self.executable_physical,
            self.executable_virtual,
        )?;
        unsafe {
            write_volatile(
                self.tx.descriptor(),
                Descriptor {
                    address: transmit_physical,
                    length: (VIRTIO_NET_HEADER_BYTES + frame.len()) as u32,
                    flags: 0,
                    next: 0,
                },
            );
        }
        self.tx.offer(0);
        fence(Ordering::SeqCst);
        unsafe { outw(self.io_base + QUEUE_NOTIFY, TX_QUEUE) };
        let expected = self.tx.observed_used.wrapping_add(1);
        let mut complete = false;
        for _ in 0..TRANSMIT_SPIN_LIMIT {
            if self.tx.used_index() == expected {
                complete = true;
                break;
            }
            core::hint::spin_loop();
        }
        if !complete {
            return Err(Error::TransmitTimeout);
        }
        let element = self.tx.take_used().ok_or(Error::TransmitTimeout)?;
        if element.id != 0 {
            return Err(Error::MalformedPacket);
        }
        unsafe {
            let _ = inb(self.io_base + ISR_STATUS);
        }
        Ok(())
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
                && (identity >> 16) as u16 == VIRTIO_NET_LEGACY_DEVICE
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
