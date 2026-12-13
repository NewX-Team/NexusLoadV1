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
let baseUrl = "";
let ownerCookie = "";
let memberCookie = "";
let otherCompanyCookie = "";
let driverCookie = "";
let superAdminCookie = "";
let companyId = "";
let ownerUserId = "";
let memberUserId = "";

function extractCookie(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  assert.ok(setCookies.length > 0, "Expected Set-Cookie header");
  return setCookies[0].split(";")[0];
}

describe("Nexus Load Company Profile Center & Account Security", () => {
  before(async () => {
    const app = createApp();

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const pool = getDatabasePool();
    const initialPassword = "StrongPassword123!";
    const passwordHash = await bcrypt.hash(initialPassword, 10);

    // 1. Register Owner + Onboard Company A
    const regOwner = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: `prof_own_${runId}`,
        email: `prof_own_${runId}@example.com`,
        password: initialPassword,
      }),
    });
    assert.equal(regOwner.status, 201);
    const regOwnerBody = await regOwner.json();
    ownerUserId = regOwnerBody.data.user.id;
    createdUserIds.push(ownerUserId);

    const loginOwner = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `prof_own_${runId}@example.com`,
        password: initialPassword,
      }),
    });
    assert.equal(loginOwner.status, 200);
    ownerCookie = extractCookie(loginOwner);

    const onboardRes = await fetch(`${baseUrl}/api/company/profile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: ownerCookie,
      },
      body: JSON.stringify({
        name: `PT Profil Awal ${runId}`,
        description: "Perusahaan awal sebelum diedit.",
        industry_category: "Logistik & Transportasi",
        contact_email: `kontak_awal_${runId}@company.test`,
        contact_phone: "021-5551100",
        address: "Jl. Awal Raya No. 10, Jakarta",
      }),
    });
    assert.equal(onboardRes.status, 201);
    const onboardBody = await onboardRes.json();
    companyId = onboardBody.data.company.id;
    createdCompanyIds.push(companyId);

    // 2. Register Member + link as 'member' of Company A
    const regMember = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: `prof_mem_${runId}`,
        email: `prof_mem_${runId}@example.com`,
        password: initialPassword,
      }),
    });
    assert.equal(regMember.status, 201);
    const regMemberBody = await regMember.json();
    memberUserId = regMemberBody.data.user.id;
    createdUserIds.push(memberUserId);

    await pool.query(
      `INSERT INTO company_members (company_id, user_id, membership_type)
       VALUES ($1, $2, 'member')`,
      [companyId, memberUserId]
    );

    const loginMember = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `prof_mem_${runId}@example.com`,
        password: initialPassword,
      }),
    });
    assert.equal(loginMember.status, 200);
    memberCookie = extractCookie(loginMember);

    // 3. Register Second Company Account (to test duplicate email/username isolation)
    const regOther = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: `prof_oth_${runId}`,
        email: `prof_oth_${runId}@example.com`,
        password: initialPassword,
      }),
    });
    assert.equal(regOther.status, 201);
    createdUserIds.push((await regOther.json()).data.user.id);

    const loginOther = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `prof_oth_${runId}@example.com`,
        password: initialPassword,
      }),
    });
    otherCompanyCookie = extractCookie(loginOther);

    // 4. Driver & Super Admin users
    const driverRes = await pool.query(
      `INSERT INTO users (username, email, password_hash, account_type)
       VALUES ($1, $2, $3, 'driver') RETURNING id`,
      [`prof_drv_${runId}`, `prof_drv_${runId}@example.com`, passwordHash]
    );
    createdUserIds.push(driverRes.rows[0].id);

    const adminRes = await pool.query(
      `INSERT INTO users (username, email, password_hash, account_type)
       VALUES ($1, $2, $3, 'super_admin') RETURNING id`,
      [`prof_adm_${runId}`, `prof_adm_${runId}@example.com`, passwordHash]
    );
    createdUserIds.push(adminRes.rows[0].id);

    driverCookie = extractCookie(
      await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: `prof_drv_${runId}@example.com`,
          password: initialPassword,
        }),
      })
    );
    superAdminCookie = extractCookie(
      await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: `prof_adm_${runId}@example.com`,
          password: initialPassword,
        }),
      })
    );
  });

  after(async () => {
    const pool = getDatabasePool();
    if (createdCompanyIds.length > 0) {
      await pool.query("DELETE FROM company_members WHERE company_id = ANY($1::uuid[])", [
        createdCompanyIds,
      ]);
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

  it("1. Menolak PATCH /api/company/profile tanpa auth, dari Driver/Super Admin, atau dari Member non-Owner", async () => {
    const unauth = await fetch(`${baseUrl}/api/company/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Unauthorized",
        industry_category: "Logistik",
        address: "Jl. Contoh No. 1",
      }),
    });
    assert.equal(unauth.status, 401);

    for (const cookie of [driverCookie, superAdminCookie]) {
      const forbidden = await fetch(`${baseUrl}/api/company/profile`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          name: "Forbidden Role",
          industry_category: "Logistik",
          address: "Jl. Contoh No. 1",
        }),
      });
      assert.equal(forbidden.status, 403);
    }

    const memberPatch = await fetch(`${baseUrl}/api/company/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: memberCookie },
      body: JSON.stringify({
        name: "Diubah Member",
        industry_category: "Logistik & Transportasi",
        address: "Jl. Awal Raya No. 10, Jakarta",
      }),
    });
    const memberBody = await memberPatch.json();
    assert.equal(memberPatch.status, 403);
    assert.equal(memberBody.error.code, "COMPANY_OWNER_REQUIRED");
  });

  it("2. Owner dapat memperbarui profil saat pending, menolak manipulasi verification_status dan input tidak valid", async () => {
    const statusTamper = await fetch(`${baseUrl}/api/company/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        name: `PT Profil Awal ${runId}`,
        industry_category: "Logistik & Transportasi",
        address: "Jl. Awal Raya No. 10, Jakarta",
        verification_status: "verified",
      }),
    });
    assert.equal(statusTamper.status, 403);

    const invalidEmail = await fetch(`${baseUrl}/api/company/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        name: `PT Profil Awal ${runId}`,
        industry_category: "Logistik & Transportasi",
        contact_email: "bukan-email-valid",
        address: "Jl. Awal Raya No. 10, Jakarta",
      }),
    });
    assert.equal(invalidEmail.status, 400);

    const validUpdate = await fetch(`${baseUrl}/api/company/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        name: `PT Profil Terbarui ${runId}`,
        description: "Deskripsi diperbarui oleh owner.",
        industry_category: "FMCG & Distribusi",
        contact_email: `kontak_baru_${runId}@company.test`,
        contact_phone: "021-8889900",
        address: "Jl. Baru Logistik No. 22, Jakarta Utara",
      }),
    });
    const validBody = await validUpdate.json();
    assert.equal(validUpdate.status, 200);
    assert.equal(validBody.data.company.name, `PT Profil Terbarui ${runId}`);
    assert.equal(validBody.data.company.verification_status, "pending");
    assert.equal(validBody.data.requires_reverification, false);

    // Pastikan users.email tetap terpisah dari companies.contact_email
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: ownerCookie },
    });
    const meBody = await meRes.json();
    assert.equal(meBody.data.user.email, `prof_own_${runId}@example.com`);
    assert.equal(
      meBody.data.company_membership.contact_email,
      `kontak_baru_${runId}@company.test`
    );
  });

  it("3. Perusahaan verified: ubah kontak tetap verified, ubah identitas legal inti memicu under_review", async () => {
    const pool = getDatabasePool();
    await pool.query(
      `UPDATE companies SET verification_status = 'verified' WHERE id = $1`,
      [companyId]
    );

    // A. Ubah kontak & deskripsi saja -> tetap verified
    const contactOnly = await fetch(`${baseUrl}/api/company/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        name: `PT Profil Terbarui ${runId}`,
        industry_category: "FMCG & Distribusi",
        address: "Jl. Baru Logistik No. 22, Jakarta Utara",
        contact_email: `ops_terbaru_${runId}@company.test`,
        contact_phone: "021-7773344",
        description: "Update deskripsi tanpa ubah legalitas.",
      }),
    });
    const contactBody = await contactOnly.json();
    assert.equal(contactOnly.status, 200);
    assert.equal(contactBody.data.company.verification_status, "verified");
    assert.equal(contactBody.data.requires_reverification, false);

    // B. Ubah nama/kategori/alamat -> kembali ke under_review
    const legalIdentityEdit = await fetch(`${baseUrl}/api/company/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        name: `PT Perubahan Legal ${runId}`,
        industry_category: "FMCG & Distribusi",
        address: "Jl. Baru Logistik No. 22, Jakarta Utara",
        contact_email: `ops_terbaru_${runId}@company.test`,
        contact_phone: "021-7773344",
        description: "Perubahan nama resmi perusahaan.",
      }),
    });
    const legalBody = await legalIdentityEdit.json();
    assert.equal(legalIdentityEdit.status, 200);
    assert.equal(legalBody.data.company.verification_status, "under_review");
    assert.equal(legalBody.data.requires_reverification, true);
  });

  it("4. PATCH /api/auth/account memvalidasi password lama, menolak duplikat, dan menjaga pemisahan email kontak", async () => {
    const wrongPwd = await fetch(`${baseUrl}/api/auth/account`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        email: `login_baru_${runId}@example.com`,
        current_password: "WrongPassword999!",
      }),
    });
    assert.equal(wrongPwd.status, 401);

    const dupEmail = await fetch(`${baseUrl}/api/auth/account`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        email: `prof_oth_${runId}@example.com`,
        current_password: "StrongPassword123!",
      }),
    });
    assert.equal(dupEmail.status, 409);

    const validUpdate = await fetch(`${baseUrl}/api/auth/account`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        username: `prof_own_new_${runId}`,
        email: `login_baru_${runId}@example.com`,
        current_password: "StrongPassword123!",
      }),
    });
    const body = await validUpdate.json();
    assert.equal(validUpdate.status, 200);
    assert.equal(body.data.user.email, `login_baru_${runId}@example.com`);
    assert.equal(body.data.user.username, `prof_own_new_${runId}`);
    assert.equal("password_hash" in body.data.user, false);

    // Pastikan company contact_email tidak berubah
    const profRes = await fetch(`${baseUrl}/api/company/profile`, {
      headers: { Cookie: ownerCookie },
    });
    const profBody = await profRes.json();
    assert.equal(
      profBody.data.company.contact_email,
      `ops_terbaru_${runId}@company.test`
    );

    // Login menggunakan email login baru berhasil
    const newLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `login_baru_${runId}@example.com`,
        password: "StrongPassword123!",
      }),
    });
    assert.equal(newLogin.status, 200);
    ownerCookie = extractCookie(newLogin);
  });

  it("5. PATCH /api/auth/password memvalidasi password lama/aturan baru/konfirmasi dan berhasil login dengan password baru", async () => {
    const wrongCurrent = await fetch(`${baseUrl}/api/auth/password`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        current_password: "SalahPassword!",
        new_password: "NewStrongPassword456!",
        confirm_password: "NewStrongPassword456!",
      }),
    });
    assert.equal(wrongCurrent.status, 401);

    const shortNew = await fetch(`${baseUrl}/api/auth/password`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        current_password: "StrongPassword123!",
        new_password: "short",
        confirm_password: "short",
      }),
    });
    assert.equal(shortNew.status, 400);

    const mismatch = await fetch(`${baseUrl}/api/auth/password`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        current_password: "StrongPassword123!",
        new_password: "NewStrongPassword456!",
        confirm_password: "DifferentPassword789!",
      }),
    });
    assert.equal(mismatch.status, 400);

    const validChange = await fetch(`${baseUrl}/api/auth/password`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: ownerCookie },
      body: JSON.stringify({
        current_password: "StrongPassword123!",
        new_password: "NewStrongPassword456!",
        confirm_password: "NewStrongPassword456!",
      }),
    });
    const changeBody = await validChange.json();
    assert.equal(validChange.status, 200);
    assert.equal("password_hash" in changeBody.data.user, false);

    // Pastikan password baru tersimpan ter-hash di DB
    const pool = getDatabasePool();
    const dbRow = await pool.query(
      `SELECT password_hash FROM users WHERE id = $1`,
      [ownerUserId]
    );
    assert.ok(dbRow.rows[0].password_hash.startsWith("$2"));

    // Password lama ditolak; password baru berhasil
    const oldLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `login_baru_${runId}@example.com`,
        password: "StrongPassword123!",
      }),
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `login_baru_${runId}@example.com`,
        password: "NewStrongPassword456!",
      }),
    });
    assert.equal(newLogin.status, 200);
  });
});
