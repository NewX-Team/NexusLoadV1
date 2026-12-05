import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import { createApp } from "../src/app.js";
import { closeDatabasePool, getDatabasePool } from "../src/config/database.js";

dotenv.config({ quiet: true });

if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
}

const runId = crypto.randomUUID().slice(0, 8);
const createdUserIds = [];
const createdCompanyIds = [];

let server;
let baseUrl;
let companyCookie = "";
let companyUserId = "";
let driverCookie = "";
let superAdminCookie = "";

function extractCookie(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  assert.ok(setCookies.length > 0, "Expected Set-Cookie header");
  return setCookies[0].split(";")[0];
}

describe("Nexus Load Company Profile & Onboarding", () => {
  before(async () => {
    const app = createApp();

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    // 1. Daftarkan akun Company via endpoint publik lalu login
    const registerRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: `onboard_comp_${runId}`,
        email: `onboard_comp_${runId}@example.com`,
        password: "StrongPassword123!",
      }),
    });
    const registerBody = await registerRes.json();
    assert.equal(registerRes.status, 201);
    companyUserId = registerBody.data.user.id;
    createdUserIds.push(companyUserId);

    const loginCompanyRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `onboard_comp_${runId}@example.com`,
        password: "StrongPassword123!",
      }),
    });
    assert.equal(loginCompanyRes.status, 200);
    companyCookie = extractCookie(loginCompanyRes);

    // 2. Siapkan akun Driver & Super Admin di DB untuk menguji pembatasan role
    const pool = getDatabasePool();
    const passwordHash = await bcrypt.hash("StrongPassword123!", 10);

    const driverRes = await pool.query(
      `INSERT INTO users (username, email, password_hash, account_type)
       VALUES ($1, $2, $3, 'driver')
       RETURNING id`,
      [`test_drv_${runId}`, `test_drv_${runId}@example.com`, passwordHash]
    );
    createdUserIds.push(driverRes.rows[0].id);

    const adminRes = await pool.query(
      `INSERT INTO users (username, email, password_hash, account_type)
       VALUES ($1, $2, $3, 'super_admin')
       RETURNING id`,
      [`test_adm_${runId}`, `test_adm_${runId}@example.com`, passwordHash]
    );
    createdUserIds.push(adminRes.rows[0].id);

    const driverLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `test_drv_${runId}`,
        password: "StrongPassword123!",
      }),
    });
    assert.equal(driverLogin.status, 200);
    driverCookie = extractCookie(driverLogin);

    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `test_adm_${runId}`,
        password: "StrongPassword123!",
      }),
    });
    assert.equal(adminLogin.status, 200);
    superAdminCookie = extractCookie(adminLogin);
  });

  after(async () => {
    const pool = getDatabasePool();

    if (createdCompanyIds.length > 0) {
      await pool.query("DELETE FROM companies WHERE id = ANY($1::uuid[])", [
        createdCompanyIds,
      ]);
    }

    if (createdUserIds.length > 0) {
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
        createdUserIds,
      ]);
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }

    await closeDatabasePool();
  });

  it("1. Company tanpa profil dapat mengakses onboarding (GET /api/company/profile & /api/auth/me mengembalikan company_profile_incomplete)", async () => {
    const profileRes = await fetch(`${baseUrl}/api/company/profile`, {
      headers: { Cookie: companyCookie },
    });
    const profileBody = await profileRes.json();

    assert.equal(profileRes.status, 200);
    assert.equal(profileBody.success, true);
    assert.equal(profileBody.data.company, null);
    assert.equal(profileBody.data.membership, null);
    assert.equal(profileBody.data.profile_completed, false);
    assert.equal(profileBody.data.profile_status, "company_profile_incomplete");

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: companyCookie },
    });
    const meBody = await meRes.json();
    assert.equal(meRes.status, 200);
    assert.equal(meBody.data.profile_status, "company_profile_incomplete");
  });

  it("2, 3, 4. Company dapat membuat profil, otomatis menjadi owner, dan data tersimpan di PostgreSQL dengan status pending", async () => {
    const payload = {
      name: `PT Nusantara Test ${runId}`,
      description: "Perusahaan logistik pengangkutan Jawa-Sumatra",
      industry_category: "Logistik & Transportasi",
      contact_email: `Ops.Test.${runId}@Nusantara.CO.ID`,
      contact_phone: "+62 21 5550123",
      address: "Jl. Pelabuhan Raya No. 88, Jakarta Utara",
    };

    const res = await fetch(`${baseUrl}/api/company/profile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyCookie,
      },
      body: JSON.stringify(payload),
    });

    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.company.name, payload.name);
    assert.equal(body.data.company.industry_category, payload.industry_category);
    assert.equal(body.data.company.contact_email, payload.contact_email.toLowerCase());
    assert.equal(body.data.company.contact_phone, payload.contact_phone);
    assert.equal(body.data.company.address, payload.address);
    assert.equal(body.data.company.verification_status, "pending");
    assert.equal(body.data.membership.membership_type, "owner");
    assert.equal(body.data.membership.user_id, companyUserId);

    createdCompanyIds.push(body.data.company.id);

    // Verifikasi langsung di PostgreSQL
    const pool = getDatabasePool();
    const dbCompany = await pool.query(
      "SELECT name, industry_category, address, verification_status FROM companies WHERE id = $1",
      [body.data.company.id]
    );
    assert.equal(dbCompany.rows.length, 1);
    assert.equal(dbCompany.rows[0].verification_status, "pending");

    const dbMember = await pool.query(
      "SELECT company_id, user_id, membership_type FROM company_members WHERE user_id = $1",
      [companyUserId]
    );
    assert.equal(dbMember.rows.length, 1);
    assert.equal(dbMember.rows[0].company_id, body.data.company.id);
    assert.equal(dbMember.rows[0].membership_type, "owner");
  });

  it("5. Akun yang sudah memiliki profil tidak dapat membuat perusahaan kedua (HTTP 409)", async () => {
    const res = await fetch(`${baseUrl}/api/company/profile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyCookie,
      },
      body: JSON.stringify({
        name: `PT Kedua ${runId}`,
        industry_category: "Manufaktur",
        address: "Jl. Industri No. 2, Bekasi",
      }),
    });

    const body = await res.json();
    assert.equal(res.status, 409);
    assert.equal(body.success, false);
    assert.equal(body.error.code, "COMPANY_ALREADY_EXISTS");
  });

  it("6. Company dapat melihat profil lengkapnya di dashboard (/api/auth/me dan /api/company/profile)", async () => {
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: companyCookie },
    });
    const meBody = await meRes.json();

    assert.equal(meRes.status, 200);
    assert.equal(meBody.data.profile_completed, true);
    assert.equal(meBody.data.profile_status, "completed");
    assert.equal(meBody.data.company_membership.company_name, `PT Nusantara Test ${runId}`);
    assert.equal(meBody.data.company_membership.membership_type, "owner");
    assert.equal(meBody.data.company_membership.verification_status, "pending");
    assert.equal(
      meBody.data.company_membership.address,
      "Jl. Pelabuhan Raya No. 88, Jakarta Utara"
    );

    const profileRes = await fetch(`${baseUrl}/api/company/profile`, {
      headers: { Cookie: companyCookie },
    });
    const profileBody = await profileRes.json();
    assert.equal(profileRes.status, 200);
    assert.equal(profileBody.data.profile_completed, true);
    assert.equal(profileBody.data.company.id, createdCompanyIds[0]);
  });

  it("7. Driver, Super Admin, dan request tanpa autentikasi ditolak pada endpoint Company", async () => {
    const unauthRes = await fetch(`${baseUrl}/api/company/profile`);
    assert.equal(unauthRes.status, 401);

    for (const [roleName, cookie] of [
      ["driver", driverCookie],
      ["super_admin", superAdminCookie],
    ]) {
      const getRes = await fetch(`${baseUrl}/api/company/profile`, {
        headers: { Cookie: cookie },
      });
      assert.equal(getRes.status, 403, `Expected GET 403 for ${roleName}`);

      const postRes = await fetch(`${baseUrl}/api/company/profile`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: JSON.stringify({
          name: `Unauthorized ${roleName}`,
          industry_category: "Logistik",
          address: "Jl. Contoh No. 1, Jakarta",
        }),
      });
      const postBody = await postRes.json();
      assert.equal(postRes.status, 403, `Expected POST 403 for ${roleName}`);
      assert.equal(postBody.error.code, "FORBIDDEN");
    }
  });
});
