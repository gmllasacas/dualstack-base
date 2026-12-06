import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const E2E_DIR = path.resolve(__dirname, "..");
const ROOT_DIR = path.resolve(E2E_DIR, "..", "..");
const NEST_DIR = path.join(ROOT_DIR, "api-nest");
const LARAVEL_DIR = path.join(ROOT_DIR, "api-laravel");
const WEB_DIR = path.join(ROOT_DIR, "web");

const IS_WIN = process.platform === "win32";
const NPM_BIN = IS_WIN ? "npm.cmd" : "npm";
const NPX_BIN = IS_WIN ? "npx.cmd" : "npx";

const args = process.argv.slice(2);

function getArgValue(name) {
  const prefix = `--${name}=`;
  const match = args.find((a) => a.startsWith(prefix));
  return match ? match.slice(prefix.length) : undefined;
}

const hasFlag = (name) => args.includes(`--${name}`);

if (hasFlag("help") || hasFlag("h")) {
  console.log(`Usage: node scripts/run-e2e.mjs [options]

Options:
  --backend=nest|laravel|both   Backend(s) to test (default: both)
  --headed                      Run Playwright in headed Chromium mode
  --build                       Force rebuild of api-nest and/or web before starting
  --db=<database>               Target database (default: app_test)
  --no-reset                    Skip wiping/migrating/seeding *_test DB before running
  --reuse-running               Do not fail if port 3000/3001 is already listening (single backend only)
`);
  process.exit(0);
}

const backendMode = getArgValue("backend") || "both";
if (!["nest", "laravel", "both"].includes(backendMode)) {
  console.error(`Invalid --backend value "${backendMode}". Use nest, laravel, or both.`);
  process.exit(1);
}

const headed = hasFlag("headed");
const forceBuild = hasFlag("build");
const targetDb = getArgValue("db") || "app_test";
const skipReset = hasFlag("no-reset");
const reuseRunning = hasFlag("reuse-running");

if (reuseRunning && backendMode === "both") {
  console.error("--reuse-running cannot be used with --backend=both because switching backends requires stopping port 3001.");
  process.exit(1);
}

const managedChildren = [];
let shuttingDown = false;

function killProcessTree(child) {
  if (!child || child.exitCode !== null || !child.pid) return;
  if (IS_WIN) {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
  } else {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      try {
        child.kill("SIGTERM");
      } catch {
        // already exited
      }
    }
  }
}

function cleanupAll() {
  if (shuttingDown) return;
  shuttingDown = true;
  while (managedChildren.length > 0) {
    const child = managedChildren.pop();
    killProcessTree(child);
  }
}

process.on("SIGINT", () => {
  cleanupAll();
  process.exit(130);
});
process.on("SIGTERM", () => {
  cleanupAll();
  process.exit(143);
});
process.on("exit", () => {
  cleanupAll();
});

function isPortListening(port) {
  const tryConnect = (host) =>
    new Promise((resolve) => {
      const socket = net.createConnection({ port, host });
      socket.setTimeout(600);
      socket.once("connect", () => {
        socket.destroy();
        resolve(true);
      });
      socket.once("timeout", () => {
        socket.destroy();
        resolve(false);
      });
      socket.once("error", () => {
        socket.destroy();
        resolve(false);
      });
    });

  return Promise.all([tryConnect("127.0.0.1"), tryConnect("::1")]).then(
    ([v4, v6]) => v4 || v6
  );
}

function runSyncOrThrow(cmd, cmdArgs, cwd, extraEnv = {}) {
  const result = spawnSync(cmd, cmdArgs, {
    cwd,
    env: { ...process.env, ...extraEnv },
    stdio: "inherit",
    shell: IS_WIN && cmd.endsWith(".cmd"),
  });
  if (result.status !== 0) {
    throw new Error(`Command "${cmd} ${cmdArgs.join(" ")}" failed with exit code ${result.status}`);
  }
}

