// Starts the localhost hub (real router, in-memory store) and `vite preview` of the
// built app, runs e2e/notify.e2e.cjs, then stops both. Exit code = test result.
const { spawn, spawnSync } = require("node:child_process");
const http = require("node:http");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const HUB_PORT = 5412;
const APP_PORT = 5411;
const children = [];

function start(args) {
  const child = spawn(process.execPath, args, { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
  children.push(child);
  return child;
}
function stopAll() {
  for (const c of children) {
    if (c.exitCode === null && c.pid) spawnSync("taskkill", ["/T", "/F", "/PID", String(c.pid)], { stdio: "ignore" });
  }
}
function waitFor(port, tries = 60) {
  return new Promise((resolve, reject) => {
    const attempt = (n) => {
      const req = http.get({ host: "127.0.0.1", port, path: "/" }, (res) => { res.resume(); resolve(); });
      req.on("error", () => (n <= 0 ? reject(new Error(`port ${port} never came up`)) : setTimeout(() => attempt(n - 1), 500)));
    };
    attempt(tries);
  });
}

(async () => {
  let code = 1;
  try {
    const build = spawnSync("npm run build:share", { cwd: root, shell: true, stdio: "inherit" });
    if (build.status !== 0) throw new Error("build:share failed");
    start([path.join(root, "node_modules/vite-node/vite-node.mjs"), "e2e/local-hub.mts"]);
    start([path.join(root, "node_modules/vite/bin/vite.js"), "preview", "--port", String(APP_PORT), "--strictPort", "--host", "127.0.0.1"]);
    await waitFor(HUB_PORT);
    await waitFor(APP_PORT);
    const test = spawnSync(process.execPath, [path.join(__dirname, "notify.e2e.cjs")], { cwd: root, stdio: "inherit" });
    code = test.status ?? 1;
  } catch (error) {
    console.error(String(error && error.message ? error.message : error));
  } finally {
    stopAll();
  }
  process.exit(code);
})();
