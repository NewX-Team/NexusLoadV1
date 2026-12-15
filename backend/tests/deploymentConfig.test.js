import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp, resolveTrustProxySetting } from "../src/app.js";
import { getBaseCookieOptions, getFrontendOrigin } from "../src/config/auth.js";
import { DatabaseError, getDatabaseConfig } from "../src/config/database.js";
import { AiEngineError, checkAiEngineHealth } from "../src/services/aiEngineClient.js";

const TRACKED_ENV_KEYS = [
  "DATABASE_URL",
  "DB_HOST",
  "DB_PORT",
  "DB_NAME",
  "DB_USER",
  "DB_PASSWORD",
  "DB_SSL",
  "DB_POOL_MAX",
  "DB_CONNECTION_TIMEOUT_MS",
  "NODE_ENV",
  "TRUST_PROXY",
  "FRONTEND_URL",
  "AUTH_RATE_LIMIT_MAX",
  "AI_ENGINE_TIMEOUT_MS",
  "AI_ENGINE_URL",
];

const originalEnvSnapshot = Object.fromEntries(
  TRACKED_ENV_KEYS.map((key) => [key, process.env[key]])
);

function restoreEnv() {
  for (const key of TRACKED_ENV_KEYS) {
    const original = originalEnvSnapshot[key];
    if (original === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = original;
    }
  }
}

