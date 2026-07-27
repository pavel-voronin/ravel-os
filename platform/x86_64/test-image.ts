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
import { createSocket, type Socket } from "node:dgram";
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
    "n",
    "e",
    "t",
    "ret",
    "n",
    "e",
    "t",
    "spc",
    "r",
    "e",
    "a",
    "d",
    "o",
    "n",
    "l",
    "y",
    "ret",
    "n",
    "e",
    "t",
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
      "-netdev",
      "user,id=interactive_net,restrict=on",
      "-device",
      "virtio-net-pci,netdev=interactive_net,disable-modern=on,mac=52:54:00:12:34:56",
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

const networkGuestMac = Buffer.from([0x52, 0x54, 0x00, 0x12, 0x34, 0x56]);
const networkHarnessMac = Buffer.from([0x52, 0x54, 0x00, 0xab, 0xcd, 0xef]);
const networkGuestIp = Buffer.from([10, 0, 2, 15]);
const networkHarnessIp = Buffer.from([10, 0, 2, 2]);
const networkSourcePort = 55_000;

function internetChecksum(bytes: Buffer): number {
  let sum = 0;
  for (let index = 0; index < bytes.length; index += 2) {
    sum +=
      bytes[index]! * 256 +
      (index + 1 < bytes.length ? bytes[index + 1]! : 0);
  }
  while (sum > 0xffff) {
    sum = (sum & 0xffff) + Math.floor(sum / 0x1_0000);
  }
  return (~sum) & 0xffff;
}

function udpEthernetRequest(destinationPort: number): Buffer {
  const payload = Buffer.from("hello-rwm");
  const ipBytes = 20;
  const udpBytes = 8;
  const ipTotal = ipBytes + udpBytes + payload.length;
  const frame = Buffer.alloc(Math.max(60, 14 + ipTotal));
  networkGuestMac.copy(frame, 0);
  networkHarnessMac.copy(frame, 6);
  frame.writeUInt16BE(0x0800, 12);
  const ip = 14;
  frame[ip] = 0x45;
  frame.writeUInt16BE(ipTotal, ip + 2);
  frame.writeUInt16BE(1, ip + 4);
  frame[ip + 8] = 64;
  frame[ip + 9] = 17;
  networkHarnessIp.copy(frame, ip + 12);
  networkGuestIp.copy(frame, ip + 16);
  frame.writeUInt16BE(internetChecksum(frame.subarray(ip, ip + ipBytes)), ip + 10);
  const udp = ip + ipBytes;
  frame.writeUInt16BE(networkSourcePort, udp);
  frame.writeUInt16BE(destinationPort, udp + 2);
  frame.writeUInt16BE(udpBytes + payload.length, udp + 4);
  payload.copy(frame, udp + udpBytes);
  return frame;
}

function authorizedReplyPayload(frame: Buffer): string | undefined {
  if (frame.length < 42) return undefined;
  if (
    !frame.subarray(0, 6).equals(networkHarnessMac) ||
    !frame.subarray(6, 12).equals(networkGuestMac) ||
    frame.readUInt16BE(12) !== 0x0800
  ) {
    return undefined;
  }
  const ip = 14;
  if (
    frame[ip] !== 0x45 ||
    frame[ip + 9] !== 17 ||
    !frame.subarray(ip + 12, ip + 16).equals(networkGuestIp) ||
    !frame.subarray(ip + 16, ip + 20).equals(networkHarnessIp) ||
    internetChecksum(frame.subarray(ip, ip + 20)) !== 0
  ) {
    return undefined;
  }
  const total = frame.readUInt16BE(ip + 2);
  const udp = ip + 20;
  const udpLength = frame.readUInt16BE(udp + 4);
  if (
    total !== 20 + udpLength ||
    udpLength < 8 ||
    frame.length < udp + udpLength ||
    frame.readUInt16BE(udp) !== 4040 ||
    frame.readUInt16BE(udp + 2) !== networkSourcePort
  ) {
    return undefined;
  }
  return frame.subarray(udp + 8, udp + udpLength).toString("utf8");
}

async function expectNoEthernetReply(
  socket: Socket,
  guestBackendPort: number,
): Promise<void> {
  let received = false;
  const receive = () => {
    received = true;
  };
  socket.on("message", receive);
  socket.send(
    udpEthernetRequest(4041),
    guestBackendPort,
    "127.0.0.1",
  );
  await delay(500);
  socket.off("message", receive);
  if (received) {
    throw new Error("unauthorized UDP endpoint produced an Ethernet reply");
  }
}

async function requestEthernetReply(
  socket: Socket,
  guestBackendPort: number,
): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const request = udpEthernetRequest(4040);
    const resend = setInterval(() => {
      socket.send(request, guestBackendPort, "127.0.0.1");
    }, 150);
    const timeout = setTimeout(() => {
      clearInterval(resend);
      reject(new Error("authorized UDP request timed out"));
    }, 8_000);
    const receive = (message: Buffer) => {
      const payload = authorizedReplyPayload(message);
      if (payload === undefined) return;
      clearInterval(resend);
      clearTimeout(timeout);
      socket.off("message", receive);
      resolve(payload);
    };
    socket.on("message", receive);
    socket.send(request, guestBackendPort, "127.0.0.1");
  });
}

