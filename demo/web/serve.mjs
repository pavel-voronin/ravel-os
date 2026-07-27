import { spawnSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { access } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));
const webRoot = fileURLToPath(new URL(".", import.meta.url));
const wasmPath = join(
  repositoryRoot,
  "target",
  "wasm32-unknown-unknown",
  "release",
  "world_wasm.wasm",
);

const build = spawnSync(
  "cargo",
  [
    "build",
    "--locked",
    "-p",
    "world-wasm",
    "--target",
    "wasm32-unknown-unknown",
    "--release",
  ],
  {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: "inherit",
  },
);
if (build.status !== 0) {
  process.exit(build.status ?? 1);
}
await access(wasmPath);

const routes = new Map([
  ["/", join(webRoot, "index.html")],
  ["/index.html", join(webRoot, "index.html")],
  ["/styles.css", join(webRoot, "styles.css")],
  ["/app.js", join(webRoot, "app.js")],
  ["/world_wasm.wasm", wasmPath],
]);
const contentTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".wasm", "application/wasm"],
]);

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

const configuredPort = process.env.RWM_DEMO_PORT;
const requestedPort =
  configuredPort === undefined ? 0 : Number.parseInt(configuredPort, 10);
if (
  !Number.isSafeInteger(requestedPort) ||
  requestedPort < 0 ||
  requestedPort > 65535 ||
  (configuredPort !== undefined && requestedPort === 0)
) {
  throw new Error("RWM_DEMO_PORT must be an integer between 1 and 65535");
}

server.listen(requestedPort, "127.0.0.1", () => {
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("Demo server did not expose a TCP address");
  }
  console.log();
  console.log("M7 browser demo is ready:");
  console.log(`  http://127.0.0.1:${address.port}`);
  console.log();
  console.log("Press Ctrl+C to stop.");
});
