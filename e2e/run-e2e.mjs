import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(ROOT_DIR, "dist");
const TSC_BIN = path.join(ROOT_DIR, "node_modules", "typescript", "bin", "tsc");

// Strictly allowlist non-API-key test auth variables when running live against local Docker stack.
const LIVE_AUTH_ENV_ALLOWLIST = new Set([
  "HUST_POWER_STAFF_PASSWORD",
  "HUST_POWER_ADMIN_PASSWORD",
  "HUST_POWER_STUDENT_PASSWORD",
  "E2E_STAFF_PASSWORD",
  "E2E_ADMIN_PASSWORD",
  "E2E_STUDENT_PASSWORD",
  "HUST_POWER_STAFF_USERNAME",
  "HUST_POWER_ADMIN_USERNAME",
  "HUST_POWER_STUDENT_USERNAME",
  "HUST_POWER_STUDENT_CODE",
  "E2E_STAFF_USERNAME",
  "E2E_ADMIN_USERNAME",
  "E2E_STUDENT_USERNAME",
]);

function parseDotEnvValue(rawRemainder) {
  const trimmedStart = rawRemainder.trimStart();
  if (trimmedStart.length === 0) {
    return "";
  }

  if (trimmedStart.startsWith('"')) {
    let out = "";
    for (let i = 1; i < trimmedStart.length; i += 1) {
      const ch = trimmedStart[i];
      if (ch === "\\") {
        const next = trimmedStart[i + 1];
        if (next === undefined) {
          break;
        }
        if (next === "n") {
          out += "\n";
        } else if (next === "r") {
          out += "\r";
        } else if (next === "t") {
          out += "\t";
        } else {
          out += next;
        }
        i += 1;
        continue;
      }
      if (ch === '"') {
        return out;
      }
      out += ch;
    }
    return out;
  }

  if (trimmedStart.startsWith("'")) {
    const closeIdx = trimmedStart.indexOf("'", 1);
    if (closeIdx !== -1) {
      return trimmedStart.slice(1, closeIdx);
    }
    return trimmedStart.slice(1).trim();
  }

  // Strip inline comments only at value start or after whitespace so passwords containing '#' stay intact.
  const commentIdx = trimmedStart.search(/(?:^|\s)#/);
  const withoutComment = commentIdx >= 0 ? trimmedStart.slice(0, commentIdx) : trimmedStart;
  return withoutComment.trim();
}

function loadLiveAuthEnvFromDotEnv() {
  const dotEnvPath = path.resolve(ROOT_DIR, "..", ".env");
  if (!existsSync(dotEnvPath)) {
    return;
  }

  let content;
  try {
    content = readFileSync(dotEnvPath, "utf8");
  } catch {
    return;
  }

  const parsed = new Map();
  const normalized = content.replace(/^\uFEFF/, "");
  for (const rawLine of normalized.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) {
      continue;
    }
    const key = match[1];
    if (!LIVE_AUTH_ENV_ALLOWLIST.has(key)) {
      continue;
    }
    const value = parseDotEnvValue(match[2] ?? "");
    if (value.trim().length === 0) {
      parsed.delete(key);
    } else {
      parsed.set(key, value);
    }
  }

  for (const [key, value] of parsed.entries()) {
    const existing = process.env[key];
    if (existing === undefined || existing.trim().length === 0) {
      process.env[key] = value;
    }
  }
}

function parseArgs(argv) {
  const options = {
    tier: "all",
    mock: false,
    dryRun: false,
    smoke: false,
    reportSummary: false,
  };

  for (const arg of argv) {
    if (arg === "--mock") {
      options.mock = true;
    } else if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--smoke") {
      options.smoke = true;
    } else if (arg === "--report-summary") {
      options.reportSummary = true;
    } else if (arg.startsWith("--tier=")) {
      const value = arg.slice("--tier=".length);
      if (
        value !== "all" &&
        value !== "1" &&
        value !== "2" &&
        value !== "3" &&
        value !== "4" &&
        value !== "5"
      ) {
        console.error(`Invalid --tier value: ${value}. Expected all|1|2|3|4|5.`);
        process.exit(2);
      }
      options.tier = value;
    } else {
      console.error(`Unknown CLI flag: ${arg}`);
      process.exit(2);
    }
  }

  return options;
}

