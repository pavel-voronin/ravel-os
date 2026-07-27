import { spawnSync } from "node:child_process";

const root = process.cwd();

console.log();
console.log("Building the same flashable image used by the graphical demo.");
console.log(
  "Then a local, isolated Ethernet link will connect the host harness to the booted kernel.",
);
console.log();

const build = spawnSync("npm", ["run", "x86:image"], {
  cwd: root,
  stdio: "inherit",
});
if (build.error) throw build.error;
if (build.status !== 0) {
  throw new Error(`x86 image build failed with exit code ${build.status ?? 1}`);
}

const demonstration = spawnSync(
  process.execPath,
  ["--experimental-strip-types", "platform/x86_64/test-image.ts"],
  {
    cwd: root,
    env: { ...process.env, RWM_X86_NETWORK_DEMO: "1" },
    stdio: "inherit",
  },
);
if (demonstration.error) throw demonstration.error;
if (demonstration.status !== 0) {
  throw new Error(
    `x86 network demonstration failed with exit code ${demonstration.status ?? 1}`,
  );
}

console.log();
console.log("What this showed:");
console.log("- the neighboring UDP port had no authority and stayed silent;");
console.log("- the allowed packet crossed the real emulated virtio-net device;");
console.log("- the kernel persisted DispatchStarted to WorldFS before sending;");
console.log("- the host received and validated the kernel's Ethernet/IP/UDP reply.");
console.log("- a second VM boot recovered frontier 1 and continued with frontier 2.");