describe("Nexus Load Deployment Configuration (Render + Neon)", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("1. Database config mendukung mode DB_* lokal/Docker dengan timeout 10000ms dan tanpa SSL default", () => {
    delete process.env.DATABASE_URL;
    delete process.env.DB_SSL;
    delete process.env.DB_POOL_MAX;
    delete process.env.DB_CONNECTION_TIMEOUT_MS;
    process.env.DB_HOST = "127.0.0.1";
    process.env.DB_PORT = "5432";
    process.env.DB_NAME = "nexus_load";
    process.env.DB_USER = "nexus_admin";
    process.env.DB_PASSWORD = "local_dev_password";

    const cfg = getDatabaseConfig();
    assert.equal(cfg.host, "127.0.0.1");
    assert.equal(cfg.port, 5432);
    assert.equal(cfg.database, "nexus_load");
    assert.equal(cfg.user, "nexus_admin");
    assert.equal(cfg.password, "local_dev_password");
    assert.equal(cfg.max, 10);
    assert.equal(cfg.connectionTimeoutMillis, 10000);
    assert.equal(cfg.ssl, undefined);
    assert.equal(cfg.connectionString, undefined);
  });

  it("2. Database config mendukung DATABASE_URL Neon dengan SSL otomatis dan pool cloud default", () => {
    process.env.DATABASE_URL =
      "postgresql://neon_user:super_secret_pw@ep-calm-hill-12345.ap-southeast-1.aws.neon.tech/neondb?sslmode=require";
    delete process.env.DB_HOST;
    delete process.env.DB_PORT;
    delete process.env.DB_NAME;
    delete process.env.DB_USER;
    delete process.env.DB_PASSWORD;
    delete process.env.DB_SSL;
    delete process.env.DB_POOL_MAX;

    const cfg = getDatabaseConfig();
    assert.equal(cfg.connectionString, process.env.DATABASE_URL);
    assert.deepEqual(cfg.ssl, { rejectUnauthorized: false });
    assert.equal(cfg.max, 5);
    assert.equal(cfg.connectionTimeoutMillis, 10000);
    assert.equal(cfg.host, undefined);
  });

  it("3. Database config menolak DATABASE_URL invalid tanpa membocorkan password atau string koneksi", () => {
    process.env.DATABASE_URL = "not_a_valid_url_secret_password_123";

    assert.throws(
      () => getDatabaseConfig(),
      (err) => {
        assert.ok(err instanceof DatabaseError);
        assert.equal(err.code, "DB_CONFIG_INVALID");
        assert.equal(err.message.includes("secret_password_123"), false);
        return true;
      }
    );
  });

  it("4. Cookie auth mempertahankan HttpOnly, SameSite=Lax, dan Secure saat NODE_ENV=production", () => {
    process.env.NODE_ENV = "development";
    const devOpts = getBaseCookieOptions();
    assert.deepEqual(devOpts, {
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      path: "/",
    });

    process.env.NODE_ENV = "production";
    const prodOpts = getBaseCookieOptions();
    assert.deepEqual(prodOpts, {
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/",
    });
  });

  it("5. CORS getFrontendOrigin menormalkan trailing slash, menolak wildcard '*', dan mengirim header CORS yang tepat", async () => {
    process.env.FRONTEND_URL = "https://nexus-load-web.onrender.com/";
    assert.equal(getFrontendOrigin(), "https://nexus-load-web.onrender.com");

    process.env.FRONTEND_URL = "*";
    assert.throws(() => getFrontendOrigin(), /cannot be '\*'/);

    process.env.FRONTEND_URL = "https://nexus-load-web.onrender.com";
    const app = createApp();
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const port = server.address().port;
      const allowedRes = await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { Origin: "https://nexus-load-web.onrender.com" },
      });
      assert.equal(allowedRes.status, 200);
      assert.equal(
        allowedRes.headers.get("access-control-allow-origin"),
        "https://nexus-load-web.onrender.com"
      );
      assert.equal(
        allowedRes.headers.get("access-control-allow-credentials"),
        "true"
      );

      const disallowedRes = await fetch(`http://127.0.0.1:${port}/api/health`, {
        headers: { Origin: "https://evil.example.com" },
      });
      assert.equal(
        disallowedRes.headers.get("access-control-allow-origin"),
        "https://nexus-load-web.onrender.com"
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("6. Express trust proxy aktif 1 hop saat NODE_ENV=production dan memisahkan rate-limit berdasarkan X-Forwarded-For", async () => {
    delete process.env.TRUST_PROXY;
    process.env.NODE_ENV = "development";
    assert.equal(resolveTrustProxySetting(), false);

    process.env.NODE_ENV = "production";
    assert.equal(resolveTrustProxySetting(), 1);

    process.env.TRUST_PROXY = "true";
    assert.equal(resolveTrustProxySetting(), 1);

    process.env.TRUST_PROXY = "false";
    assert.equal(resolveTrustProxySetting(), false);

    process.env.TRUST_PROXY = "1";
    const app = createApp();
    assert.equal(app.get("trust proxy"), 1);

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const port = server.address().port;
      const loginUrl = `http://127.0.0.1:${port}/api/auth/login`;
      const ipA = "203.0.113.10";
      const ipB = "203.0.113.11";

      // Trigger rate limit on IP A (25 attempts default, or configured limit)
      let hitRateLimitOnIpA = false;
      for (let i = 0; i < 30; i += 1) {
        const res = await fetch(loginUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Forwarded-For": ipA,
          },
          body: JSON.stringify({}),
        });
        if (res.status === 429) {
          hitRateLimitOnIpA = true;
          break;
        }
        assert.equal(res.status, 400);
      }
      assert.equal(hitRateLimitOnIpA, true);

      // IP B stays independent and is NOT grouped into IP A's rate limit bucket
      const allowedIpB = await fetch(loginUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": ipB,
        },
        body: JSON.stringify({}),
      });
      assert.equal(allowedIpB.status, 400);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("7. AI Engine timeout menghormati AI_ENGINE_TIMEOUT_MS dan Express mengembalikan 504 tanpa crash", async () => {
    process.env.AI_ENGINE_TIMEOUT_MS = "80";

    const slowAiServer = http.createServer((req, res) => {
      setTimeout(() => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "healthy" }));
      }, 400);
    });

    await new Promise((resolve) => slowAiServer.listen(0, "127.0.0.1", resolve));
    const expressApp = createApp();
    const expressServer = http.createServer(expressApp);
    await new Promise((resolve) => expressServer.listen(0, "127.0.0.1", resolve));

    try {
      const aiPort = slowAiServer.address().port;
      const expressPort = expressServer.address().port;
      process.env.AI_ENGINE_URL = `http://127.0.0.1:${aiPort}`;

      await assert.rejects(
        () => checkAiEngineHealth(),
        (err) => {
          assert.ok(err instanceof AiEngineError);
          assert.equal(err.code, "AI_ENGINE_TIMEOUT");
          assert.equal(err.statusCode, 504);
          return true;
        }
      );

      const res = await fetch(`http://127.0.0.1:${expressPort}/api/ai/health`);
      assert.equal(res.status, 504);
      const body = await res.json();
      assert.equal(body.success, false);
      assert.equal(body.error?.code, "AI_ENGINE_TIMEOUT");
    } finally {
      await new Promise((resolve) => expressServer.close(resolve));
      await new Promise((resolve) => slowAiServer.close(resolve));
    }
  });
});