function spawnManaged(label, cmd, cmdArgs, cwd, extraEnv = {}) {
  const child = spawn(cmd, cmdArgs, {
    cwd,
    env: { ...process.env, ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
    detached: !IS_WIN,
    shell: IS_WIN && cmd.endsWith(".cmd"),
    windowsHide: true,
  });

  const prefix = `[${label}]`;
  child.stdout?.on("data", (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line.trim()) console.log(`${prefix} ${line}`);
    }
  });
  child.stderr?.on("data", (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line.trim()) console.error(`${prefix} ${line}`);
    }
  });

  managedChildren.push(child);
  return child;
}

function resolvePhpBinary() {
  const candidates = [];
  if (process.env.PHP_BIN) {
    candidates.push(process.env.PHP_BIN);
  }
  if (IS_WIN) {
    const laragonPhpRoot = "D:\\laragon\\bin\\php";
    if (fs.existsSync(laragonPhpRoot)) {
      const dirs = fs
        .readdirSync(laragonPhpRoot)
        .filter((d) => /^php-8\.[3-9]/.test(d))
        .sort()
        .reverse();
      for (const d of dirs) {
        const exe = path.join(laragonPhpRoot, d, "php.exe");
        if (fs.existsSync(exe)) candidates.push(exe);
      }
    }
  }
  candidates.push("php");

  for (const bin of candidates) {
    const check = spawnSync(
      bin,
      ["-r", "exit(version_compare(PHP_VERSION, '8.3.0', '>=') ? 0 : 1);"],
      { stdio: "ignore", windowsHide: true }
    );
    if (check.status === 0) {
      return bin;
    }
  }

  throw new Error(
    "PHP >= 8.3 is required for api-laravel/. Set PHP_BIN to your PHP 8.3/8.4 executable."
  );
}

async function waitForHttp(url, validate, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = "no response";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (await validate(res)) {
        return;
      }
      lastError = `unexpected status ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url} (${lastError})`);
}

async function waitForBackendHealth(expectedBackend) {
  await waitForHttp("http://127.0.0.1:3001/api/v1/health", async (res) => {
    if (res.status !== 200) return false;
    const json = await res.json().catch(() => null);
    return (
      json?.data?.status === "ok" &&
      json?.data?.backend === expectedBackend &&
      json?.data?.database === "up"
    );
  });
}

async function waitForWebReady() {
  await waitForHttp("http://127.0.0.1:3000/login", async (res) => res.status === 200);
}

