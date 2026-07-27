#![no_std]

pub const MAX_FRAME_BYTES: usize = 1514;
pub const DEFAULT_SERVICE_PORT: u16 = 4040;
pub const REQUEST_BYTES: &[u8] = b"hello-rwm";
pub const RESPONSE_BYTES: &[u8] = b"RWM-X3 authorized durable reply";

const ETHERNET_HEADER_BYTES: usize = 14;
const ARP_PACKET_BYTES: usize = 28;
const IPV4_HEADER_BYTES: usize = 20;
const UDP_HEADER_BYTES: usize = 8;
const ICMP_HEADER_BYTES: usize = 8;
const ETHERNET_ARP: u16 = 0x0806;
const ETHERNET_IPV4: u16 = 0x0800;
const ARP_ETHERNET: u16 = 1;
const ARP_REQUEST: u16 = 1;
const ARP_REPLY: u16 = 2;
const IP_ICMP: u8 = 1;
const IP_UDP: u8 = 17;
const ENDPOINT_ID: u32 = 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rights(u8);

impl Rights {
    pub const RECEIVE: Self = Self(1 << 0);
    pub const SEND: Self = Self(1 << 1);
    pub const RECEIVE_SEND: Self = Self(Self::RECEIVE.0 | Self::SEND.0);

    pub const fn contains(self, required: Self) -> bool {
        self.0 & required.0 == required.0
    }

