import { spawn, spawnSync } from "node:child_process";
import {
  closeSync,
  copyFileSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";

interface FirmwarePair {
  readonly code: string;
  readonly variables: string;
}

const root = process.cwd();
const releaseImage = join(root, "dist", "x86_64", "rwm-x86_64.img");
const image = join(root, "target", "rwm-x86-selftest.img");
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
      `if=none,id=rwm,file=${image},format=raw`,
      "-device",
      "virtio-blk-pci,drive=rwm,disable-modern=on",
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

function installMode(targetImage: string, mode: string): void {
  const configurationPath = join(
    root,
    "target",
    `rwm-limine-${mode}.conf`,
  );
  const configuration = readFileSync(
    join(root, "platform", "x86_64", "limine.conf"),
    "utf8",
  ).replace("cmdline: interactive", `cmdline: ${mode}`);
  if (!configuration.includes(`cmdline: ${mode}`)) {
    throw new Error(`failed to select x86 kernel mode ${mode}`);
  }
  writeFileSync(configurationPath, configuration);
  for (const destination of [
    "::/EFI/BOOT/limine.conf",
    "::/boot/limine/limine.conf",
  ]) {
    const result = spawnSync(
      "mcopy",
      [
        "-o",
        "-i",
        `${targetImage}@@${2048 * 512}`,
        configurationPath,
        destination,
      ],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(`failed to install ${mode} config: ${result.stderr}`);
    }
  }
}

function runPersistentBoot(
  label: string,
  targetImage: string,
  extraArguments: string[] = [],
): string {
  const result = spawnSync(
    "qemu-system-x86_64",
    [
      "-machine",
      "q35",
      "-m",
      "128M",
      ...extraArguments,
      "-drive",
      `if=none,id=rwm,file=${targetImage},format=raw,cache=writeback`,
      "-device",
      "virtio-blk-pci,drive=rwm,disable-modern=on",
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
  if (
    result.status !== 33 ||
    transcript.includes("RWM-X86-X2 FAIL") ||
    !transcript.includes("[block] legacy virtio-blk PCI device")
  ) {
    throw new Error(
      `${label} persistent boot failed with ${result.status}\n${transcript}`,
    );
  }
  return transcript;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

async function sendKeys(socketPath: string): Promise<void> {
  const monitor = createConnection(socketPath);
  await new Promise<void>((resolve, reject) => {
    monitor.once("connect", resolve);
    monitor.once("error", reject);
  });
  for (const key of [
    "c",
    "a",
    "p",
    "ret",
    "s",
    "y",
    "n",
    "c",
    "ret",
    "s",
    "t",
    "a",
    "t",
    "u",
    "s",
    "ret",
    "s",
    "h",
    "u",
    "t",
    "d",
    "o",
    "w",
    "n",
    "ret",
  ]) {
    monitor.write(`sendkey ${key}\n`);
    await delay(140);
  }
  monitor.end();
}

async function runKeyboardIrqTest(
  label: string,
  firmwareArguments: string[] = [],
): Promise<string> {
  const monitorSocket = join(
    root,
    "target",
    `rwm-x86-${label.toLowerCase()}-monitor.sock`,
  );
  rmSync(monitorSocket, { force: true });
  const child = spawn(
    "qemu-system-x86_64",
    [
      "-machine",
      "q35",
      "-m",
      "128M",
      ...firmwareArguments,
      "-drive",
      `if=none,id=rwm,file=${releaseImage},format=raw`,
      "-device",
      "virtio-blk-pci,drive=rwm,disable-modern=on",
      "-snapshot",
      "-serial",
      "stdio",
      "-display",
      "none",
      "-monitor",
      `unix:${monitorSocket},server=on,wait=off`,
      "-no-reboot",
      "-device",
      "isa-debug-exit,iobase=0xf4,iosize=0x04",
    ],
    { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
  );

  return await new Promise<string>((resolve, reject) => {
    let transcript = "";
    let injecting = false;
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`interactive keyboard boot timed out\n${transcript}`));
    }, 20_000);

    const receive = (chunk: Buffer) => {
      transcript += chunk.toString("utf8");
      if (
        !injecting &&
        transcript.includes("RWM-X86-X1 READY") &&
        existsSync(monitorSocket)
      ) {
        injecting = true;
        void sendKeys(monitorSocket).catch((error: unknown) => {
          child.kill("SIGKILL");
          reject(error);
        });
      }
    };
    child.stdout.on("data", receive);
    child.stderr.on("data", receive);
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once("close", (status, signal) => {
      clearTimeout(timeout);
      rmSync(monitorSocket, { force: true });
      if (status !== 33 || signal !== null) {
        reject(
          new Error(
            `interactive keyboard boot exited with ${status ?? signal}\n${transcript}`,
          ),
        );
        return;
      }
      resolve(transcript);
    });
  });
}

if (!existsSync(releaseImage)) {
  throw new Error("x86 image is missing; run npm run x86:image first");
}
const manifest = JSON.parse(
  readFileSync(join(root, "dist", "x86_64", "BUILD.json"), "utf8"),
) as { readonly image?: { readonly bytes?: number } };
if (manifest.image?.bytes !== 128 * 1024 * 1024) {
  throw new Error("x86 build manifest does not describe the 128 MiB image");
}
const firstSectors = Buffer.alloc(4096);
const imageDescriptor = openSync(releaseImage, "r");
try {
  readSync(imageDescriptor, firstSectors, 0, firstSectors.length, 0);
} finally {
  closeSync(imageDescriptor);
}
if (
  firstSectors[510] !== 0x55 ||
  firstSectors[511] !== 0xaa ||
  firstSectors[446] !== 0x80 ||
  firstSectors.readUInt32LE(454) !== 2048 ||
  firstSectors.readUInt32LE(458) !== 256_000
) {
  throw new Error("x86 image does not contain the declared active MBR partition");
}

copyFileSync(releaseImage, image);
installMode(image, "selftest");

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

for (const line of [
  "[keyboard] set-1 decoder handles shift, enter, and backspace: PASS",
  "[worldfs] old snapshot does not observe the write: PASS",
  "[capability] read-only WorldFS write denied: PASS",
  "[shell] capability-oriented command runtime initialized: PASS",
  "RWM-X86-X1 PASS",
  "RWM-X86-X2-PREVIEW PASS",
]) {
  if (!biosTranscript.includes(line) || !uefiTranscript.includes(line)) {
    throw new Error(`BIOS/UEFI self-test transcript is missing "${line}"`);
  }
}
console.log("[X1] keyboard decoder and capability shell self-test: PASS");
console.log("[WorldFS] copy-on-write snapshot and denial self-test: PASS");

const irqTranscript = await runKeyboardIrqTest("BIOS");
for (const line of [
  "[input] IDT, I/O APIC, and PS/2 keyboard IRQ1 active",
  "root=2 read=true list=true write=true",
  "durable WorldFS publication 1 flushed",
  "durable publication 1",
  "System halted. On hardware, power off safely.",
]) {
  if (!irqTranscript.includes(line)) {
    throw new Error(`interactive IRQ transcript is missing "${line}"`);
  }
}
console.log("[IRQ1] injected PS/2 keys reached the interactive shell: PASS");

const irqVariables = join(root, "target", "rwm-edk2-irq-vars.fd");
copyFileSync(firmware.variables, irqVariables);
const uefiIrqTranscript = await runKeyboardIrqTest("UEFI", [
  "-drive",
  `if=pflash,format=raw,unit=0,readonly=on,file=${firmware.code}`,
  "-drive",
  `if=pflash,format=raw,unit=1,file=${irqVariables}`,
]);
if (
  !uefiIrqTranscript.includes(
    "[input] IDT, I/O APIC, and PS/2 keyboard IRQ1 active",
  ) ||
  !uefiIrqTranscript.includes("root=2 read=true list=true write=true") ||
  !uefiIrqTranscript.includes("durable WorldFS publication 1 flushed") ||
  !uefiIrqTranscript.includes("durable publication 1") ||
  !uefiIrqTranscript.includes("System halted. On hardware, power off safely.")
) {
  throw new Error("UEFI interactive IRQ transcript is incomplete");
}
console.log("[UEFI IRQ1] injected PS/2 keys reached the shell: PASS");

const persistentImage = join(root, "target", "rwm-x86-persistence.img");
copyFileSync(releaseImage, persistentImage);
installMode(persistentImage, "persist-create");
const createTranscript = runPersistentBoot(
  "BIOS create",
  persistentImage,
);
if (!createTranscript.includes("RWM-X86-X2 CREATE PASS")) {
  throw new Error("first persistent boot did not publish generation one");
}
installMode(persistentImage, "persist-update");
const updateTranscript = runPersistentBoot(
  "BIOS update",
  persistentImage,
);
if (
  !updateTranscript.includes(
    "[worldfs] reboot recovered generation 1 and /persistent: PASS",
  ) ||
  !updateTranscript.includes("RWM-X86-X2 UPDATE PASS")
) {
  throw new Error("second persistent boot did not recover and replace the root");
}
installMode(persistentImage, "persist-recover");
const persistenceVariables = join(
  root,
  "target",
  "rwm-edk2-persistence-vars.fd",
);
copyFileSync(firmware.variables, persistenceVariables);
const recoverTranscript = runPersistentBoot(
  "UEFI recover",
  persistentImage,
  [
    "-drive",
    `if=pflash,format=raw,unit=0,readonly=on,file=${firmware.code}`,
    "-drive",
    `if=pflash,format=raw,unit=1,file=${persistenceVariables}`,
  ],
);
if (
  !recoverTranscript.includes(
    "[worldfs] second reboot recovered generation 2 exactly: PASS",
  ) ||
  !recoverTranscript.includes("RWM-X86-X2 RECOVER PASS")
) {
  throw new Error("third persistent boot did not recover generation two");
}
console.log("[virtio-blk] BIOS publish/update -> UEFI recover: PASS");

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
console.log("RWM-X86-X1 GATE PASS");
console.log("RWM-X86-X2 GATE PASS");
