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

## Current evidence and non-claims

Host tests cover ARP and ICMP replies, deterministic UDP response bytes,
capability attenuation, wrong-port/payload/checksum rejection, competing
frontier reservations, and storage failure before dispatch. This is portable
protocol and authority evidence only.

Until the remaining X3 integration is committed, this document does not claim
that the bootable x86 image has a network device. The integration still must
drive virtio-net in QEMU, persist the dispatch record through WorldFS, transmit
the authorized UDP response, and prove both the positive and denied paths from
a host process.
