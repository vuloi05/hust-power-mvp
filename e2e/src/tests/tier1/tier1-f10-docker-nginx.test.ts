import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { generateSyntheticStudentCode, hasCacheDirective, HttpClient } from "../../client.js";
import { type E2EConfig, loadConfig } from "../../config.js";
import {
  assertComposeParity,
  assertEnvExampleParity,
  assertSecurityHeaders,
  discoverHtmlAssets,
  obtainStaffToken,
  resolveComposePaths,
  resolveEnvExamplePath,
} from "./_helpers.js";

await describe("Tier 1 Feature #10 — Docker Compose Demo Stack & Nginx Hardening", async () => {
  let config: E2EConfig;
  let client: HttpClient;

  before(() => {
    config = loadConfig();
    client = new HttpClient(config);
  });

  await it("emits full OWASP security headers on SPA root response", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    assertSecurityHeaders(spa.headers, "GET /", true);
    assert.equal(
      (spa.headers.get("referrer-policy") ?? "").toLowerCase(),
      "strict-origin-when-cross-origin",
    );
  });

  await it("sets Cache-Control no-cache on SPA root and immutable long-term cache on /assets/*", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    assert.equal(hasCacheDirective(spa.headers.get("cache-control"), "no-cache"), true);

    const assets = discoverHtmlAssets(spa.rawText);
    const assetPath = assets.scripts[0] ?? assets.stylesheets[0];
    assert.ok(assetPath, "Expected at least one discovered /assets/* URL");

    const assetRes = await client.getText(assetPath, { target: "base" });
    assert.equal(assetRes.status, 200);
    const cacheControl = assetRes.headers.get("cache-control");
    assert.equal(hasCacheDirective(cacheControl, "max-age=31536000"), true);
    assert.equal(hasCacheDirective(cacheControl, "immutable"), true);
  });

  await it("supports gzip compression on static JS asset and API topology JSON", async () => {
    const spa = await client.getText("/", { target: "base" });
    assert.equal(spa.status, 200);
    const assets = discoverHtmlAssets(spa.rawText);
    const jsPath = assets.scripts[0];
    assert.ok(jsPath);

    const [jsRes, buildingsRes] = await Promise.all([
      client.getText(jsPath, { target: "base", acceptGzip: true }),
      client.getBuildings({ target: "base", acceptGzip: true }),
    ]);

    assert.equal(jsRes.status, 200);
    assert.equal(buildingsRes.status, 200);
    assert.equal(jsRes.headers.get("content-encoding"), "gzip");
    assert.equal(buildingsRes.headers.get("content-encoding"), "gzip");
  });

  await it("sets Cache-Control no-store on auth and staff endpoints through baseUrl", async () => {
    const studentCode = generateSyntheticStudentCode("T1NS");
    const regRes = await client.register(
      {
        studentCode,
        displayName: `T1NS Student ${studentCode}`,
        email: `${studentCode.toLowerCase()}@sis.hust.edu.vn`,
        password: config.studentPassword || "MockE2eOnly!2026",
      },
      { target: "base" },
    );
    assert.ok(regRes.status === 200 || regRes.status === 201);
    assert.equal(hasCacheDirective(regRes.headers.get("cache-control"), "no-store"), true);

    const staffToken = await obtainStaffToken(client);
    const staffLoans = await client.getStaffLoans(staffToken, {}, { target: "base" });
    assert.equal(staffLoans.status, 200);
    assert.equal(hasCacheDirective(staffLoans.headers.get("cache-control"), "no-store"), true);
  });

  await it("serves SPA index fallback on all M2/R3 client-side routes without breaking /api/*", async () => {
    const spaRoutes = [
      "/login",
      "/verify-email",
      "/forgot-password",
      "/map",
      "/map/D9/floor/3",
      "/map/D9/D9-306",
      "/lending",
      "/staff",
      "/staff/terminal",
      "/admin/overview",
      "/403",
    ];
    for (const route of spaRoutes) {
      const res = await client.getText(route, { target: "base" });
      assert.equal(res.status, 200, `Expected 200 SPA fallback on ${route}`);
      assert.ok((res.headers.get("content-type") ?? "").toLowerCase().includes("text/html"));
      assert.ok(res.rawText.includes('<div id="root">'));
      assert.equal(hasCacheDirective(res.headers.get("cache-control"), "no-cache"), true);
    }
  });

  await it("allows CORS preflight OPTIONS for configured Hust Power origins on /api/*", async () => {
    const allowedOrigins = [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:5173",
      "http://127.0.0.1:5173",
    ];
    for (const origin of allowedOrigins) {
      const preflight = await client.preflightCors("/api/v1/auth/login", origin, "POST");
      assert.ok(
        preflight.status === 200 || preflight.status === 204,
        `Expected 200/204 CORS preflight for ${origin}, got ${preflight.status}`,
      );
      assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
      assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
    }
  });

  await it("verifies .env.example HUST_POWER_* VPS configuration parity (standard ports, no legacy POWERLINK_*)", () => {
    const envExamplePath = resolveEnvExamplePath();
    assert.equal(existsSync(envExamplePath), true, `Missing .env.example at ${envExamplePath}`);
    const rawContent = readFileSync(envExamplePath, "utf8");
    assertEnvExampleParity(rawContent, ".env.example");

    const compliantTemplate = [
      "POSTGRES_DB=hust_power",
      "POSTGRES_USER=hust_power",
      "POSTGRES_PASSWORD=local_dev_placeholder",
      "POSTGRES_PORT=5432",
      "BACKEND_PORT=8080",
      "BACKEND_DEV_PORT=8081",
      "FRONTEND_PORT=3000",
      "FRONTEND_DEV_PORT=5173",
      "SPRING_PROFILES_ACTIVE=docker",
      "HUST_POWER_PUBLIC_URL=http://localhost:3000",
      "HUST_POWER_CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173,https://hustpower.id.vn",
      "HUST_POWER_FORWARDED_STRATEGY=web-server",
      "HUST_POWER_INTERNAL_PROXIES=127\\.0\\.0\\.1",
      "HUST_POWER_AUTH_SECRET=",
      "HUST_POWER_JWT_ISSUER=hust-power",
      "HUST_POWER_JWT_ACCESS_TTL_MINUTES=15",
      "HUST_POWER_JWT_REFRESH_TTL_DAYS=7",
      "HUST_POWER_COOKIE_SECURE=auto",
      "HUST_POWER_COOKIE_SAME_SITE=Lax",
      "HUST_POWER_ALLOWED_EMAIL_DOMAINS=sis.hust.edu.vn",
      "HUST_POWER_EMAIL_VERIFICATION_TTL_HOURS=24",
      "HUST_POWER_STUDENT_PASSWORD=",
      "HUST_POWER_STAFF_PASSWORD=",
      "HUST_POWER_ADMIN_PASSWORD=",
      "HUST_POWER_DEMO_SEED_AUTH_ENABLED=false",
      "HUST_POWER_SCHEDULER_ENABLED=true",
      "HUST_POWER_RATE_LIMIT_ENABLED=true",
      "HUST_POWER_MAX_RESTOCK_DELTA=50",
      "HUST_POWER_MAIL_MODE=disabled",
      "HUST_POWER_SMTP_HOST=",
      "HUST_POWER_SMTP_PORT=587",
      "HUST_POWER_SMTP_USERNAME=",
      "HUST_POWER_SMTP_PASSWORD=",
      "HUST_POWER_SMTP_FROM=no-reply@hustpower.id.vn",
      "HUST_POWER_SMTP_STARTTLS=true",
      "HUST_POWER_SMTP_TLS=false",
      "HUST_POWER_DOMAIN=hustpower.id.vn",
      "HUST_POWER_PROD_PUBLIC_URL=https://hustpower.id.vn",
      "HUST_POWER_PROD_CORS_ALLOWED_ORIGINS=https://hustpower.id.vn,https://www.hustpower.id.vn",
      "HUST_POWER_PROD_MAIL_MODE=smtp",
      "AI_SERVICE_PORT=8000",
      "AI_SERVICE_DEV_PORT=8001",
      "GROQ_MODEL=openai/gpt-oss-120b",
      "GROQ_MODEL_FALLBACK=qwen/qwen3.8-27b",
      "OPENROUTER_MODEL=nvidia/nemotron-3-ultra-550b-a55b:free",
      "OPENROUTER_MODEL_FALLBACK=nvidia/nemotron-3-super-120b-a12b:free",
      "OPENROUTER_API_URL=https://openrouter.ai/api/v1/chat/completions",
      "ORCAROUTER_MODEL=deepseek/deepseek-v4-flash-free",
      "ORCAROUTER_MODEL_FALLBACK=tencent/hy4-preview-free",
      "ORCAROUTER_API_URL=https://api.orcarouter.ai/v1/chat/completions",
      "GROQ_REASONING_EFFORT_DEFAULT=medium",
      "GROQ_API_KEY=",
      "GROQ_API_KEYS=",
      "OPENROUTER_API_KEY=",
      "OPENROUTER_API_KEYS=",
      "ORCAROUTER_API_KEY=",
      "ORCAROUTER_API_KEYS=",
      "CLOUDINARY_CLOUD_NAME=",
      "CLOUDINARY_API_KEY=",
      "CLOUDINARY_API_SECRET=",
      "VISION_SERVICE_PORT=8002",
      "VISION_SERVICE_DEV_PORT=8003",
      "HUST_POWER_VISION_ENABLED=false",
      "HUST_POWER_VISION_SECRET=",
      "VISION_SOURCE_KIND=DEMO",
      "VISION_DEMO_VIDEO_PATH=",
      "VISION_MODEL_PATH=",
      "VISION_CALIBRATION_PATH=/app/calibration/d4_201.yaml",
    ].join("\n");
    assertEnvExampleParity(compliantTemplate, "R5 .env.example parity contract");

    assert.throws(
      () => assertEnvExampleParity(`${compliantTemplate}\nGROQ_API_KEY_2=`, "rejected GROQ slot"),
      /GROQ_API_KEY_2/,
    );
    assert.throws(
      () => assertEnvExampleParity(`${compliantTemplate}\nOPENROUTER_API_KEY_5=`, "rejected OPENROUTER slot"),
      /OPENROUTER_API_KEY_5/,
    );
    assert.throws(
      () => assertEnvExampleParity(`${compliantTemplate}\nORCAROUTER_API_KEY_2=`, "rejected ORCAROUTER slot"),
      /ORCAROUTER_API_KEY_2/,
    );
    assert.throws(
      () => assertEnvExampleParity(`${compliantTemplate}\nexport GROQ_API_KEY_2=`, "rejected export GROQ slot"),
      /GROQ_API_KEY_2/,
    );
    assert.throws(
      () => assertEnvExampleParity(`${compliantTemplate}\nGROQ_KEYS=gsk_secret123`, "leaked GROQ_KEYS"),
      /GROQ_KEYS/,
    );
    assert.throws(
      () => assertEnvExampleParity(`${compliantTemplate}\nGROQ_KEYS="gsk_secret123"`, "quoted leaked GROQ_KEYS"),
      /GROQ_KEYS/,
    );
    assert.throws(
      () =>
        assertEnvExampleParity(
          `${compliantTemplate}\nOPENROUTER_KEYS='placeholder,sk-or-v1-leaked'`,
          "quoted leaked OPENROUTER_KEYS",
        ),
      /OPENROUTER_KEYS/,
    );
    assert.throws(
      () =>
        assertEnvExampleParity(
          `${compliantTemplate}\nOPENROUTER_KEYS=placeholder,sk-or-v1-leaked`,
          "leaked OPENROUTER_KEYS",
        ),
      /OPENROUTER_KEYS/,
    );
    assert.throws(
      () =>
        assertEnvExampleParity(
          compliantTemplate.replace("GROQ_API_KEY=", "GROQ_API_KEY=placeholder"),
          "non-empty base key",
        ),
      /GROQ_API_KEY/,
    );
  });

  await it("verifies compose.yaml binds localhost 127.0.0.1 ports and forwards GROQ/OPENROUTER/ORCAROUTER_API_KEYS without env_file", () => {
    const { composePath, composeProdPath } = resolveComposePaths();
    assert.equal(existsSync(composePath), true, `Missing compose.yaml at ${composePath}`);
    assert.equal(existsSync(composeProdPath), true, `Missing compose.prod.yaml at ${composeProdPath}`);
    const composeRaw = readFileSync(composePath, "utf8");
    const composeProdRaw = readFileSync(composeProdPath, "utf8");
    assertComposeParity(composeRaw, composeProdRaw, "compose.yaml + compose.prod.yaml");

    const compliantCompose = [
      "name: hust-power",
      "x-ai-environment: &ai-environment",
      "  GROQ_API_KEYS: ${GROQ_API_KEYS:-}",
      "  OPENROUTER_API_KEYS: ${OPENROUTER_API_KEYS:-}",
      "  ORCAROUTER_API_KEYS: ${ORCAROUTER_API_KEYS:-}",
      "services:",
      "  db:",
      "    image: postgres:18.7-alpine3.24",
      "    ports:",
      '      - "127.0.0.1:${POSTGRES_PORT:-5432}:5432"',
      "  ai-service:",
      "    environment:",
      "      <<: *ai-environment",
      '      PORT: "8000"',
      "    ports:",
      '      - "127.0.0.1:${AI_SERVICE_PORT:-8000}:8000"',
      "  ai-service-dev:",
      "    environment:",
      "      <<: *ai-environment",
      '      PORT: "8000"',
      "    ports:",
      '      - "127.0.0.1:${AI_SERVICE_DEV_PORT:-8001}:8000"',
    ].join("\n");

    const compliantComposeProd = [
      "services:",
      "  db:",
      "    ports: !reset []",
      "    expose:",
      '      - "5432"',
    ].join("\n");

    assertComposeParity(compliantCompose, compliantComposeProd, "compliant compose fixture");

    const flowExposeProd = [
      "services:",
      "  db:",
      "    ports: !reset []",
      '    expose: ["5432"]',
    ].join("\n");
    const unquotedFlowExposeProd = flowExposeProd.replace('["5432"]', "[5432]");
    assertComposeParity(compliantCompose, flowExposeProd, "quoted flow expose");
    assertComposeParity(compliantCompose, unquotedFlowExposeProd, "numeric flow expose");

    assert.throws(
      () =>
        assertComposeParity(
          `x-ai-env: &ai-env\n  GROQ_API_KEY_2: \${GROQ_API_KEY_2:-}\n${compliantCompose}`,
          compliantComposeProd,
          "hardcoded numbered key slot in x- extension anchor",
        ),
      /x- extension anchor/,
    );

    assert.throws(
      () =>
        assertComposeParity(
          compliantCompose.replace('"127.0.0.1:${POSTGRES_PORT:-5432}:5432"', '"${POSTGRES_PORT:-5432}:5432"'),
          compliantComposeProd,
          "unscoped wildcard db port",
        ),
      /127\.0\.0\.1/,
    );
    assert.throws(
      () =>
        assertComposeParity(
          compliantCompose.replace(
            "  ai-service-dev:",
            "  ai-service-dev:\n    env_file:\n      - path: .env\n        required: false",
          ),
          compliantComposeProd,
          "forbidden env_file on ai-service-dev",
        ),
      /env_file/,
    );
    assert.throws(
      () =>
        assertComposeParity(
          compliantCompose.replace(
            '      PORT: "8000"',
            '      PORT: "8000"\n      GROQ_API_KEY_2: ${GROQ_API_KEY_2:-}',
          ),
          compliantComposeProd,
          "hardcoded numbered key slot",
        ),
      /GROQ_API_KEY_2/,
    );
    assert.throws(
      () =>
        assertComposeParity(
          compliantCompose,
          "services:\n  db:\n    expose:\n      - \"5432\"",
          "missing !reset [] in compose.prod.yaml",
        ),
      /!reset/,
    );
  });
});
