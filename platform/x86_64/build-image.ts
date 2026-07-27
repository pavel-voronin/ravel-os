import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  ftruncateSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const limineVersion = "12.3.2";
const limineSha256 =
  "433ac5933ef7918b6a6751db0a81e47fa122581dfb32430bc257be686f3906e5";
const limineUrl =
  `https://github.com/limine-bootloader/limine/releases/download/v${limineVersion}/limine-binary.tar.gz`;
const cache = join(root, "target", `limine-${limineVersion}`);
const archive = join(cache, "limine-binary.tar.gz");
const limineDirectory = join(cache, "limine-binary");
const limine = join(limineDirectory, "limine");
const imageBytes = 128 * 1024 * 1024;
const sectorBytes = 512;
const partitionStartSector = 2048;
const partitionOffset = partitionStartSector * sectorBytes;
const worldFsStartSector = 258_048;
const partitionSectors = worldFsStartSector - partitionStartSector;
const worldFsRegionSectors = imageBytes / sectorBytes - worldFsStartSector;
const output = join(root, "dist", "x86_64");
const image = join(output, "rwm-x86_64.img");
const imageVolume = `${image}@@${partitionOffset}`;
const kernel = join(
  root,
  "target",
  "x86_64-unknown-none",
  "release",
  "world-kernel-x86",
);

function checked(
  command: string,
  args: string[],
  options: { readonly cwd?: string; readonly stdout?: "inherit" | "pipe" } = {},
): string {
  const stdout = options.stdout ?? "inherit";
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
    stdio: ["ignore", stdout, "inherit"],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} failed with exit code ${result.status ?? 1}`);
  }
  return stdout === "pipe" ? result.stdout.trim() : "";
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function ensureLimine(): void {
  mkdirSync(cache, { recursive: true });
  if (!existsSync(archive)) {
    const partial = `${archive}.part`;
    rmSync(partial, { force: true });
    checked("curl", ["--fail", "--location", "--output", partial, limineUrl]);
    renameSync(partial, archive);
  }
  const actual = sha256(archive);
  if (actual !== limineSha256) {
    throw new Error(
      `Limine archive digest mismatch: expected ${limineSha256}, received ${actual}`,
    );
  }
  if (!existsSync(join(limineDirectory, "Makefile"))) {
    rmSync(limineDirectory, { recursive: true, force: true });
    checked("tar", ["-xzf", archive, "-C", cache]);
  }
  checked("make", ["-C", limineDirectory]);
}

function createPartitionedImage(): void {
  rmSync(image, { force: true });
  const descriptor = openSync(image, "wx");
  try {
    ftruncateSync(descriptor, imageBytes);
    const mbr = Buffer.alloc(sectorBytes);
    const partition = 446;
    mbr[partition] = 0x80;
    mbr[partition + 1] = 0xfe;
    mbr[partition + 2] = 0xff;
    mbr[partition + 3] = 0xff;
    mbr[partition + 4] = 0x0c;
    mbr[partition + 5] = 0xfe;
    mbr[partition + 6] = 0xff;
    mbr[partition + 7] = 0xff;
    mbr.writeUInt32LE(partitionStartSector, partition + 8);
    mbr.writeUInt32LE(partitionSectors, partition + 12);
    mbr[510] = 0x55;
    mbr[511] = 0xaa;
    writeSync(descriptor, mbr, 0, mbr.length, 0);
  } finally {
    closeSync(descriptor);
  }

  checked("mformat", [
    "-i",
    imageVolume,
    "-F",
    "-v",
    "RWM_X86",
    "-T",
    String(partitionSectors),
    "-H",
    String(partitionStartSector),
    "::",
  ]);
  for (const directory of ["EFI", "EFI/BOOT", "boot", "boot/limine"]) {
    checked("mmd", ["-i", imageVolume, `::/${directory}`]);
  }

  const copies: ReadonlyArray<readonly [string, string]> = [
    [join(limineDirectory, "BOOTX64.EFI"), "::/EFI/BOOT/BOOTX64.EFI"],
    [
      join(root, "platform", "x86_64", "limine.conf"),
      "::/EFI/BOOT/limine.conf",
    ],
    [
      join(limineDirectory, "limine-bios.sys"),
      "::/boot/limine/limine-bios.sys",
    ],
    [
      join(root, "platform", "x86_64", "limine.conf"),
      "::/boot/limine/limine.conf",
    ],
    [kernel, "::/boot/world-kernel-x86"],
  ];
  for (const [source, destination] of copies) {
    checked("mcopy", ["-i", imageVolume, source, destination]);
  }
  checked(limine, ["bios-install", image]);
}

ensureLimine();
checked("cargo", [
  "build",
  "--locked",
  "--release",
  "-p",
  "world-kernel-x86",
  "--target",
  "x86_64-unknown-none",
]);
mkdirSync(output, { recursive: true });
createPartitionedImage();

const sourceCommit = checked("git", ["rev-parse", "HEAD"], { stdout: "pipe" });
const sourceDirty =
  checked(
    "git",
    ["status", "--porcelain=v1", "--untracked-files=all"],
    { stdout: "pipe" },
  ) !== "";
const imageDigest = sha256(image);
const manifest = {
  schemaVersion: 1,
  milestone: "X3",
  sourceCommit,
  sourceDirty,
  target: "x86_64-unknown-none",
  boot: ["BIOS/MBR", "UEFI removable media"],
  filesystem:
    "FAT32 boot volume plus reserved raw durable WorldFS region",
  network:
    "capability-mediated Ethernet/ARP/IPv4/ICMP/UDP over transitional virtio-net",
  worldFsRegion: {
    firstSector: worldFsStartSector,
    sectors: worldFsRegionSectors,
  },
  image: {
    path: "rwm-x86_64.img",
    bytes: statSync(image).size,
    sha256: imageDigest,
  },
  kernel: {
    path: "world-kernel-x86",
    bytes: statSync(kernel).size,
    sha256: sha256(kernel),
  },
  bootloader: {
    name: "Limine",
    version: limineVersion,
    archiveSha256: limineSha256,
  },
};
writeFileSync(
  join(output, "BUILD.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);
writeFileSync(join(output, "SHA256SUMS"), `${imageDigest}  rwm-x86_64.img\n`);

console.log();
console.log(`x86 image: ${relative(root, image)}`);
console.log(`image size: ${statSync(image).size} bytes`);
console.log(`image SHA-256: ${imageDigest}`);
console.log("boot modes: BIOS/MBR and UEFI");