async function stopChildAndWaitPortFree(child, port) {
  killProcessTree(child);
  const idx = managedChildren.indexOf(child);
  if (idx >= 0) managedChildren.splice(idx, 1);

  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (!(await isPortListening(port))) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Port ${port} remained in use after stopping process.`);
}

async function ensureWebRunning() {
  const alreadyListening = await isPortListening(3000);
  if (alreadyListening) {
    if (reuseRunning) {
      console.log("[runner] Reusing existing web server on port 3000.");
      await waitForWebReady();
      return null;
    }
    throw new Error(
      "Port 3000 is already in use. Stop the existing frontend server or pass --reuse-running (with single --backend)."
    );
  }

  const nextBuildId = path.join(WEB_DIR, ".next", "BUILD_ID");
  if (forceBuild || !fs.existsSync(nextBuildId)) {
    console.log("[runner] Building Next.js web app...");
    runSyncOrThrow(NPM_BIN, ["run", "build"], WEB_DIR);
  }

  console.log("[runner] Starting Next.js web server on port 3000...");
  const webChild = spawnManaged("web", NPM_BIN, ["run", "start"], WEB_DIR);
  await waitForWebReady();
  return webChild;
}

function ensureNestBuilt() {
  const distMain = path.join(NEST_DIR, "dist", "main.js");
  if (forceBuild || !fs.existsSync(distMain)) {
    console.log("[runner] Building api-nest/...");
    runSyncOrThrow(NPM_BIN, ["run", "build"], NEST_DIR);
  }
}

function prepareTestDatabase() {
  if (reuseRunning || skipReset) {
    return;
  }

  if (!targetDb.endsWith("_test")) {
    console.log(
      `[runner] Target DB "${targetDb}" does not end with "_test"; skipping automatic wipe/seed.`
    );
    return;
  }

  const dbEnv = { DB_DATABASE: targetDb };
  console.log(`[runner] Preparing isolated test database "${targetDb}"...`);

  if (backendMode === "laravel") {
    const phpBin = resolvePhpBinary();
    runSyncOrThrow(phpBin, ["artisan", "db:wipe", "--force"], LARAVEL_DIR, dbEnv);
    runSyncOrThrow(phpBin, ["artisan", "migrate", "--force"], LARAVEL_DIR, dbEnv);
    runSyncOrThrow(phpBin, ["artisan", "db:seed", "--force"], LARAVEL_DIR, dbEnv);
    return;
  }

  ensureNestBuilt();
  runSyncOrThrow(
    "node",
    [
      "--input-type=module",
      "-e",
      "import { AppDataSource } from './dist/database/data-source.js'; await AppDataSource.initialize(); await AppDataSource.dropDatabase(); await AppDataSource.destroy();",
    ],
    NEST_DIR,
    dbEnv
  );
  runSyncOrThrow("node", ["dist/database/migrate.js"], NEST_DIR, dbEnv);
  runSyncOrThrow("node", ["dist/database/seed.js"], NEST_DIR, dbEnv);
}

async function startNestBackend() {
  const alreadyListening = await isPortListening(3001);
  if (alreadyListening) {
    if (reuseRunning) {
      console.log("[runner] Reusing existing NestJS backend on port 3001.");
      await waitForBackendHealth("nest");
      return [];
    }
    throw new Error(
      "Port 3001 is already in use. Stop the existing backend server first."
    );
  }

  ensureNestBuilt();

  const env = { DB_DATABASE: targetDb };
  console.log(`[runner] Starting api-nest/ on port 3001 (DB: ${targetDb})...`);
  const nestChild = spawnManaged("api-nest", "node", ["dist/main"], NEST_DIR, env);
  await waitForBackendHealth("nest");
  return [nestChild];
}

async function startLaravelBackend() {
  const alreadyListening = await isPortListening(3001);
  if (alreadyListening) {
    if (reuseRunning) {
      console.log("[runner] Reusing existing Laravel backend on port 3001.");
      await waitForBackendHealth("laravel");
      return [];
    }
    throw new Error(
      "Port 3001 is already in use. Stop the existing backend server first."
    );
  }

  const phpBin = resolvePhpBinary();
  const env = { DB_DATABASE: targetDb };

  console.log(`[runner] Starting api-laravel/ on port 3001 (DB: ${targetDb}, ${phpBin})...`);
  const apiChild = spawnManaged(
    "api-laravel",
    phpBin,
    ["artisan", "serve", "--host=127.0.0.1", "--port=3001"],
    LARAVEL_DIR,
    env
  );
  const workerChild = spawnManaged(
    "laravel-queue",
    phpBin,
    ["artisan", "queue:work", "redis", "--sleep=1", "--tries=1"],
    LARAVEL_DIR,
    env
  );

  await waitForBackendHealth("laravel");
  return [apiChild, workerChild];
}

function runPlaywright(label) {
  console.log(`\n=== Running Playwright E2E suite against ${label} ===\n`);
  const pwArgs = ["playwright", "test"];
  if (headed) pwArgs.push("--headed");
  runSyncOrThrow(NPX_BIN, pwArgs, E2E_DIR);
}

async function main() {
  try {
    prepareTestDatabase();
    await ensureWebRunning();

    if (backendMode === "nest" || backendMode === "both") {
      const nestProcs = await startNestBackend();
      try {
        runPlaywright("api-nest");
      } finally {
        for (const p of nestProcs) {
          await stopChildAndWaitPortFree(p, 3001);
        }
      }
    }

    if (backendMode === "laravel" || backendMode === "both") {
      const laravelProcs = await startLaravelBackend();
      try {
        runPlaywright("api-laravel");
      } finally {
        for (const p of laravelProcs) {
          killProcessTree(p);
        }
      }
    }

    console.log(`\n[runner] E2E parity run (${backendMode}) completed successfully.`);
  } finally {
    cleanupAll();
  }
}

main().catch((err) => {
  console.error(`\n[runner] ERROR: ${err instanceof Error ? err.message : String(err)}`);
  cleanupAll();
  process.exit(1);
});
