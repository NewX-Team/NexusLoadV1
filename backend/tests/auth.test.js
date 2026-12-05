import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import dotenv from "dotenv";
import { createApp } from "../src/app.js";
import { closeDatabasePool, getDatabasePool } from "../src/config/database.js";
import { authenticate, requireRole } from "../src/middleware/authMiddleware.js";

dotenv.config({ quiet: true });

// Pastikan test memiliki JWT_SECRET acak di memori proses test jika belum diisi di .env lokal
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
}

const runId = crypto.randomUUID().slice(0, 8);
const createdUserIds = [];

let server;
let baseUrl;
let activeAuthCookie = "";
let companyUserId = "";

function extractAuthCookie(response) {
  const setCookieHeaders = response.headers.getSetCookie?.() || [];
  assert.ok(setCookieHeaders.length > 0, "Expected Set-Cookie header from response");
  const cookieHeader = setCookieHeaders[0];
  return cookieHeader.split(";")[0];
}

describe("Nexus Load Authentication & Authorization", () => {
  before(async () => {
    const app = createApp();

    // Route uji sementara khusus untuk memverifikasi middleware requireRole di dalam test suite
    app.get("/api/test/super-admin-only", authenticate, requireRole("super_admin"), (req, res) => {
      res.json({ success: true, account_type: req.user.account_type });
    });
    app.get("/api/test/company-only", authenticate, requireRole("company"), (req, res) => {
      res.json({ success: true, account_type: req.user.account_type });
    });

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const address = server.address();
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      const pool = getDatabasePool();
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [createdUserIds]);
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }

    await closeDatabasePool();
  });

  it("1. Registrasi Company berhasil (account_type = company, tanpa password_hash, tanpa record companies)", async () => {
    const email = `Company.Test.${runId}@Example.COM`;
    const username = `comp_${runId}`;

    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username,
        email,
        password: "StrongPassword123!",
      }),
    });

    const body = await response.json();
    assert.equal(response.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.user.username, username);
    assert.equal(body.data.user.email, email.toLowerCase());
    assert.equal(body.data.user.account_type, "company");
    assert.equal(body.data.user.is_active, true);
    assert.equal("password_hash" in body.data.user, false);

    companyUserId = body.data.user.id;
    createdUserIds.push(companyUserId);

    // Pastikan tidak ada record companies atau company_members yang dibuat otomatis
    const pool = getDatabasePool();
    const memberCheck = await pool.query(
      "SELECT COUNT(*)::int AS total FROM company_members WHERE user_id = $1",
      [companyUserId]
    );
    assert.equal(memberCheck.rows[0].total, 0);
  });

  it("2. Registrasi dengan email yang sudah terpakai ditolak (HTTP 409, case-insensitive)", async () => {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: `other_${runId}`,
        email: `COMPANY.TEST.${runId}@example.com`,
        password: "StrongPassword123!",
      }),
    });

    const body = await response.json();
    assert.equal(response.status, 409);
    assert.equal(body.success, false);
    assert.equal(body.error.code, "EMAIL_ALREADY_EXISTS");
  });

  it("3. Password yang tidak memenuhi syarat (< 8 karakter) ditolak (HTTP 400)", async () => {
    const response = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: `shortpw_${runId}`,
        email: `shortpw_${runId}@example.com`,
        password: "short",
      }),
    });

    const body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.success, false);
    assert.equal(body.error.code, "INVALID_PASSWORD");
  });

  it("4. Login berhasil (email/username case-insensitive + set cookie HttpOnly SameSite=Lax)", async () => {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `COMP_${runId.toUpperCase()}`,
        password: "StrongPassword123!",
      }),
    });

    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.user.id, companyUserId);
    assert.equal("password_hash" in body.data.user, false);

    const setCookieHeader = response.headers.getSetCookie()[0];
    assert.match(setCookieHeader, /HttpOnly/i);
    assert.match(setCookieHeader, /SameSite=Lax/i);

    activeAuthCookie = extractAuthCookie(response);
  });

  it("5. Login dengan password salah ditolak dengan pesan umum (HTTP 401)", async () => {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `company.test.${runId}@example.com`,
        password: "WrongPassword999!",
      }),
    });

    const body = await response.json();
    assert.equal(response.status, 401);
    assert.equal(body.success, false);
    assert.equal(body.message, "Invalid credentials");
  });

  it("6. Akun tidak aktif tidak bisa login dan ditolak oleh middleware autentikasi", async () => {
    const pool = getDatabasePool();
    await pool.query("UPDATE users SET is_active = FALSE WHERE id = $1", [companyUserId]);

    try {
      const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: `company.test.${runId}@example.com`,
          password: "StrongPassword123!",
        }),
      });

      const loginBody = await loginResponse.json();
      assert.equal(loginResponse.status, 403);
      assert.equal(loginBody.success, false);
      assert.equal(loginBody.error.code, "ACCOUNT_INACTIVE");

      // Pastikan token lama tetap ditolak karena middleware mengecek status aktif di DB
      const meResponse = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Cookie: activeAuthCookie },
      });
      assert.equal(meResponse.status, 403);
    } finally {
      await pool.query("UPDATE users SET is_active = TRUE WHERE id = $1", [companyUserId]);
    }
  });

  it("7. GET /api/auth/me berhasil untuk pengguna terautentikasi dan menyertakan status profil perusahaan", async () => {
    const response = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: activeAuthCookie },
    });

    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.user.id, companyUserId);
    assert.equal("password_hash" in body.data.user, false);
    assert.equal(body.data.company_membership, null);
    assert.equal(body.data.profile_completed, false);
    assert.equal(body.data.profile_status, "company_profile_incomplete");

    // Verifikasi middleware requireRole menggunakan account_type dari database
    const allowedRes = await fetch(`${baseUrl}/api/test/company-only`, {
      headers: { Cookie: activeAuthCookie },
    });
    assert.equal(allowedRes.status, 200);

    const forbiddenRes = await fetch(`${baseUrl}/api/test/super-admin-only`, {
      headers: { Cookie: activeAuthCookie },
    });
    assert.equal(forbiddenRes.status, 403);
  });

  it("8. GET /api/auth/me ditolak jika belum login (HTTP 401)", async () => {
    const response = await fetch(`${baseUrl}/api/auth/me`);
    const body = await response.json();

    assert.equal(response.status, 401);
    assert.equal(body.success, false);
    assert.equal(body.error.code, "UNAUTHENTICATED");
  });

  it("9. Logout menghapus cookie sesi autentikasi", async () => {
    const response = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: activeAuthCookie },
    });

    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.success, true);

    const setCookieHeader = response.headers.getSetCookie()[0];
    assert.match(setCookieHeader, /HttpOnly/i);
    assert.match(setCookieHeader, /SameSite=Lax/i);
    assert.match(setCookieHeader, /=;/);
  });

  it("10. Driver dan Super Admin tidak dapat membuat akun melalui registrasi publik", async () => {
    for (const disallowedRole of ["driver", "super_admin"]) {
      const response = await fetch(`${baseUrl}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: `blocked_${disallowedRole}_${runId}`,
          email: `blocked_${disallowedRole}_${runId}@example.com`,
          password: "StrongPassword123!",
          account_type: disallowedRole,
        }),
      });

      const body = await response.json();
      assert.equal(response.status, 403);
      assert.equal(body.success, false);
      assert.equal(body.error.code, "ACCOUNT_TYPE_NOT_ALLOWED");
    }

    const pool = getDatabasePool();
    const roleCheck = await pool.query(
      "SELECT COUNT(*)::int AS total FROM users WHERE account_type IN ('driver', 'super_admin') AND email LIKE $1",
      [`%${runId}%`]
    );
    assert.equal(roleCheck.rows[0].total, 0);
  });

  it("Endpoint kesehatan backend, database, dan AI Engine tetap berfungsi", async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);

    const dbHealthRes = await fetch(`${baseUrl}/api/db/health`);
    const dbHealthBody = await dbHealthRes.json();
    assert.equal(dbHealthRes.status, 200);
    assert.equal(dbHealthBody.success, true);

    const aiHealthRes = await fetch(`${baseUrl}/api/ai/health`);
    assert.ok([200, 503].includes(aiHealthRes.status));
  });
});
