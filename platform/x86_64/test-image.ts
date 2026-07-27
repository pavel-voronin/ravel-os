import { spawnSync } from "node:child_process";
import {
  closeSync,
  copyFileSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
} from "node:fs";
import { join } from "node:path";

interface FirmwarePair {
  readonly code: string;
  readonly variables: string;
}

const root = process.cwd();
const image = join(root, "dist", "x86_64", "rwm-x86_64.img");
const expectedKernelTranscript = [
  "Reversible World Machine x86_64",
  "================================",
  "[boot] Limine entered the freestanding kernel",
  "[image] x86_64 kernel reached a graphical boot screen",
  "RWM-X86-X0 PASS",
] as const;

function findFirmware(): FirmwarePair {
  const configuredCode = process.env.RWM_UEFI_CODE;
  const configuredVariables = process.env.RWM_UEFI_VARS;
  if (configuredCode !== undefined || configuredVariables !== undefined) {
    if (
      configuredCode === undefined ||
      configuredVariables === undefined ||
      !existsSync(configuredCode) ||
      !existsSync(configuredVariables)
    ) {
      throw new Error(
        "RWM_UEFI_CODE and RWM_UEFI_VARS must both name existing firmware files",
      );
    }
    return { code: configuredCode, variables: configuredVariables };
  }

  const candidates: readonly FirmwarePair[] = [
    {
      code: "/opt/homebrew/share/qemu/edk2-x86_64-code.fd",
      variables: "/opt/homebrew/share/qemu/edk2-i386-vars.fd",
    },
    {
      code: "/usr/local/share/qemu/edk2-x86_64-code.fd",
      variables: "/usr/local/share/qemu/edk2-i386-vars.fd",
    },
    {
      code: "/usr/share/OVMF/OVMF_CODE.fd",
      variables: "/usr/share/OVMF/OVMF_VARS.fd",
    },
    {
      code: "/usr/share/edk2/x64/OVMF_CODE.fd",
      variables: "/usr/share/edk2/x64/OVMF_VARS.fd",
    },
  ];
  const pair = candidates.find(
    ({ code, variables }) => existsSync(code) && existsSync(variables),
  );
  if (pair === undefined) {
    throw new Error(
      "UEFI firmware not found; set RWM_UEFI_CODE and RWM_UEFI_VARS",
    );
  }
  return pair;
}

function invokeQemu(extraArguments: string[]): {
  readonly status: number | null;
  readonly transcript: string;
} {
  const result = spawnSync(
    "qemu-system-x86_64",
    [
      "-machine",
      "q35",
      "-m",
      "128M",
      ...extraArguments,
      "-drive",
      `format=raw,file=${image}`,
      "-snapshot",
      "-serial",
      "stdio",
      "-display",
      "none",
      "-no-reboot",
      "-device",
      "isa-debug-exit,iobase=0xf4,iosize=0x04",
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 30_000,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (result.error) throw result.error;
  const transcript = `${result.stdout}${result.stderr}`.replace(
    /\u001b\[[0-9;=?]*[A-Za-z]/g,
    "",
  );
  return { status: result.status, transcript };
}

function runQemu(label: string, extraArguments: string[]): string {
  const { status, transcript } = invokeQemu(extraArguments);
  // isa-debug-exit maps the kernel's success value 0x10 to process status 33.
  if (status !== 33) {
    throw new Error(
      `${label} QEMU boot exited with ${status ?? "no status"}\n${transcript}`,
    );
  }
  for (const line of expectedKernelTranscript) {
    if (!transcript.includes(line)) {
      throw new Error(`${label} transcript is missing "${line}"\n${transcript}`);
    }
  }
  if (!/\[graphics\] linear framebuffer \d+x\d+x32 active/.test(transcript)) {
    throw new Error(
      `${label} did not report a 32-bit graphical framebuffer\n${transcript}`,
    );
  }
  return transcript;
}

if (!existsSync(image)) {
  throw new Error("x86 image is missing; run npm run x86:image first");
}
const manifest = JSON.parse(
  readFileSync(join(root, "dist", "x86_64", "BUILD.json"), "utf8"),
) as { readonly image?: { readonly bytes?: number } };
if (manifest.image?.bytes !== 128 * 1024 * 1024) {
  throw new Error("x86 build manifest does not describe the 128 MiB image");
}
const firstSectors = Buffer.alloc(4096);
const imageDescriptor = openSync(image, "r");
try {
  readSync(imageDescriptor, firstSectors, 0, firstSectors.length, 0);
} finally {
  closeSync(imageDescriptor);
}
if (
  firstSectors[510] !== 0x55 ||
  firstSectors[511] !== 0xaa ||
  firstSectors[446] !== 0x80 ||
  firstSectors.readUInt32LE(454) !== 2048
) {
  throw new Error("x86 image does not contain the declared active MBR partition");
}

console.log("RWM x86_64 boot-image gate");
console.log("==========================");
const biosTranscript = runQemu("BIOS", []);
const biosGraphics = biosTranscript.match(/\[graphics\].*/)?.[0] ?? "";
console.log(`[BIOS] ${biosGraphics}`);
console.log("[BIOS] bootloader entered our kernel: PASS");

const firmware = findFirmware();
const writableVariables = join(root, "target", "rwm-edk2-vars.fd");
copyFileSync(firmware.variables, writableVariables);
const uefiTranscript = runQemu("UEFI", [
  "-drive",
  `if=pflash,format=raw,unit=0,readonly=on,file=${firmware.code}`,
  "-drive",
  `if=pflash,format=raw,unit=1,file=${writableVariables}`,
]);
const uefiGraphics = uefiTranscript.match(/\[graphics\].*/)?.[0] ?? "";
console.log(`[UEFI] ${uefiGraphics}`);
console.log("[UEFI] firmware entered our kernel: PASS");

const noFramebuffer = invokeQemu(["-vga", "none"]);
// The kernel's explicit failure value 0x11 maps to process status 35.
if (
  noFramebuffer.status !== 35 ||
  !noFramebuffer.transcript.includes(
    "[x86] FAIL: framebuffer response missing",
  ) ||
  !noFramebuffer.transcript.includes("RWM-X86-X0 FAIL") ||
  noFramebuffer.transcript.includes("RWM-X86-X0 PASS")
) {
  throw new Error(
    `missing-framebuffer negative boot did not fail closed\n${noFramebuffer.transcript}`,
  );
}
console.log("[negative] missing framebuffer is rejected: PASS");
console.log();
console.log("RWM-X86-X0 GATE PASS");