    pub const fn attenuate(self, requested: Self) -> Self {
        Self(self.0 & requested.0)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EndpointCapability {
    endpoint: u32,
    rights: Rights,
}

impl EndpointCapability {
    pub const fn rights(self) -> Rights {
        self.rights
    }

    pub const fn attenuate(self, requested: Rights) -> Self {
        Self {
            endpoint: self.endpoint,
            rights: self.rights.attenuate(requested),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Configuration {
    pub mac: [u8; 6],
    pub ipv4: [u8; 4],
    pub service_port: u16,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    AccessDenied,
    MalformedFrame,
    UnsupportedFrame,
    WrongDestination,
    WrongEndpoint,
    StaleFrontier,
    FrontierExhausted,
    InvalidPublication,
    IntentMismatch,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Frame {
    bytes: [u8; MAX_FRAME_BYTES],
    length: usize,
}

impl Frame {
    pub const fn empty() -> Self {
        Self {
            bytes: [0; MAX_FRAME_BYTES],
            length: 0,
        }
    }

    pub fn from_bytes(bytes: &[u8]) -> Result<Self, Error> {
        if bytes.len() > MAX_FRAME_BYTES {
            return Err(Error::MalformedFrame);
        }
        let mut frame = Self::empty();
        frame.bytes[..bytes.len()].copy_from_slice(bytes);
        frame.length = bytes.len();
        Ok(frame)
    }

    pub fn as_bytes(&self) -> &[u8] {
        &self.bytes[..self.length]
    }

    fn set_length(&mut self, length: usize) -> Result<(), Error> {
        if length > self.bytes.len() {
            return Err(Error::MalformedFrame);
        }
        self.length = length;
        Ok(())
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct Observation {
    id: u64,
    source_ipv4: [u8; 4],
    source_port: u16,
    payload_bytes: u16,
}

impl Observation {
    pub const fn id(&self) -> u64 {
        self.id
    }

    pub const fn source_ipv4(&self) -> [u8; 4] {
        self.source_ipv4
    }

    pub const fn source_port(&self) -> u16 {
        self.source_port
    }

    pub const fn payload_bytes(&self) -> u16 {
        self.payload_bytes
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct EffectIntent {
    id: u64,
    observation_id: u64,
    endpoint: u32,
    expected_frontier: u64,
    response: Frame,
}

impl EffectIntent {
    pub const fn id(&self) -> u64 {
        self.id
    }

    pub const fn observation_id(&self) -> u64 {
        self.observation_id
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct ReservedIntent {
    id: u64,
    observation_id: u64,
    endpoint: u32,
    position: u64,
    response: Frame,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DispatchRecord {
    observation_id: u64,
    intent_id: u64,
    endpoint: u32,
    frontier_position: u64,
}

impl DispatchRecord {
    pub const fn observation_id(self) -> u64 {
        self.observation_id
    }

    pub const fn intent_id(self) -> u64 {
        self.intent_id
    }

    pub const fn endpoint(self) -> u32 {
        self.endpoint
    }

    pub const fn frontier_position(self) -> u64 {
        self.frontier_position
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct DispatchStarted {
    record: DispatchRecord,
    publication_generation: u64,
    response: Frame,
}

impl DispatchStarted {
    pub const fn record(&self) -> DispatchRecord {
        self.record
    }

    pub const fn publication_generation(&self) -> u64 {
        self.publication_generation
    }

    pub fn frame(&self) -> &[u8] {
        self.response.as_bytes()
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Ingress {
    Control(Frame),
    Application {
        observation: Observation,
        intent: EffectIntent,
    },
    Dropped(Error),
}

#[derive(Debug, PartialEq, Eq)]
pub enum PublicationError<E> {
    Storage(E),
    Broker(Error),
}

pub struct Broker {
    configuration: Configuration,
    next_observation: u64,
    next_intent: u64,
    frontier: u64,
}

impl Broker {
    pub const fn new(configuration: Configuration) -> Self {
        Self {
            configuration,
            next_observation: 1,
            next_intent: 1,
            frontier: 0,
        }
    }

    pub fn recover(configuration: Configuration, frontier: u64) -> Result<Self, Error> {
        let next = frontier.checked_add(1).ok_or(Error::FrontierExhausted)?;
        Ok(Self {
            configuration,
            next_observation: next,
            next_intent: next,
            frontier,
        })
    }

    pub const fn endpoint(&self) -> EndpointCapability {
        EndpointCapability {
            endpoint: ENDPOINT_ID,
            rights: Rights::RECEIVE_SEND,
        }
    }

    pub const fn configuration(&self) -> Configuration {
        self.configuration
    }

    pub const fn frontier(&self) -> u64 {
        self.frontier
    }

    pub fn observe(
        &mut self,
        capability: EndpointCapability,
        bytes: &[u8],
    ) -> Result<Ingress, Error> {
        self.authorize(capability, Rights::RECEIVE)?;
        let frame = Frame::from_bytes(bytes)?;
        if frame.length < ETHERNET_HEADER_BYTES {
            return Ok(Ingress::Dropped(Error::MalformedFrame));
        }
        match read_u16(&frame.bytes, 12)? {
            ETHERNET_ARP => self.observe_arp(&frame),
            ETHERNET_IPV4 => self.observe_ipv4(&frame),
            _ => Ok(Ingress::Dropped(Error::UnsupportedFrame)),
        }
    }

    pub fn reserve(
        &mut self,
        capability: EndpointCapability,
        intent: EffectIntent,
        expected_frontier: u64,
    ) -> Result<ReservedIntent, Error> {
        self.authorize(capability, Rights::SEND)?;
        if intent.endpoint != capability.endpoint {
            return Err(Error::WrongEndpoint);
        }
        if intent.expected_frontier != expected_frontier || self.frontier != expected_frontier {
            return Err(Error::StaleFrontier);
        }
        let position = expected_frontier
            .checked_add(1)
            .ok_or(Error::FrontierExhausted)?;
        self.frontier = position;
        Ok(ReservedIntent {
            id: intent.id,
            observation_id: intent.observation_id,
            endpoint: intent.endpoint,
            position,
            response: intent.response,
        })
    }

    pub fn publish_dispatch<E>(
        &mut self,
        reserved: ReservedIntent,
        publish: impl FnOnce(DispatchRecord) -> Result<u64, E>,
    ) -> Result<DispatchStarted, PublicationError<E>> {
        if reserved.position != self.frontier || reserved.endpoint != ENDPOINT_ID {
            return Err(PublicationError::Broker(Error::IntentMismatch));
        }
        let record = DispatchRecord {
            observation_id: reserved.observation_id,
            intent_id: reserved.id,
            endpoint: reserved.endpoint,
            frontier_position: reserved.position,
        };
        let publication_generation = publish(record).map_err(PublicationError::Storage)?;
        if publication_generation == 0 {
            return Err(PublicationError::Broker(Error::InvalidPublication));
        }
        Ok(DispatchStarted {
            record,
            publication_generation,
            response: reserved.response,
        })
    }

    fn authorize(&self, capability: EndpointCapability, rights: Rights) -> Result<(), Error> {
        if capability.endpoint != ENDPOINT_ID {
            return Err(Error::WrongEndpoint);
        }
        if !capability.rights.contains(rights) {
            return Err(Error::AccessDenied);
        }
        Ok(())
    }

    fn observe_arp(&self, frame: &Frame) -> Result<Ingress, Error> {
        if frame.length < ETHERNET_HEADER_BYTES + ARP_PACKET_BYTES {
            return Ok(Ingress::Dropped(Error::MalformedFrame));
        }
        let arp = ETHERNET_HEADER_BYTES;
        if read_u16(&frame.bytes, arp)? != ARP_ETHERNET
            || read_u16(&frame.bytes, arp + 2)? != ETHERNET_IPV4
            || frame.bytes[arp + 4] != 6
            || frame.bytes[arp + 5] != 4
            || read_u16(&frame.bytes, arp + 6)? != ARP_REQUEST
            || frame.bytes[arp + 24..arp + 28] != self.configuration.ipv4
        {
            return Ok(Ingress::Dropped(Error::UnsupportedFrame));
        }

        let mut reply = Frame::empty();
        reply.bytes[..6].copy_from_slice(&frame.bytes[arp + 8..arp + 14]);
        reply.bytes[6..12].copy_from_slice(&self.configuration.mac);
        write_u16(&mut reply.bytes, 12, ETHERNET_ARP)?;
        write_u16(&mut reply.bytes, arp, ARP_ETHERNET)?;
        write_u16(&mut reply.bytes, arp + 2, ETHERNET_IPV4)?;
        reply.bytes[arp + 4] = 6;
        reply.bytes[arp + 5] = 4;
        write_u16(&mut reply.bytes, arp + 6, ARP_REPLY)?;
        reply.bytes[arp + 8..arp + 14].copy_from_slice(&self.configuration.mac);
        reply.bytes[arp + 14..arp + 18].copy_from_slice(&self.configuration.ipv4);
        reply.bytes[arp + 18..arp + 24].copy_from_slice(&frame.bytes[arp + 8..arp + 14]);
        reply.bytes[arp + 24..arp + 28].copy_from_slice(&frame.bytes[arp + 14..arp + 18]);
        reply.set_length(ETHERNET_HEADER_BYTES + ARP_PACKET_BYTES)?;
        Ok(Ingress::Control(reply))
    }

    fn observe_ipv4(&mut self, frame: &Frame) -> Result<Ingress, Error> {
        let ip = ETHERNET_HEADER_BYTES;
        if frame.length < ip + IPV4_HEADER_BYTES
            || frame.bytes[ip] != 0x45
            || checksum(&frame.bytes[ip..ip + IPV4_HEADER_BYTES]) != 0
        {
            return Ok(Ingress::Dropped(Error::MalformedFrame));
        }
        let total_length = usize::from(read_u16(&frame.bytes, ip + 2)?);
        let fragment = read_u16(&frame.bytes, ip + 6)?;
        if total_length < IPV4_HEADER_BYTES
            || ip + total_length > frame.length
            || fragment & 0x3fff != 0
            || frame.bytes[ip + 16..ip + 20] != self.configuration.ipv4
        {
            return Ok(Ingress::Dropped(Error::WrongDestination));
        }
        match frame.bytes[ip + 9] {
            IP_ICMP => self.observe_icmp(frame, total_length),
            IP_UDP => self.observe_udp(frame, total_length),
            _ => Ok(Ingress::Dropped(Error::UnsupportedFrame)),
        }
    }

    fn observe_icmp(&self, frame: &Frame, total_length: usize) -> Result<Ingress, Error> {
        let ip = ETHERNET_HEADER_BYTES;
        let icmp = ip + IPV4_HEADER_BYTES;
        let icmp_length = total_length - IPV4_HEADER_BYTES;
        if icmp_length < ICMP_HEADER_BYTES
            || frame.bytes[icmp] != 8
            || frame.bytes[icmp + 1] != 0
            || checksum(&frame.bytes[icmp..icmp + icmp_length]) != 0
        {
            return Ok(Ingress::Dropped(Error::MalformedFrame));
        }
        let mut reply = Frame::empty();
        let length = ETHERNET_HEADER_BYTES + total_length;
        reply.bytes[..length].copy_from_slice(&frame.bytes[..length]);
        reply.bytes[..6].copy_from_slice(&frame.bytes[6..12]);
        reply.bytes[6..12].copy_from_slice(&self.configuration.mac);
        reply.bytes[ip + 12..ip + 16].copy_from_slice(&self.configuration.ipv4);
        reply.bytes[ip + 16..ip + 20].copy_from_slice(&frame.bytes[ip + 12..ip + 16]);
        reply.bytes[ip + 8] = 64;
        reply.bytes[ip + 10..ip + 12].fill(0);
        let ip_checksum = checksum(&reply.bytes[ip..ip + IPV4_HEADER_BYTES]);
        write_u16(&mut reply.bytes, ip + 10, ip_checksum)?;
        reply.bytes[icmp] = 0;
        reply.bytes[icmp + 2..icmp + 4].fill(0);
        let icmp_checksum = checksum(&reply.bytes[icmp..icmp + icmp_length]);
        write_u16(&mut reply.bytes, icmp + 2, icmp_checksum)?;
        reply.set_length(length)?;
        Ok(Ingress::Control(reply))
    }

    fn observe_udp(&mut self, frame: &Frame, total_length: usize) -> Result<Ingress, Error> {
        let ip = ETHERNET_HEADER_BYTES;
        let udp = ip + IPV4_HEADER_BYTES;
        if total_length < IPV4_HEADER_BYTES + UDP_HEADER_BYTES {
            return Ok(Ingress::Dropped(Error::MalformedFrame));
        }
        let udp_length = usize::from(read_u16(&frame.bytes, udp + 4)?);
        if udp_length < UDP_HEADER_BYTES
            || udp_length != total_length - IPV4_HEADER_BYTES
            || read_u16(&frame.bytes, udp + 2)? != self.configuration.service_port
        {
            return Ok(Ingress::Dropped(Error::WrongDestination));
        }
        let payload = &frame.bytes[udp + UDP_HEADER_BYTES..udp + udp_length];
        if payload != REQUEST_BYTES {
            return Ok(Ingress::Dropped(Error::UnsupportedFrame));
        }
        let supplied_checksum = read_u16(&frame.bytes, udp + 6)?;
        if supplied_checksum != 0
            && udp_checksum(
                &frame.bytes[ip + 12..ip + 16],
                &frame.bytes[ip + 16..ip + 20],
                &frame.bytes[udp..udp + udp_length],
            ) != 0
        {
            return Ok(Ingress::Dropped(Error::MalformedFrame));
        }
        let observation_id = self.next_observation;
        let intent_id = self.next_intent;
        self.next_observation = self
            .next_observation
            .checked_add(1)
            .ok_or(Error::FrontierExhausted)?;
        self.next_intent = self
            .next_intent
            .checked_add(1)
            .ok_or(Error::FrontierExhausted)?;

        let response = self.udp_response(frame, read_u16(&frame.bytes, udp)?)?;
        Ok(Ingress::Application {
            observation: Observation {
                id: observation_id,
                source_ipv4: frame.bytes[ip + 12..ip + 16]
                    .try_into()
                    .map_err(|_| Error::MalformedFrame)?,
                source_port: read_u16(&frame.bytes, udp)?,
                payload_bytes: payload
                    .len()
                    .try_into()
                    .map_err(|_| Error::MalformedFrame)?,
            },
            intent: EffectIntent {
                id: intent_id,
                observation_id,
                endpoint: ENDPOINT_ID,
                expected_frontier: self.frontier,
                response,
            },
        })
    }

    fn udp_response(&self, request: &Frame, destination_port: u16) -> Result<Frame, Error> {
        let ip = ETHERNET_HEADER_BYTES;
        let udp = ip + IPV4_HEADER_BYTES;
        let total_length = IPV4_HEADER_BYTES + UDP_HEADER_BYTES + RESPONSE_BYTES.len();
        let mut reply = Frame::empty();
        reply.bytes[..6].copy_from_slice(&request.bytes[6..12]);
        reply.bytes[6..12].copy_from_slice(&self.configuration.mac);
        write_u16(&mut reply.bytes, 12, ETHERNET_IPV4)?;
        reply.bytes[ip] = 0x45;
        write_u16(&mut reply.bytes, ip + 2, total_length as u16)?;
        reply.bytes[ip + 4..ip + 8].copy_from_slice(&request.bytes[ip + 4..ip + 8]);
        reply.bytes[ip + 8] = 64;
        reply.bytes[ip + 9] = IP_UDP;
        reply.bytes[ip + 12..ip + 16].copy_from_slice(&self.configuration.ipv4);
        reply.bytes[ip + 16..ip + 20].copy_from_slice(&request.bytes[ip + 12..ip + 16]);
        let ip_checksum = checksum(&reply.bytes[ip..ip + IPV4_HEADER_BYTES]);
        write_u16(&mut reply.bytes, ip + 10, ip_checksum)?;
        write_u16(&mut reply.bytes, udp, self.configuration.service_port)?;
        write_u16(&mut reply.bytes, udp + 2, destination_port)?;
        write_u16(
            &mut reply.bytes,
            udp + 4,
            (UDP_HEADER_BYTES + RESPONSE_BYTES.len()) as u16,
        )?;
        reply.bytes[udp + UDP_HEADER_BYTES..udp + UDP_HEADER_BYTES + RESPONSE_BYTES.len()]
            .copy_from_slice(RESPONSE_BYTES);
        let udp_length = UDP_HEADER_BYTES + RESPONSE_BYTES.len();
        let mut udp_checksum = udp_checksum(
            &reply.bytes[ip + 12..ip + 16],
            &reply.bytes[ip + 16..ip + 20],
            &reply.bytes[udp..udp + udp_length],
        );
        if udp_checksum == 0 {
            udp_checksum = u16::MAX;
        }
        write_u16(&mut reply.bytes, udp + 6, udp_checksum)?;
        reply.set_length(ETHERNET_HEADER_BYTES + total_length)?;
        Ok(reply)
    }
}

fn read_u16(bytes: &[u8], offset: usize) -> Result<u16, Error> {
    let pair: [u8; 2] = bytes
        .get(offset..offset + 2)
        .ok_or(Error::MalformedFrame)?
        .try_into()
        .map_err(|_| Error::MalformedFrame)?;
    Ok(u16::from_be_bytes(pair))
}

fn write_u16(bytes: &mut [u8], offset: usize, value: u16) -> Result<(), Error> {
    bytes
        .get_mut(offset..offset + 2)
        .ok_or(Error::MalformedFrame)?
        .copy_from_slice(&value.to_be_bytes());
    Ok(())
}

fn checksum(bytes: &[u8]) -> u16 {
    let mut sum = 0_u32;
    let mut chunks = bytes.chunks_exact(2);
    for pair in &mut chunks {
        sum += u32::from(u16::from_be_bytes([pair[0], pair[1]]));
    }
    if let Some(last) = chunks.remainder().first() {
        sum += u32::from(*last) << 8;
    }
    while sum >> 16 != 0 {
        sum = (sum & 0xffff) + (sum >> 16);
    }
    !(sum as u16)
}

fn udp_checksum(source: &[u8], destination: &[u8], udp: &[u8]) -> u16 {
    let mut sum = 0_u32;
    for pair in source.chunks_exact(2).chain(destination.chunks_exact(2)) {
        sum += u32::from(u16::from_be_bytes([pair[0], pair[1]]));
    }
    sum += u32::from(IP_UDP);
    sum += udp.len() as u32;
    let mut chunks = udp.chunks_exact(2);
    for pair in &mut chunks {
        sum += u32::from(u16::from_be_bytes([pair[0], pair[1]]));
    }
    if let Some(last) = chunks.remainder().first() {
        sum += u32::from(*last) << 8;
    }
    while sum >> 16 != 0 {
        sum = (sum & 0xffff) + (sum >> 16);
    }
    !(sum as u16)
}

#[cfg(test)]
mod tests {
    extern crate std;

    use super::*;
    use std::{vec, vec::Vec};

    const LOCAL_MAC: [u8; 6] = [0x52, 0x54, 0x00, 0x12, 0x34, 0x56];
    const REMOTE_MAC: [u8; 6] = [0x52, 0x54, 0x00, 0xab, 0xcd, 0xef];
    const LOCAL_IP: [u8; 4] = [10, 0, 2, 15];
    const REMOTE_IP: [u8; 4] = [10, 0, 2, 2];

    fn configuration() -> Configuration {
        Configuration {
            mac: LOCAL_MAC,
            ipv4: LOCAL_IP,
            service_port: DEFAULT_SERVICE_PORT,
        }
    }

    fn udp_request(port: u16, payload: &[u8]) -> Vec<u8> {
        let ip = ETHERNET_HEADER_BYTES;
        let udp = ip + IPV4_HEADER_BYTES;
        let total = IPV4_HEADER_BYTES + UDP_HEADER_BYTES + payload.len();
        let mut frame = vec![0_u8; ETHERNET_HEADER_BYTES + total];
        frame[..6].copy_from_slice(&LOCAL_MAC);
        frame[6..12].copy_from_slice(&REMOTE_MAC);
        write_u16(&mut frame, 12, ETHERNET_IPV4).unwrap();
        frame[ip] = 0x45;
        write_u16(&mut frame, ip + 2, total as u16).unwrap();
        frame[ip + 4..ip + 6].copy_from_slice(&[0x12, 0x34]);
        frame[ip + 8] = 64;
        frame[ip + 9] = IP_UDP;
        frame[ip + 12..ip + 16].copy_from_slice(&REMOTE_IP);
        frame[ip + 16..ip + 20].copy_from_slice(&LOCAL_IP);
        let header_checksum = checksum(&frame[ip..ip + IPV4_HEADER_BYTES]);
        write_u16(&mut frame, ip + 10, header_checksum).unwrap();
        write_u16(&mut frame, udp, 55_000).unwrap();
        write_u16(&mut frame, udp + 2, port).unwrap();
        write_u16(
            &mut frame,
            udp + 4,
            (UDP_HEADER_BYTES + payload.len()) as u16,
        )
        .unwrap();
        frame[udp + UDP_HEADER_BYTES..].copy_from_slice(payload);
        frame
    }

    fn arp_request() -> Vec<u8> {
        let mut frame = vec![0_u8; ETHERNET_HEADER_BYTES + ARP_PACKET_BYTES];
        frame[..6].fill(0xff);
        frame[6..12].copy_from_slice(&REMOTE_MAC);
        write_u16(&mut frame, 12, ETHERNET_ARP).unwrap();
        let arp = ETHERNET_HEADER_BYTES;
        write_u16(&mut frame, arp, ARP_ETHERNET).unwrap();
        write_u16(&mut frame, arp + 2, ETHERNET_IPV4).unwrap();
        frame[arp + 4] = 6;
        frame[arp + 5] = 4;
        write_u16(&mut frame, arp + 6, ARP_REQUEST).unwrap();
        frame[arp + 8..arp + 14].copy_from_slice(&REMOTE_MAC);
        frame[arp + 14..arp + 18].copy_from_slice(&REMOTE_IP);
        frame[arp + 24..arp + 28].copy_from_slice(&LOCAL_IP);
        frame
    }

    fn icmp_request() -> Vec<u8> {
        let ip = ETHERNET_HEADER_BYTES;
        let icmp = ip + IPV4_HEADER_BYTES;
        let payload = b"bounded-ping";
        let total = IPV4_HEADER_BYTES + ICMP_HEADER_BYTES + payload.len();
        let mut frame = vec![0_u8; ETHERNET_HEADER_BYTES + total];
        frame[..6].copy_from_slice(&LOCAL_MAC);
        frame[6..12].copy_from_slice(&REMOTE_MAC);
        write_u16(&mut frame, 12, ETHERNET_IPV4).unwrap();
        frame[ip] = 0x45;
        write_u16(&mut frame, ip + 2, total as u16).unwrap();
        frame[ip + 4..ip + 6].copy_from_slice(&[0x44, 0x55]);
        frame[ip + 8] = 64;
        frame[ip + 9] = IP_ICMP;
        frame[ip + 12..ip + 16].copy_from_slice(&REMOTE_IP);
        frame[ip + 16..ip + 20].copy_from_slice(&LOCAL_IP);
        let header_checksum = checksum(&frame[ip..ip + IPV4_HEADER_BYTES]);
        write_u16(&mut frame, ip + 10, header_checksum).unwrap();
        frame[icmp] = 8;
        frame[icmp + 4..icmp + 8].copy_from_slice(&[0x00, 0x07, 0x00, 0x01]);
        frame[icmp + ICMP_HEADER_BYTES..].copy_from_slice(payload);
        let icmp_checksum = checksum(&frame[icmp..]);
        write_u16(&mut frame, icmp + 2, icmp_checksum).unwrap();
        frame
    }

    #[test]
    fn arp_for_the_local_address_produces_a_bounded_control_reply() {
        let mut broker = Broker::new(configuration());
        let reply = match broker.observe(broker.endpoint(), &arp_request()).unwrap() {
            Ingress::Control(reply) => reply,
            other => panic!("unexpected ingress: {other:?}"),
        };
        assert_eq!(&reply.as_bytes()[..6], &REMOTE_MAC);
        assert_eq!(&reply.as_bytes()[6..12], &LOCAL_MAC);
        assert_eq!(
            read_u16(reply.as_bytes(), ETHERNET_HEADER_BYTES + 6),
            Ok(ARP_REPLY)
        );
        assert_eq!(
            &reply.as_bytes()[ETHERNET_HEADER_BYTES + 14..ETHERNET_HEADER_BYTES + 18],
            &LOCAL_IP
        );
    }

    #[test]
    fn valid_icmp_echo_is_answered_without_exposing_an_application_endpoint() {
        let mut broker = Broker::new(configuration());
        let request = icmp_request();
        let reply = match broker.observe(broker.endpoint(), &request).unwrap() {
            Ingress::Control(reply) => reply,
            other => panic!("unexpected ingress: {other:?}"),
        };
        let ip = ETHERNET_HEADER_BYTES;
        let icmp = ip + IPV4_HEADER_BYTES;
        assert_eq!(reply.as_bytes()[icmp], 0);
        assert_eq!(checksum(&reply.as_bytes()[ip..ip + IPV4_HEADER_BYTES]), 0);
        assert_eq!(checksum(&reply.as_bytes()[icmp..]), 0);
        assert_eq!(
            &reply.as_bytes()[icmp + ICMP_HEADER_BYTES..],
            b"bounded-ping"
        );
        assert_eq!(broker.frontier(), 0);
    }

    #[test]
    fn udp_dispatch_exists_only_after_the_publication_callback() {
        let mut broker = Broker::new(configuration());
        let endpoint = broker.endpoint();
        let (observation, intent) = match broker
            .observe(endpoint, &udp_request(DEFAULT_SERVICE_PORT, REQUEST_BYTES))
            .unwrap()
        {
            Ingress::Application {
                observation,
                intent,
            } => (observation, intent),
            other => panic!("unexpected ingress: {other:?}"),
        };
        assert_eq!(observation.id(), 1);
        assert_eq!(intent.observation_id(), observation.id());
        let reserved = broker.reserve(endpoint, intent, 0).unwrap();
        let mut published = false;
        let dispatch = broker
            .publish_dispatch(reserved, |record| {
                assert_eq!(record.observation_id(), 1);
                assert_eq!(record.intent_id(), 1);
                assert_eq!(record.frontier_position(), 1);
                published = true;
                Ok::<u64, ()>(7)
            })
            .unwrap();
        assert!(published);
        assert_eq!(dispatch.publication_generation(), 7);
        assert_eq!(broker.frontier(), 1);
        assert!(dispatch.frame().ends_with(RESPONSE_BYTES));
        let ip = ETHERNET_HEADER_BYTES;
        let udp = ip + IPV4_HEADER_BYTES;
        assert_eq!(
            udp_checksum(
                &dispatch.frame()[ip + 12..ip + 16],
                &dispatch.frame()[ip + 16..ip + 20],
                &dispatch.frame()[udp..],
            ),
            0
        );
    }

    #[test]
    fn attenuated_receive_capability_cannot_authorize_output() {
        let mut broker = Broker::new(configuration());
        let receive_only = broker.endpoint().attenuate(Rights::RECEIVE);
        let intent = match broker
            .observe(
                receive_only,
                &udp_request(DEFAULT_SERVICE_PORT, REQUEST_BYTES),
            )
            .unwrap()
        {
            Ingress::Application { intent, .. } => intent,
            other => panic!("unexpected ingress: {other:?}"),
        };
        assert_eq!(
            broker.reserve(receive_only, intent, 0),
            Err(Error::AccessDenied)
        );
        assert_eq!(broker.frontier(), 0);
    }

    #[test]
    fn storage_failure_cannot_produce_a_dispatch_started_token() {
        let mut broker = Broker::new(configuration());
        let endpoint = broker.endpoint();
        let intent = match broker
            .observe(endpoint, &udp_request(DEFAULT_SERVICE_PORT, REQUEST_BYTES))
            .unwrap()
        {
            Ingress::Application { intent, .. } => intent,
            other => panic!("unexpected ingress: {other:?}"),
        };
        let reserved = broker.reserve(endpoint, intent, 0).unwrap();
        let result = broker.publish_dispatch(reserved, |_| Err::<u64, _>("disk failed"));
        assert_eq!(result, Err(PublicationError::Storage("disk failed")));
    }

    #[test]
    fn wrong_port_payload_and_corrupt_header_fail_closed() {
        let mut broker = Broker::new(configuration());
        let endpoint = broker.endpoint();
        assert_eq!(
            broker.observe(endpoint, &udp_request(4041, REQUEST_BYTES)),
            Ok(Ingress::Dropped(Error::WrongDestination))
        );
        assert_eq!(
            broker.observe(
                endpoint,
                &udp_request(DEFAULT_SERVICE_PORT, b"ambient command")
            ),
            Ok(Ingress::Dropped(Error::UnsupportedFrame))
        );
        let mut corrupt = udp_request(DEFAULT_SERVICE_PORT, REQUEST_BYTES);
        corrupt[ETHERNET_HEADER_BYTES + 10] ^= 0x80;
        assert_eq!(
            broker.observe(endpoint, &corrupt),
            Ok(Ingress::Dropped(Error::MalformedFrame))
        );
        assert_eq!(broker.frontier(), 0);
    }

    #[test]
    fn competing_intents_cannot_reuse_one_frontier_position() {
        let mut first = Broker::new(configuration());
        let endpoint = first.endpoint();
        let first_intent = match first
            .observe(endpoint, &udp_request(DEFAULT_SERVICE_PORT, REQUEST_BYTES))
            .unwrap()
        {
            Ingress::Application { intent, .. } => intent,
            other => panic!("unexpected ingress: {other:?}"),
        };
        let second_intent = match first
            .observe(endpoint, &udp_request(DEFAULT_SERVICE_PORT, REQUEST_BYTES))
            .unwrap()
        {
            Ingress::Application { intent, .. } => intent,
            other => panic!("unexpected ingress: {other:?}"),
        };
        let _winner = first.reserve(endpoint, first_intent, 0).unwrap();
        assert_eq!(
            first.reserve(endpoint, second_intent, 0),
            Err(Error::StaleFrontier)
        );
    }

    #[test]
    fn recovered_frontier_continues_identifiers_without_reuse() {
        let mut broker = Broker::recover(configuration(), 7).unwrap();
        let endpoint = broker.endpoint();
        let (observation, intent) = match broker
            .observe(endpoint, &udp_request(DEFAULT_SERVICE_PORT, REQUEST_BYTES))
            .unwrap()
        {
            Ingress::Application {
                observation,
                intent,
            } => (observation, intent),
            other => panic!("unexpected ingress: {other:?}"),
        };
        assert_eq!(observation.id(), 8);
        assert_eq!(intent.id(), 8);
        let reserved = broker.reserve(endpoint, intent, 7).unwrap();
        let dispatch = broker
            .publish_dispatch(reserved, |_| Ok::<u64, ()>(9))
            .unwrap();
        assert_eq!(dispatch.record().frontier_position(), 8);
        assert_eq!(
            Broker::recover(configuration(), u64::MAX).err(),
            Some(Error::FrontierExhausted)
        );
    }

    #[test]
    fn identical_brokers_create_identical_reply_bytes() {
        let request = udp_request(DEFAULT_SERVICE_PORT, REQUEST_BYTES);
        let mut left = Broker::new(configuration());
        let mut right = Broker::new(configuration());
        let left_intent = match left.observe(left.endpoint(), &request).unwrap() {
            Ingress::Application { intent, .. } => intent,
            other => panic!("unexpected ingress: {other:?}"),
        };
        let right_intent = match right.observe(right.endpoint(), &request).unwrap() {
            Ingress::Application { intent, .. } => intent,
            other => panic!("unexpected ingress: {other:?}"),
        };
        let left_reserved = left.reserve(left.endpoint(), left_intent, 0).unwrap();
        let right_reserved = right.reserve(right.endpoint(), right_intent, 0).unwrap();
        let left_dispatch = left
            .publish_dispatch(left_reserved, |_| Ok::<u64, ()>(1))
            .unwrap();
        let right_dispatch = right
            .publish_dispatch(right_reserved, |_| Ok::<u64, ()>(1))
            .unwrap();
        assert_eq!(left_dispatch.frame(), right_dispatch.frame());
    }
}
