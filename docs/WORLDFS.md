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

The kernel integration at X1 began memory-resident. X2 connects it to an
explicit block capability without changing logical write semantics.

The portable X2 durability core is now implemented below the driver boundary:

- canonical schema-1 snapshot encoding rejects corruption, duplicate paths,
  trailing bytes, invalid bounds, and a mismatched logical root hash;
- two content slots and two independently checked head sectors alternate by
  publication generation;
- publication writes every sector of the inactive payload, flushes it, writes
  the inactive head, then flushes the head;
- recovery validates each head, payload SHA-256, canonical WorldFS image, and
  logical root hash independently before choosing the highest valid
  generation;
- all 20 crash prefixes around a second publication recover exactly the old or
  new root, and a corrupt newer head falls back to its valid predecessor.

The same plan now runs through the x86 legacy virtio-blk driver. The shell
`sync` command publishes its current root, and boot recovery reconstructs the
highest valid root. Three separate QEMU processes demonstrate generation 1,
generation 2, and exact generation-2 recovery.

The x86 durability claim is bounded:

- QEMU transitional virtio PCI only;
- 40 fixed sectors in the raw tail of the 128 MiB image;
- at most the declared WorldFS object, path, root, and payload bounds;
- no physical USB, AHCI, or NVMe block path yet.

The FAT32 partition in the x86 image remains bootloader media and is not
mounted or trusted as WorldFS.