async function runNetworkBoot(
  networkImage: string,
  boot: number,
  guestBackendPort: number,
  harnessBackendPort: number,
): Promise<string> {
  const packetCapture = join(
    root,
    "target",
    `rwm-x86-network-boot${boot}.pcap`,
  );
  rmSync(packetCapture, { force: true });
  const hostNetwork = createSocket("udp4");
  await new Promise<void>((resolve, reject) => {
    hostNetwork.once("error", reject);
    hostNetwork.bind(harnessBackendPort, "127.0.0.1", resolve);
  });
  const child = spawn(
    "qemu-system-x86_64",
    [
      "-machine",
      "q35",
      "-m",
      "128M",
      "-drive",
      `if=none,id=rwm,file=${networkImage},format=raw,cache=writeback`,
      "-device",
      "virtio-blk-pci,drive=rwm,disable-modern=on",
      "-netdev",
      `dgram,id=rwmnet,local.type=inet,local.host=127.0.0.1,local.port=${guestBackendPort},remote.type=inet,remote.host=127.0.0.1,remote.port=${harnessBackendPort}`,
      "-device",
      "virtio-net-pci,netdev=rwmnet,disable-modern=on,mac=52:54:00:12:34:56",
      "-object",
      `filter-dump,id=rwmcapture,netdev=rwmnet,file=${packetCapture}`,
      "-serial",
      "stdio",
      "-display",
      "none",
      "-no-reboot",
      "-device",
      "isa-debug-exit,iobase=0xf4,iosize=0x04",
    ],
    { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
  );

  return await new Promise<string>((resolve, reject) => {
    let transcript = "";
    let probing = false;
    let reply = "";
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`virtio-net test timed out\n${transcript}`));
    }, 20_000);
    const receive = (chunk: Buffer) => {
      transcript += chunk.toString("utf8");
      if (!probing && transcript.includes("RWM-X86-X3 READY")) {
        probing = true;
        void (async () => {
          await expectNoEthernetReply(hostNetwork, guestBackendPort);
          reply = await requestEthernetReply(hostNetwork, guestBackendPort);
          for (
            let attempt = 0;
            attempt < 100 && !transcript.includes("RWM-X86-X3 PASS");
            attempt += 1
          ) {
            await delay(20);
          }
          if (!transcript.includes("RWM-X86-X3 PASS")) {
            throw new Error("kernel reply arrived without the X3 success marker");
          }
          child.kill("SIGTERM");
        })().catch((error: unknown) => {
          child.kill("SIGKILL");
          reject(error);
        });
      }
    };
    child.stdout.on("data", receive);
    child.stderr.on("data", receive);
    child.once("error", (error) => {
      clearTimeout(timeout);
      hostNetwork.close();
      reject(error);
    });
    child.once("close", (status, signal) => {
      clearTimeout(timeout);
      hostNetwork.close();
      if (
        status !== 0 ||
        signal !== null ||
        reply !== "RWM-X3 authorized durable reply"
      ) {
        reject(
          new Error(
            `virtio-net boot exited with ${status ?? signal}; reply=${JSON.stringify(reply)}\n${transcript}`,
          ),
        );
        return;
      }
      resolve(transcript);
    });
  });
}

async function runNetworkTest(): Promise<string> {
  const networkImage = join(root, "target", "rwm-x86-network.img");
  copyFileSync(releaseImage, networkImage);
  installMode(networkImage, "nettest");
  const first = await runNetworkBoot(networkImage, 1, 4050, 4051);
  const second = await runNetworkBoot(networkImage, 2, 4052, 4053);
  return `${first}\n${second}`;
}

function assertNetworkTranscript(networkTranscript: string): void {
  for (const line of [
    "[network] endpoint capability receive=true send=true at 10.0.2.15:4040",
    "[network] recorded observation 1",
    "[network] DispatchStarted 1 durable in WorldFS publication 1",
    "[network] recorded observation 2",
    "[network] DispatchStarted 2 durable in WorldFS publication 2",
    "[network] authorized UDP response transmitted: PASS",
    "RWM-X86-X3 PASS",
  ]) {
    if (!networkTranscript.includes(line)) {
      throw new Error(`virtio-net transcript is missing "${line}"`);
    }
  }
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

if (process.env.RWM_X86_NETWORK_DEMO === "1") {
  console.log("RWM X3 network demonstration");
  console.log("============================");
  console.log("[host] first send to undelegated UDP port 4041; expect silence");
  console.log("[host] then send exact request to delegated UDP port 4040");
  const networkTranscript = await runNetworkTest();
  assertNetworkTranscript(networkTranscript);
  console.log("[guest] packet became observation 1");
  console.log("[guest] DispatchStarted became durable before virtio-net TX");
  console.log('[host] received "RWM-X3 authorized durable reply"');
  console.log("[reboot] recovered frontier 1, then used observation/dispatch 2");
  console.log("[reboot] second DispatchStarted became WorldFS publication 2");
  console.log("[negative] undelegated port produced no Ethernet reply");
  console.log();
  console.log("RWM-X86-X3 NETWORK DEMO PASS");
  process.exit(0);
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
  "network 10.0.2.15:4040 receive=true send=true frontier=0",
  "network endpoint attenuated to receive-only; send cannot be regained",
  "network 10.0.2.15:4040 receive=true send=false frontier=0",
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
  !uefiIrqTranscript.includes(
    "network 10.0.2.15:4040 receive=true send=true frontier=0",
  ) ||
  !uefiIrqTranscript.includes(
    "network endpoint attenuated to receive-only; send cannot be regained",
  ) ||
  !uefiIrqTranscript.includes(
    "network 10.0.2.15:4040 receive=true send=false frontier=0",
  ) ||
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

const networkTranscript = await runNetworkTest();
assertNetworkTranscript(networkTranscript);
console.log(
  "[virtio-net] denied port + two-boot durable UDP/frontier round-trip: PASS",
);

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
console.log("RWM-X86-X3 GATE PASS");