function cleanCompile() {
  rmSync(DIST_DIR, { recursive: true, force: true });
  const result = spawnSync(process.execPath, [TSC_BIN, "-p", "tsconfig.json"], {
    cwd: ROOT_DIR,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function walkTestFiles(dir) {
  if (!existsSync(dir)) {
    return [];
  }
  const entries = readdirSync(dir, { withFileTypes: true });
  const collected = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collected.push(...walkTestFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".test.js")) {
      collected.push(fullPath);
    }
  }
  return collected;
}

function discoverTestFiles(options) {
  const allCompiled = walkTestFiles(DIST_DIR).map((absPath) => ({
    absPath,
    relPosix: path.relative(DIST_DIR, absPath).split(path.sep).join("/"),
  }));

  let selected;
  if (options.smoke) {
    selected = allCompiled.filter((item) => item.relPosix === "infra-smoke.test.js");
  } else if (options.tier === "all") {
    selected = allCompiled;
  } else {
    const tierFolderPrefix = `tests/tier${options.tier}/`;
    const tierFlatPrefix = `tier${options.tier}-`;
    selected = allCompiled.filter(
      (item) =>
        item.relPosix.startsWith(tierFolderPrefix) || item.relPosix.startsWith(tierFlatPrefix),
    );
  }

  selected.sort((a, b) => a.relPosix.localeCompare(b.relPosix));
  return selected;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  cleanCompile();

  const discovered = discoverTestFiles(options);
  if (discovered.length === 0) {
    console.error(
      `No compiled test files found for selection (smoke=${String(options.smoke)}, tier=${options.tier}).`,
    );
    process.exit(1);
  }

  const resolvedBaseUrl = options.mock
    ? "http://127.0.0.1:<ephemeral>"
    : process.env["E2E_BASE_URL"] || "http://localhost:3000";
  const resolvedApiUrl = options.mock
    ? "http://127.0.0.1:<ephemeral>"
    : process.env["E2E_API_URL"] ||
      process.env["E2E_DIRECT_BACKEND_URL"] ||
      "http://localhost:8080";
  const resolvedAiUrl = options.mock
    ? "http://127.0.0.1:<ephemeral>"
    : process.env["E2E_AI_URL"] || "http://localhost:8000";

  if (options.dryRun) {
    console.log("Hust Power E2E Runner (DRY RUN)");
    console.log(`Mode: ${options.mock ? "mock" : "live"}`);
    console.log(`Tier: ${options.smoke ? "smoke" : options.tier}`);
    console.log(`Target Base URL: ${resolvedBaseUrl}`);
    console.log(`Target API URL: ${resolvedApiUrl}`);
    console.log(`Target AI URL: ${resolvedAiUrl}`);
    console.log(`Discovered test files (${discovered.length}):`);
    for (const item of discovered) {
      console.log(`  - ${item.relPosix}`);
    }
    process.exit(0);
  }

  const configMod = await import(pathToFileURL(path.join(DIST_DIR, "config.js")).href);

  let mockServer = null;
  if (options.mock) {
    process.env["E2E_MOCK_MODE"] = "1";
    const defaultTestPassword = configMod.resolveDefaultTestPassword();
    if (!process.env["E2E_STAFF_USERNAME"]) {
      process.env["E2E_STAFF_USERNAME"] = "staff_d9";
    }
    if (!process.env["E2E_STAFF_PASSWORD"]) {
      process.env["E2E_STAFF_PASSWORD"] =
        process.env["HUST_POWER_STAFF_PASSWORD"]?.trim() || defaultTestPassword;
    }
    if (!process.env["E2E_ADMIN_USERNAME"]) {
      process.env["E2E_ADMIN_USERNAME"] = "admin_hust";
    }
    if (!process.env["E2E_ADMIN_PASSWORD"]) {
      process.env["E2E_ADMIN_PASSWORD"] =
        process.env["HUST_POWER_ADMIN_PASSWORD"]?.trim() || defaultTestPassword;
    }
    if (!process.env["E2E_STUDENT_USERNAME"]) {
      process.env["E2E_STUDENT_USERNAME"] = "20235768";
    }
    if (!process.env["E2E_STUDENT_PASSWORD"]) {
      process.env["E2E_STUDENT_PASSWORD"] =
        process.env["HUST_POWER_STUDENT_PASSWORD"]?.trim() || defaultTestPassword;
    }
    const mockModule = await import(pathToFileURL(path.join(DIST_DIR, "mock-server.js")).href);
    mockServer = await mockModule.startMockServer();
    process.env["E2E_BASE_URL"] = mockServer.url;
    process.env["E2E_API_URL"] = mockServer.url;
    process.env["E2E_AI_URL"] = mockServer.url;
  } else if (!options.smoke) {
    loadLiveAuthEnvFromDotEnv();
  }

  // Pre-mint one shared staff token and one shared admin token for helper reuse
  // so 28 test files do not exhaust the 120 req/60s AUTH rate-limit bucket on setup logins.
  if (!options.smoke) {
    try {
    const clientMod = await import(pathToFileURL(path.join(DIST_DIR, "client.js")).href);
    const cfg = configMod.loadConfig();
    const bootstrapClient = new clientMod.HttpClient(cfg);
    if (cfg.staffUsername && cfg.staffPassword) {
      const staffRes = await bootstrapClient.staffLogin({
        username: cfg.staffUsername,
        password: cfg.staffPassword,
      });
      if (staffRes.status === 200 && staffRes.json?.token) {
        process.env["E2E_SHARED_STAFF_TOKEN"] = staffRes.json.token;
        process.env["E2E_SHARED_TOKEN_API_URL"] = cfg.apiUrl;
      }
    }
    if (cfg.adminUsername && cfg.adminPassword) {
      const adminRes = await bootstrapClient.login({
        username: cfg.adminUsername,
        password: cfg.adminPassword,
      });
      if (adminRes.status === 200 && adminRes.json?.token) {
        process.env["E2E_SHARED_ADMIN_TOKEN"] = adminRes.json.token;
        process.env["E2E_SHARED_TOKEN_API_URL"] = cfg.apiUrl;
      }
    }
    const sharedSlots = [
      ["RO", "20239990"],
      ["A1", "20239991"],
      ["B1", "20239992"],
      ["A2", "20239993"],
      ["B2", "20239994"],
    ];
    const sharedPass = cfg.studentPassword || process.env["HUST_POWER_STUDENT_PASSWORD"] || "Hust@2026";
    for (const [slot, code] of sharedSlots) {
      const stuRes = await bootstrapClient.register({
        username: code,
        studentCode: code,
        displayName: `E2E Shared ${slot}`,
        email: `${code}@sis.hust.edu.vn`,
        password: sharedPass,
      });
      if (stuRes.status === 201 && stuRes.json?.sandboxPreviewToken) {
        await bootstrapClient.verifyEmail({ token: stuRes.json.sandboxPreviewToken });
      }
      let loginRes = await bootstrapClient.login({ username: code, password: sharedPass });
      if (
        loginRes.status === 403 &&
        loginRes.problem?.code === "EMAIL_NOT_VERIFIED"
      ) {
        const resendRes = await bootstrapClient.resendVerification({ identifier: code });
        if (resendRes.status === 200 && resendRes.json?.sandboxPreviewToken) {
          await bootstrapClient.verifyEmail({ token: resendRes.json.sandboxPreviewToken });
          loginRes = await bootstrapClient.login({ username: code, password: sharedPass });
        }
      }
      if (loginRes.status === 200) {
        const tok = loginRes.json?.token;
        if (tok) {
          process.env[`E2E_SHARED_STU_${slot}_TOKEN`] = tok;
          process.env[`E2E_SHARED_STU_${slot}_CODE`] = code;
          if (slot === "RO") {
            process.env["E2E_SHARED_RO_STUDENT_TOKEN"] = tok;
          }
          process.env["E2E_SHARED_TOKEN_API_URL"] = cfg.apiUrl;
        }
      }
    }
    } catch {
      // Individual test suites fall back to direct login if bootstrap pre-auth is skipped.
    }
  }

  const startedAt = Date.now();
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let streamError = null;

  try {
    const testStream = run({
      files: discovered.map((item) => item.absPath),
      concurrency: false,
    });

    testStream.on("test:pass", (event) => {
      if (event.details?.type !== "suite") {
        passed += 1;
      }
    });
    testStream.on("test:fail", (event) => {
      if (event.details?.type !== "suite") {
        failed += 1;
      }
    });
    testStream.on("test:skip", (event) => {
      if (event.details?.type !== "suite") {
        skipped += 1;
      }
    });
    testStream.on("error", (err) => {
      streamError = err;
    });

    const reporter = testStream.compose(spec);
    reporter.pipe(process.stdout);

    await new Promise((resolve) => {
      reporter.on("end", resolve);
      reporter.on("close", resolve);
    });
  } finally {
    if (mockServer) {
      await mockServer.close();
    }
  }

  const durationMs = Date.now() - startedAt;
  const total = passed + failed + skipped;

  if (options.reportSummary || total > 0) {
    console.log("");
    console.log("=== Hust Power E2E Summary ===");
    console.log(`Mode: ${options.mock ? "mock" : "live"}`);
    console.log(`Selection: ${options.smoke ? "smoke" : `tier=${options.tier}`}`);
    console.log(`Files: ${discovered.length}`);
    console.log(`Total: ${total}`);
    console.log(`Passed: ${passed}`);
    console.log(`Failed: ${failed}`);
    console.log(`Skipped: ${skipped}`);
    console.log(`DurationMs: ${durationMs}`);
  }

  if (streamError || failed > 0 || passed === 0) {
    if (streamError) {
      console.error("Test runner stream error:", streamError);
    }
    process.exitCode = 1;
  }
}

void main();
