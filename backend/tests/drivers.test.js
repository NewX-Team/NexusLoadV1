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
const createdDriverProfileIds = [];

let server;
let baseUrl;
let companyACookie = "";
let companyAId = "";
let companyBCookie = "";
let companyBId = "";
let pendingCompanyCookie = "";
let driverIdA = "";
let driverUserIdA = "";
let driverEmailA = "";
let driverCookieA = "";

const driverInitialPassword = "DriverPass123!";

function extractCookie(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  assert.ok(setCookies.length > 0, "Expected Set-Cookie header");
  return setCookies[0].split(";")[0];
}

async function setupCompany(suffix, companyName, markVerified) {
  const username = `drv_comp_${suffix}_${runId}`;
  const email = `drv_comp_${suffix}_${runId}@example.com`;
  const password = "StrongPassword123!";

  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, email, password }),
  });
  const regBody = await regRes.json();
  assert.equal(regRes.status, 201);
  createdUserIds.push(regBody.data.user.id);

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: email, password }),
  });
  assert.equal(loginRes.status, 200);
  const cookie = extractCookie(loginRes);

  const onboardRes = await fetch(`${baseUrl}/api/company/profile`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
    },
    body: JSON.stringify({
      name: companyName,
      industry_category: "Logistik & Transportasi",
      address: `Jl. Pengemudi ${suffix} No. 1, Jakarta`,
    }),
  });
  const onboardBody = await onboardRes.json();
  assert.equal(onboardRes.status, 201);
  const companyId = onboardBody.data.company.id;
  createdCompanyIds.push(companyId);

  if (markVerified) {
    const pool = getDatabasePool();
    await pool.query(
      "UPDATE companies SET verification_status = 'verified' WHERE id = $1",
      [companyId]
    );
  }

  return { cookie, companyId };
}

