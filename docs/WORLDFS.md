# WorldFS contract

WorldFS presents immutable world snapshots through filesystem-like names. It
is not POSIX and a pathname is never authority by itself.

## Current X1/X2-preview implementation

`world-fs` is a fixed-capacity `no_std` object store:

- at most 32 immutable content objects;
- at most 24 immutable directory roots;
- at most 12 files in one root;
- paths of at most 48 bytes;
- file contents of at most 384 bytes.

A content object is identified by SHA-256 over a domain tag, exact length, and
bytes. A root contains bounded path-to-content references and is itself hashed
over a separate domain. Writing a file:

1. validates the capability, path, data bound, and every required free slot;
2. reuses an existing byte-identical immutable content object when possible;
3. creates a new directory root whose parent is the supplied root;
4. leaves the old capability pointed at the unchanged old snapshot;
5. returns a capability to the new root with no amplified rights.

Failure before publication consumes neither a content slot nor a root slot.
The implementation checks a root hash whenever a capability dereferences it.

## Capability surface

A WorldFS capability contains:

- one immutable root identifier;
- a subset of `READ`, `LIST`, and `WRITE`.

Attenuation intersects rights. It cannot add a right that the source capability
did not contain. `read`, `visit`, and `write` each check their required right
before inspecting or changing the store.

Keeping a previous capability is a snapshot operation. A later write cannot
change what that capability reads. This gives the shell visible history
without mutable global path authority.

## Deliberate non-claims

The first implementation is memory-resident. It demonstrates immutable
content, copy-on-write roots, snapshot isolation, bounds, and capability
attenuation, but it does not yet survive reboot.

It must not be described as durable WorldFS until a later milestone:

- encodes content and roots into the existing storage model;
- publishes one new logical root through explicit storage microsteps;
- flushes through an x86 block driver;
- passes crash-prefix and multi-boot recovery checks;
- recovers exactly the previous or new logical root, never a mixture.

The FAT32 partition in the x86 image remains bootloader media and is not
mounted or trusted as WorldFS.
