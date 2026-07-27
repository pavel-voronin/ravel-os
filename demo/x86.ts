import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const mode = process.argv[2] ?? "bios";
if (mode !== "bios" && mode !== "uefi") {
  throw new Error("usage: npm run demo:x86 -- [bios|uefi]");
}

const image = join(root, "dist", "x86_64", "rwm-x86_64.img");
if (!existsSync(image)) {
  const build = spawnSync(
    process.execPath,
    ["--experimental-strip-types", "platform/x86_64/build-image.ts"],
    { cwd: root, stdio: "inherit" },
  );
  if (build.error) throw build.error;
  if (build.status !== 0) {
    throw new Error(`x86 image build failed with exit code ${build.status ?? 1}`);
  }
}

const argumentsForQemu = [
  "-machine",
  "q35",
  "-m",
  "128M",
  "-drive",
  `if=none,id=rwm,file=${image},format=raw,cache=writeback`,
  "-device",
  "virtio-blk-pci,drive=rwm,disable-modern=on",
  "-netdev",
  "user,id=rwmnet,restrict=on",
  "-device",
  "virtio-net-pci,netdev=rwmnet,disable-modern=on,mac=52:54:00:12:34:56",
  "-serial",
  "stdio",
  "-no-reboot",
];

if (mode === "uefi") {
  const candidates = [
    [
      "/opt/homebrew/share/qemu/edk2-x86_64-code.fd",
      "/opt/homebrew/share/qemu/edk2-i386-vars.fd",
    ],
    [
      "/usr/local/share/qemu/edk2-x86_64-code.fd",
      "/usr/local/share/qemu/edk2-i386-vars.fd",
    ],
    ["/usr/share/OVMF/OVMF_CODE.fd", "/usr/share/OVMF/OVMF_VARS.fd"],
    [
      "/usr/share/edk2/x64/OVMF_CODE.fd",
      "/usr/share/edk2/x64/OVMF_VARS.fd",
    ],
  ] as const;
  const configured =
    process.env.RWM_UEFI_CODE !== undefined &&
    process.env.RWM_UEFI_VARS !== undefined
      ? ([process.env.RWM_UEFI_CODE, process.env.RWM_UEFI_VARS] as const)
      : undefined;
  const firmware =
    configured ??
    candidates.find(
      ([code, variables]) => existsSync(code) && existsSync(variables),
    );
  if (
    firmware === undefined ||
    !existsSync(firmware[0]) ||
    !existsSync(firmware[1])
  ) {
    throw new Error(
      "UEFI firmware not found; set RWM_UEFI_CODE and RWM_UEFI_VARS",
    );
  }
  const writableVariables = join(root, "target", "rwm-demo-edk2-vars.fd");
  copyFileSync(firmware[1], writableVariables);
  argumentsForQemu.splice(
    4,
    0,
    "-drive",
    `if=pflash,format=raw,unit=0,readonly=on,file=${firmware[0]}`,
    "-drive",
    `if=pflash,format=raw,unit=1,file=${writableVariables}`,
  );
}

console.log();
console.log(`Launching the ${mode.toUpperCase()} graphical boot demo.`);
console.log("The colored screen is drawn by the freestanding kernel.");
console.log("WorldFS sync writes this generated image; npm run x86:image resets it.");
console.log("Close the QEMU window or press Ctrl-C here to stop it.");
console.log();

const qemu = spawnSync("qemu-system-x86_64", argumentsForQemu, {
  cwd: root,
  stdio: "inherit",
});
if (qemu.error) throw qemu.error;
if (qemu.status !== 0 && qemu.signal === null) {
  throw new Error(`QEMU exited with status ${qemu.status ?? 1}`);
}
