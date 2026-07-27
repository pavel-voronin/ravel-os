#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const kernel = join(root, "world-kernel-riscv64.elf");
const disk = join(root, "rwm-world-disk.img");
const webRoot = join(root, "web");

function boot() {
  const result = spawnSync(
    "qemu-system-riscv64",
    [
      "-machine",
      "virt",
      "-global",
      "virtio-mmio.force-legacy=false",
      "-cpu",
      "rv64",
      "-smp",
      "1",
      "-m",
      "128M",
      "-nographic",
      "-monitor",
      "none",
      "-bios",
      "none",
      "-device",
      `loader,file=${kernel},cpu-num=0`,
      "-drive",
      `file=${disk},if=none,format=raw,cache=writeback,id=rwm`,
      "-device",
      "virtio-blk-device,drive=rwm",
      "-no-reboot",
    ],
    {
      encoding: "utf8",
      timeout: 10_000,
      env: { ...process.env, NO_COLOR: "1" },
    },
  );
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.signal !== null || result.status !== 0 || result.stderr !== "") {
    throw new Error("QEMU did not complete the declared kernel contract");
  }
  return result.stdout.replaceAll("\r\n", "\n");
}

function tour() {
  writeFileSync(disk, Buffer.alloc(1024 * 1024));
  const expectations = [
    [
      "[snapshot] immutable generation 0 recorded complete world state 42",
      "RWM-M6 BOOT1 PASS",
    ],
    [
      "[recovery] generation 1 restored state 42 and branch A's frontier claim",
      "[dispatch] generation 2 flushed before the simulated adapter call",
      "RWM-M6 PASS",
    ],
    [
      "[recovery] generation 3 restored the terminal ambiguous outcome",
      "[ambiguity] automatic retry remains forbidden after another reboot",
      "RWM-M6 PASS",
    ],
  ];
  console.log("Reversible World Machine — guided kernel tour");
  console.log("One disk, three independent virtual machines.\n");
  for (let index = 0; index < expectations.length; index += 1) {
    console.log(`--- Boot ${index + 1} of 3 ---`);
    const transcript = boot();
    for (const line of expectations[index]) {
      if (!transcript.includes(line)) {
        throw new Error(`boot ${index + 1} omitted required evidence: ${line}`);
      }
    }
  }
  console.log("\nTour result: PASS");
  console.log("Boot 1 made reversible state durable and chose one frontier owner.");
  console.log("Boot 2 recovered before crossing the simulated external boundary.");
  console.log("Boot 3 recovered uncertainty and refused to invent a safe retry.");
  console.log("Run `node demo.mjs web` for the interactive WASM laboratory.");
}

function serveWeb() {
  const routes = new Map([
    ["/", join(webRoot, "index.html")],
    ["/index.html", join(webRoot, "index.html")],
    ["/styles.css", join(webRoot, "styles.css")],
    ["/app.js", join(webRoot, "app.js")],
    ["/world_wasm.wasm", join(webRoot, "world_wasm.wasm")],
  ]);
  const contentTypes = new Map([
    [".html", "text/html; charset=utf-8"],
    [".css", "text/css; charset=utf-8"],
    [".js", "text/javascript; charset=utf-8"],
    [".wasm", "application/wasm"],
  ]);
  const configuredPort = process.env.RWM_DEMO_PORT;
  const port =
    configuredPort === undefined ? 0 : Number.parseInt(configuredPort, 10);
  if (
    !Number.isSafeInteger(port) ||
    port < 0 ||
    port > 65535 ||
    (configuredPort !== undefined && port === 0)
  ) {
    throw new Error("RWM_DEMO_PORT must be an integer between 1 and 65535");
  }
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    const file = routes.get(pathname);
    if (!file) {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      response.end("Not found\n");
      return;
    }
    response.writeHead(200, {
      "cache-control": "no-store",
      "content-type": contentTypes.get(extname(file)) ?? "application/octet-stream",
    });
    createReadStream(file).pipe(response);
  });
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("browser demo did not expose a TCP address");
    }
    console.log(`M7 browser demo: http://127.0.0.1:${address.port}`);
    console.log("Press Ctrl+C to stop.");
  });
}

function usage() {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  console.log(readme);
}

const command = process.argv[2] ?? "help";
if (command === "tour") {
  tour();
} else if (command === "kernel") {
  boot();
} else if (command === "web") {
  serveWeb();
} else if (command === "help" || command === "--help" || command === "-h") {
  usage();
} else {
  console.error(`Unknown command: ${command}`);
  usage();
  process.exitCode = 1;
}
