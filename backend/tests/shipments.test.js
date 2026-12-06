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
const createdShipmentIds = [];

let server;
let baseUrl;

let pendingCompanyCookie = "";
let pendingCompanyId = "";
let verifiedCompanyCookie = "";
let companyBCookie = "";
let driverCookie = "";
let superAdminCookie = "";

let primaryShipmentId = "";
let secondaryShipmentId = "";

function extractCookie(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  assert.ok(setCookies.length > 0, "Expected Set-Cookie header");
  return setCookies[0].split(";")[0];
}

async function setupCompany(suffix, companyName, markVerified) {
  const username = `shp_comp_${suffix}_${runId}`;
  const email = `shp_comp_${suffix}_${runId}@example.com`;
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
      industry_category: "Manufaktur & Distribusi",
      address: `Jl. Pengiriman ${suffix} No. 10, Jakarta`,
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

describe("Nexus Load Shipment Management", () => {
  before(async () => {
    const app = createApp();

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const compPending = await setupCompany("p", `PT Pending Ship ${runId}`, false);
    pendingCompanyCookie = compPending.cookie;
    pendingCompanyId = compPending.companyId;

    const compVerified = await setupCompany("v", `PT Verified Ship ${runId}`, true);
    verifiedCompanyCookie = compVerified.cookie;

    const compB = await setupCompany("b", `PT Other Ship ${runId}`, true);
    companyBCookie = compB.cookie;

    // Setup Driver user
    const driverUsername = `shp_drv_${runId}`;
    const driverEmail = `shp_drv_${runId}@example.com`;
    const driverPassword = "DriverPassword123!";
    const drvRes = await fetch(`${baseUrl}/api/drivers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: verifiedCompanyCookie,
      },
      body: JSON.stringify({
        username: driverUsername,
        email: driverEmail,
        initial_password: driverPassword,
        full_name: `Driver Ship ${runId}`,
        phone_number: "+62 812 5555 6666",
        license_number: `SIM-SHP-${runId}`,
        license_type: "B1_UMUM",
        license_expires_at: "2029-12-31",
      }),
    });
    const drvBody = await drvRes.json();
    assert.equal(drvRes.status, 201);
    createdDriverProfileIds.push(drvBody.data.driver.id);
    createdUserIds.push(drvBody.data.driver.user_id);

    const drvLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: driverEmail, password: driverPassword }),
    });
    assert.equal(drvLoginRes.status, 200);
    driverCookie = extractCookie(drvLoginRes);

    // Setup Super Admin user
    const pool = getDatabasePool();
    const adminPassword = "SuperAdminPassword123!";
    const adminHash = await bcrypt.hash(adminPassword, 10);
    const adminEmail = `shp_admin_${runId}@example.com`;
    const adminRes = await pool.query(
      `INSERT INTO users (username, email, password_hash, account_type, is_active)
       VALUES ($1, $2, $3, 'super_admin', TRUE)
       RETURNING id`,
      [`shp_admin_${runId}`, adminEmail, adminHash]
    );
    createdUserIds.push(adminRes.rows[0].id);

    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: adminEmail, password: adminPassword }),
    });
    assert.equal(adminLoginRes.status, 200);
    superAdminCookie = extractCookie(adminLoginRes);
  });

  after(async () => {
    const pool = getDatabasePool();

    if (createdShipmentIds.length > 0) {
      await pool.query(
        "DELETE FROM shipment_requests WHERE id = ANY($1::uuid[])",
        [createdShipmentIds]
      );
    }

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

  it("1 & 2. Company pending berhasil membuat shipment request (status open) dan data tersimpan di PostgreSQL", async () => {
    const createRes = await fetch(`${baseUrl}/api/shipments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: pendingCompanyCookie,
      },
      body: JSON.stringify({
        origin_location: "Cikarang, Bekasi",
        destination_location: "Tanjung Perak, Surabaya",
        pickup_scheduled_at: "2027-08-10T08:00:00.000Z",
        delivery_deadline_at: "2027-08-11T18:00:00.000Z",
        cargo_type: "Electronics",
        weight_kg: 3200.5,
        volume_m3: 14.25,
        required_vehicle_type: "CDD Box",
        notes: "Muatan palet rapi, butuh terpal anti air.",
      }),
    });

    const createBody = await createRes.json();
    assert.equal(createRes.status, 201);
    assert.equal(createBody.success, true);
    assert.equal(createBody.data.shipment.status, "open");
    assert.equal(createBody.data.shipment.requester_company_id, pendingCompanyId);
    assert.equal(createBody.data.shipment.weight_kg, 3200.5);
    assert.equal(createBody.data.shipment.volume_m3, 14.25);

    primaryShipmentId = createBody.data.shipment.id;
    createdShipmentIds.push(primaryShipmentId);

    // Verifikasi langsung di PostgreSQL
    const pool = getDatabasePool();
    const dbRes = await pool.query(
      "SELECT requester_company_id, status, cargo_type, weight_kg, volume_m3 FROM shipment_requests WHERE id = $1",
      [primaryShipmentId]
    );
    assert.equal(dbRes.rowCount, 1);
    assert.equal(dbRes.rows[0].requester_company_id, pendingCompanyId);
    assert.equal(dbRes.rows[0].status, "open");
    assert.equal(dbRes.rows[0].cargo_type, "Electronics");

    // Proteksi status dan requester_company_id dari frontend
    const protectedStatusRes = await fetch(`${baseUrl}/api/shipments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: pendingCompanyCookie,
      },
      body: JSON.stringify({
        origin_location: "Jakarta",
        destination_location: "Bandung",
        pickup_scheduled_at: "2027-08-12T08:00:00.000Z",
        delivery_deadline_at: "2027-08-12T16:00:00.000Z",
        cargo_type: "General Cargo",
        weight_kg: 500,
        volume_m3: 3,
        status: "matched",
      }),
    });
    assert.equal(protectedStatusRes.status, 403);
  });

  it("3 & 4. Company dapat melihat daftar permintaannya, ringkasan, pencarian lokasi, dan filter status", async () => {
    // Buat shipment kedua untuk menguji filter & pencarian
    const secondRes = await fetch(`${baseUrl}/api/shipments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: pendingCompanyCookie,
      },
      body: JSON.stringify({
        origin_location: "Semarang",
        destination_location: "Denpasar",
        pickup_scheduled_at: "2027-09-01T07:00:00.000Z",
        delivery_deadline_at: "2027-09-02T19:00:00.000Z",
        cargo_type: "Frozen Goods",
        weight_kg: 1800,
        volume_m3: 8.5,
      }),
    });
    const secondBody = await secondRes.json();
    assert.equal(secondRes.status, 201);
    secondaryShipmentId = secondBody.data.shipment.id;
    createdShipmentIds.push(secondaryShipmentId);

    const listRes = await fetch(`${baseUrl}/api/shipments`, {
      headers: { Cookie: pendingCompanyCookie },
    });
    const listBody = await listRes.json();
    assert.equal(listRes.status, 200);
    assert.equal(listBody.data.summary.total, 2);
    assert.equal(listBody.data.summary.open, 2);
    assert.equal(listBody.data.shipments.length, 2);

    const searchRes = await fetch(
      `${baseUrl}/api/shipments?search=Surabaya&status=open`,
      {
        headers: { Cookie: pendingCompanyCookie },
      }
    );
    const searchBody = await searchRes.json();
    assert.equal(searchRes.status, 200);
    assert.equal(searchBody.data.shipments.length, 1);
    assert.equal(searchBody.data.shipments[0].id, primaryShipmentId);
  });

  it("5. Company dapat mengedit permintaan berstatus open", async () => {
    const patchRes = await fetch(`${baseUrl}/api/shipments/${primaryShipmentId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: pendingCompanyCookie,
      },
      body: JSON.stringify({
        weight_kg: 3500,
        notes: "Pembaruan berat menjadi 3.5 ton.",
        required_vehicle_type: "Wingbox",
      }),
    });
    const patchBody = await patchRes.json();
    assert.equal(patchRes.status, 200);
    assert.equal(patchBody.data.shipment.weight_kg, 3500);
    assert.equal(patchBody.data.shipment.required_vehicle_type, "Wingbox");

    // Menolak upaya pengubahan pemilik
    const hijackOwnerRes = await fetch(
      `${baseUrl}/api/shipments/${primaryShipmentId}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: pendingCompanyCookie,
        },
        body: JSON.stringify({
          requester_company_id: crypto.randomUUID(),
        }),
      }
    );
    assert.equal(hijackOwnerRes.status, 403);
  });

  it("6. Company dapat membatalkan permintaan open, dan status non-open tidak dapat diedit atau dibatalkan lagi", async () => {
    const cancelRes = await fetch(
      `${baseUrl}/api/shipments/${secondaryShipmentId}/cancel`,
      {
        method: "PATCH",
        headers: { Cookie: pendingCompanyCookie },
      }
    );
    const cancelBody = await cancelRes.json();
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelBody.data.shipment.status, "cancelled");

    // Edit & cancel ulang pada shipment yang sudah cancelled -> 409
    const editCancelledRes = await fetch(
      `${baseUrl}/api/shipments/${secondaryShipmentId}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: pendingCompanyCookie,
        },
        body: JSON.stringify({ weight_kg: 1900 }),
      }
    );
    assert.equal(editCancelledRes.status, 409);

    const reCancelRes = await fetch(
      `${baseUrl}/api/shipments/${secondaryShipmentId}/cancel`,
      {
        method: "PATCH",
        headers: { Cookie: pendingCompanyCookie },
      }
    );
    assert.equal(reCancelRes.status, 409);
  });

  it("7 & 8. Deadline, berat, dan volume tidak valid ditolak dengan HTTP 400", async () => {
    // 7. Deadline <= pickup
    const invalidDeadlineRes = await fetch(`${baseUrl}/api/shipments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: pendingCompanyCookie,
      },
      body: JSON.stringify({
        origin_location: "Jakarta",
        destination_location: "Bandung",
        pickup_scheduled_at: "2027-10-01T10:00:00.000Z",
        delivery_deadline_at: "2027-10-01T08:00:00.000Z",
        cargo_type: "General Cargo",
        weight_kg: 1000,
        volume_m3: 5,
      }),
    });
    const invalidDeadlineBody = await invalidDeadlineRes.json();
    assert.equal(invalidDeadlineRes.status, 400);
    assert.equal(invalidDeadlineBody.error.code, "INVALID_DELIVERY_DEADLINE");

    // 8a. Berat <= 0
    const invalidWeightRes = await fetch(`${baseUrl}/api/shipments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: pendingCompanyCookie,
      },
      body: JSON.stringify({
        origin_location: "Jakarta",
        destination_location: "Bandung",
        pickup_scheduled_at: "2027-10-01T10:00:00.000Z",
        delivery_deadline_at: "2027-10-01T18:00:00.000Z",
        cargo_type: "General Cargo",
        weight_kg: 0,
        volume_m3: 5,
      }),
    });
    const invalidWeightBody = await invalidWeightRes.json();
    assert.equal(invalidWeightRes.status, 400);
    assert.equal(invalidWeightBody.error.code, "INVALID_WEIGHT");

    // 8b. Volume <= 0
    const invalidVolumeRes = await fetch(`${baseUrl}/api/shipments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: pendingCompanyCookie,
      },
      body: JSON.stringify({
        origin_location: "Jakarta",
        destination_location: "Bandung",
        pickup_scheduled_at: "2027-10-01T10:00:00.000Z",
        delivery_deadline_at: "2027-10-01T18:00:00.000Z",
        cargo_type: "General Cargo",
        weight_kg: 500,
        volume_m3: -2,
      }),
    });
    const invalidVolumeBody = await invalidVolumeRes.json();
    assert.equal(invalidVolumeRes.status, 400);
    assert.equal(invalidVolumeBody.error.code, "INVALID_VOLUME");
  });

  it("9. Company A tidak dapat mengakses, mengedit, atau membatalkan shipment milik Company B", async () => {
    const detailRes = await fetch(`${baseUrl}/api/shipments/${primaryShipmentId}`, {
      headers: { Cookie: companyBCookie },
    });
    assert.equal(detailRes.status, 404);

    const patchRes = await fetch(`${baseUrl}/api/shipments/${primaryShipmentId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyBCookie,
      },
      body: JSON.stringify({ weight_kg: 999 }),
    });
    assert.equal(patchRes.status, 404);

    const cancelRes = await fetch(
      `${baseUrl}/api/shipments/${primaryShipmentId}/cancel`,
      {
        method: "PATCH",
        headers: { Cookie: companyBCookie },
      }
    );
    assert.equal(cancelRes.status, 404);
  });

  it("10. Driver dan Super Admin tidak dapat menggunakan endpoint Company Shipment (HTTP 403)", async () => {
    for (const cookie of [driverCookie, superAdminCookie]) {
      const listRes = await fetch(`${baseUrl}/api/shipments`, {
        headers: { Cookie: cookie },
      });
      assert.equal(listRes.status, 403);

      const postRes = await fetch(`${baseUrl}/api/shipments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
        },
        body: JSON.stringify({
          origin_location: "Jakarta",
          destination_location: "Bandung",
          pickup_scheduled_at: "2027-10-01T10:00:00.000Z",
          delivery_deadline_at: "2027-10-01T18:00:00.000Z",
          cargo_type: "General Cargo",
          weight_kg: 100,
          volume_m3: 1,
        }),
      });
      assert.equal(postRes.status, 403);
    }
  });
});