describe("Nexus Load Driver Management", () => {
  before(async () => {
    const app = createApp();

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const compA = await setupCompany("a", `PT Driver A ${runId}`, true);
    companyACookie = compA.cookie;
    companyAId = compA.companyId;

    const compB = await setupCompany("b", `PT Driver B ${runId}`, true);
    companyBCookie = compB.cookie;
    companyBId = compB.companyId;

    const compPending = await setupCompany(
      "p",
      `PT Pending ${runId}`,
      false
    );
    pendingCompanyCookie = compPending.cookie;
  });

  after(async () => {
    const pool = getDatabasePool();

    if (createdDriverProfileIds.length > 0) {
      await pool.query(
        "DELETE FROM driver_profiles WHERE id = ANY($1::uuid[])",
        [createdDriverProfileIds]
      );
    }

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

  it("9. Company pending tidak dapat mengakses atau membuat Driver (HTTP 403)", async () => {
    const listRes = await fetch(`${baseUrl}/api/drivers`, {
      headers: { Cookie: pendingCompanyCookie },
    });
    const listBody = await listRes.json();
    assert.equal(listRes.status, 403);
    assert.equal(listBody.error.code, "COMPANY_NOT_VERIFIED");

    const postRes = await fetch(`${baseUrl}/api/drivers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: pendingCompanyCookie,
      },
      body: JSON.stringify({
        username: `pending_drv_${runId}`,
        email: `pending_drv_${runId}@example.com`,
        initial_password: driverInitialPassword,
        full_name: "Driver Pending",
        phone_number: "+62 811 2233 4455",
        license_number: `SIM-P-${runId}`,
        license_type: "B1_UMUM",
        license_expires_at: "2028-12-31",
      }),
    });
    const postBody = await postRes.json();
    assert.equal(postRes.status, 403);
    assert.equal(postBody.error.code, "COMPANY_NOT_VERIFIED");
  });

  it("1, 2, 3, 4. Company verified berhasil membuat Driver, tersimpan di users + driver_profiles dengan password ter-hash", async () => {
    driverEmailA = `driver.a.${runId}@example.com`;
    const driverUsername = `driver_a_${runId}`;
    const simNumber = `SIM-A-${runId.toUpperCase()}`;

    const res = await fetch(`${baseUrl}/api/drivers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        username: driverUsername,
        email: driverEmailA,
        initial_password: driverInitialPassword,
        full_name: "Budi Pengemudi",
        phone_number: "+62 812 9988 7766",
        license_number: simNumber.toLowerCase(),
        license_type: "B1_UMUM",
        license_expires_at: "2028-12-31",
      }),
    });

    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.success, true);

    const driver = body.data.driver;
    driverIdA = driver.id;
    driverUserIdA = driver.user_id;
    createdDriverProfileIds.push(driverIdA);
    createdUserIds.push(driverUserIdA);

    assert.equal(driver.company_id, companyAId);
    assert.equal(driver.username, driverUsername);
    assert.equal(driver.email, driverEmailA);
    assert.equal(driver.is_active, true);
    assert.equal(driver.license_number, simNumber);
    assert.equal(driver.license_type, "B1_UMUM");
    assert.equal(driver.license_expires_at, "2028-12-31");
    assert.equal("password_hash" in driver, false);

    // Verifikasi langsung di PostgreSQL
    const pool = getDatabasePool();
    const userDb = await pool.query(
      "SELECT account_type, is_active, password_hash FROM users WHERE id = $1",
      [driverUserIdA]
    );
    assert.equal(userDb.rows.length, 1);
    assert.equal(userDb.rows[0].account_type, "driver");
    assert.equal(userDb.rows[0].is_active, true);
    assert.notEqual(userDb.rows[0].password_hash, driverInitialPassword);
    assert.ok(userDb.rows[0].password_hash.startsWith("$2"));
    assert.equal(
      await bcrypt.compare(driverInitialPassword, userDb.rows[0].password_hash),
      true
    );

    const profileDb = await pool.query(
      "SELECT company_id, full_name, license_number, license_type FROM driver_profiles WHERE id = $1",
      [driverIdA]
    );
    assert.equal(profileDb.rows.length, 1);
    assert.equal(profileDb.rows[0].company_id, companyAId);
    assert.equal(profileDb.rows[0].full_name, "Budi Pengemudi");
    assert.equal(profileDb.rows[0].license_number, simNumber);
  });

  it("5 & 11. Driver berhasil login, /api/auth/me mengembalikan driver_profile, dan Driver ditolak mengelola Driver", async () => {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: driverEmailA,
        password: driverInitialPassword,
      }),
    });
    assert.equal(loginRes.status, 200);
    driverCookieA = extractCookie(loginRes);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: driverCookieA },
    });
    const meBody = await meRes.json();
    assert.equal(meRes.status, 200);
    assert.equal(meBody.data.user.account_type, "driver");
    assert.equal(meBody.data.profile_completed, true);
    assert.equal(meBody.data.driver_profile.full_name, "Budi Pengemudi");
    assert.equal(
      meBody.data.driver_profile.company_name,
      `PT Driver A ${runId}`
    );
    assert.equal(
      meBody.data.driver_profile.license_number,
      `SIM-A-${runId.toUpperCase()}`
    );

    // Driver tidak boleh mengakses endpoint pengelolaan Driver
    const drvListRes = await fetch(`${baseUrl}/api/drivers`, {
      headers: { Cookie: driverCookieA },
    });
    assert.equal(drvListRes.status, 403);

    const drvPostRes = await fetch(`${baseUrl}/api/drivers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: driverCookieA,
      },
      body: JSON.stringify({}),
    });
    assert.equal(drvPostRes.status, 403);
  });

  it("6. Company dapat mengedit profil Driver dan field terlindungi ditolak", async () => {
    const protectedRes = await fetch(`${baseUrl}/api/drivers/${driverIdA}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({ company_id: companyBId }),
    });
    assert.equal(protectedRes.status, 403);

    const updateRes = await fetch(`${baseUrl}/api/drivers/${driverIdA}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        full_name: "Budi Santoso Updated",
        phone_number: "+62 813 1111 2222",
        license_type: "B2_UMUM",
        license_expires_at: "2029-06-30",
      }),
    });
    const updateBody = await updateRes.json();
    assert.equal(updateRes.status, 200);
    assert.equal(updateBody.data.driver.full_name, "Budi Santoso Updated");
    assert.equal(updateBody.data.driver.license_type, "B2_UMUM");
    assert.equal(updateBody.data.driver.license_expires_at, "2029-06-30");

    // Verifikasi pencarian & summary pada GET /api/drivers
    const searchRes = await fetch(
      `${baseUrl}/api/drivers?search=${encodeURIComponent("Santoso")}&status=active`,
      { headers: { Cookie: companyACookie } }
    );
    const searchBody = await searchRes.json();
    assert.equal(searchRes.status, 200);
    assert.equal(searchBody.data.summary.total, 1);
    assert.equal(searchBody.data.summary.active, 1);
    assert.equal(searchBody.data.drivers.length, 1);
  });

  it("10. Company B tidak dapat melihat atau mengubah Driver milik Company A", async () => {
    const listBRes = await fetch(`${baseUrl}/api/drivers`, {
      headers: { Cookie: companyBCookie },
    });
    const listBBody = await listBRes.json();
    assert.equal(listBRes.status, 200);
    assert.equal(listBBody.data.drivers.length, 0);

    const getBRes = await fetch(`${baseUrl}/api/drivers/${driverIdA}`, {
      headers: { Cookie: companyBCookie },
    });
    assert.equal(getBRes.status, 404);

    const patchBRes = await fetch(`${baseUrl}/api/drivers/${driverIdA}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyBCookie,
      },
      body: JSON.stringify({ full_name: "Hijacked" }),
    });
    assert.equal(patchBRes.status, 404);

    const statusBRes = await fetch(
      `${baseUrl}/api/drivers/${driverIdA}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: companyBCookie,
        },
        body: JSON.stringify({ status: "inactive" }),
      }
    );
    assert.equal(statusBRes.status, 404);
  });

  it("7 & 8. Company dapat menonaktifkan Driver (Driver gagal login), lalu mengaktifkannya kembali (Driver bisa login)", async () => {
    const deactivateRes = await fetch(
      `${baseUrl}/api/drivers/${driverIdA}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: companyACookie,
        },
        body: JSON.stringify({ status: "inactive" }),
      }
    );
    const deactivateBody = await deactivateRes.json();
    assert.equal(deactivateRes.status, 200);
    assert.equal(deactivateBody.data.driver.is_active, false);

    // Driver nonaktif tidak bisa login dan token lama juga ditolak
    const failedLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: driverEmailA,
        password: driverInitialPassword,
      }),
    });
    const failedLoginBody = await failedLoginRes.json();
    assert.equal(failedLoginRes.status, 403);
    assert.equal(failedLoginBody.error.code, "ACCOUNT_INACTIVE");

    const blockedMeRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: driverCookieA },
    });
    assert.equal(blockedMeRes.status, 403);

    // Aktifkan kembali Driver
    const activateRes = await fetch(
      `${baseUrl}/api/drivers/${driverIdA}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: companyACookie,
        },
        body: JSON.stringify({ status: "active" }),
      }
    );
    const activateBody = await activateRes.json();
    assert.equal(activateRes.status, 200);
    assert.equal(activateBody.data.driver.is_active, true);

    const reLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: driverEmailA,
        password: driverInitialPassword,
      }),
    });
    assert.equal(reLoginRes.status, 200);
  });
});
