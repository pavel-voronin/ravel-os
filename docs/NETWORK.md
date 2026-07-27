# Capability-mediated x86 network

The x86 network is a platform service, not an ambient input to deterministic
actor evaluation. The first X3 slice is the portable `no_std` `world-net`
crate. It owns a fixed-capacity Ethernet frame representation and accepts only
the declared protocol profile:

- one configured MAC address;
- one static IPv4 address;
- Ethernet II;
- ARP for that IPv4 address;
- unfragmented IPv4 with a 20-byte header;
- ICMP echo;
- one UDP service port and one exact request payload.

Unknown EtherTypes, IP protocols, destinations, ports, application payloads,
fragments, malformed lengths, and bad checksums fail closed. There is no clock,
entropy, DNS, DHCP, environment input, allocation, or hidden socket table.

## Authority and commitment boundary

The broker creates the endpoint root capability. Attenuation intersects rights
and therefore cannot recreate removed send authority. Application traffic
crosses these stages:

```text
validated Ethernet frame
    -> recorded Observation
    -> typed EffectIntent
    -> endpoint SEND authorization
    -> unique frontier reservation
    -> caller's durable publication callback
    -> DispatchStarted token
    -> network driver transmission
```

The driver integration must accept application payloads for transmission only
from `DispatchStarted`. If the durable callback reports an error or an invalid
generation, no such token exists. ARP replies and ICMP echo replies are bounded
link/IP control-plane traffic and do not create application intents or advance
the broker frontier.

## x86 integration and evidence

Host tests cover ARP and ICMP replies, deterministic UDP response bytes,
capability attenuation, wrong-port/payload/checksum rejection, competing
frontier reservations, recovery without frontier reuse, and storage failure
before dispatch.

The freestanding x86 kernel adds a transitional virtio-net PCI driver with one
polled RX queue, one polled TX queue, fixed DMA buffers, and a negotiated MAC
address. Its application transmit method accepts `DispatchStarted`, not an
arbitrary byte slice. The kernel records the dispatch in WorldFS and completes
the payload-flush/head-flush publication before calling that method.

The QEMU gate uses an isolated datagram backend carrying raw Ethernet frames.
It requires silence from UDP port 4041, sends `hello-rwm` to port 4040, and
validates the exact Ethernet, IPv4, UDP, checksum, ports, and response payload
returned through virtio-net. It then boots a second QEMU process on the same
image and requires recovered frontier 1 to continue as observation, intent,
frontier, and WorldFS publication 2. Keyboard-driven BIOS and UEFI paths show
the endpoint rights and attenuate SEND.

## Bounded non-claims

This profile has no TCP, DHCP, DNS, dynamic routing, general socket API,
Internet access, physical Ethernet driver, or Wi-Fi. It handles one frame at a
time, one static IPv4 address, one endpoint, and bounded WorldFS generations.
The QEMU packet round-trip is integration evidence, not a proof for arbitrary
networks or devices.
