import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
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
const createdVehicleIds = [];

let server;
let baseUrl;
let companyACookie = "";
let companyAId = "";
let companyBCookie = "";
let companyBId = "";
let vehicleAId = "";
let plateA = "";

function extractCookie(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  assert.ok(setCookies.length > 0, "Expected Set-Cookie header");
  return setCookies[0].split(";")[0];
}

async function registerLoginAndOnboard(suffix, companyName) {
  const username = `flt_${suffix}_${runId}`;
  const email = `flt_${suffix}_${runId}@example.com`;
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
      address: `Jl. Armada ${suffix} No. 10, Jakarta`,
    }),
  });
  const onboardBody = await onboardRes.json();
  assert.equal(onboardRes.status, 201);
  assert.equal(onboardBody.data.company.verification_status, "pending");
  createdCompanyIds.push(onboardBody.data.company.id);

  return { cookie, companyId: onboardBody.data.company.id };
}

describe("Nexus Load Fleet Management (Vehicles)", () => {
  before(async () => {
    const app = createApp();

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const a = await registerLoginAndOnboard("a", `PT Armada A ${runId}`);
    companyACookie = a.cookie;
    companyAId = a.companyId;

    const b = await registerLoginAndOnboard("b", `PT Armada B ${runId}`);
    companyBCookie = b.cookie;
    companyBId = b.companyId;
  });

  after(async () => {
    const pool = getDatabasePool();

    if (createdVehicleIds.length > 0) {
      await pool.query("DELETE FROM vehicles WHERE id = ANY($1::uuid[])", [
        createdVehicleIds,
      ]);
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

  it("1, 2, 7. Perusahaan pending dapat menambahkan kendaraan dan data tersimpan di PostgreSQL", async () => {
    plateA = `B ${runId.slice(0, 4).toUpperCase()} NL`;

    const res = await fetch(`${baseUrl}/api/vehicles`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        plate_number: plateA.toLowerCase(),
        vehicle_type: "CDD Box",
        max_weight_kg: 4500,
        max_volume_m3: 18.5,
        allowed_cargo_types: ["General Cargo", "Food & Beverage"],
      }),
    });

    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.success, true);

    const vehicle = body.data.vehicle;
    vehicleAId = vehicle.id;
    createdVehicleIds.push(vehicleAId);

    assert.equal(vehicle.company_id, companyAId);
    assert.equal(vehicle.plate_number, plateA);
    assert.equal(vehicle.status, "active");
    assert.equal(vehicle.inspection_status, "unknown");
    assert.equal(vehicle.max_weight_kg, 4500);
    assert.equal(vehicle.max_volume_m3, 18.5);
    assert.deepEqual(vehicle.allowed_cargo_types, [
      "General Cargo",
      "Food & Beverage",
    ]);

    // Verifikasi langsung di PostgreSQL
    const pool = getDatabasePool();
    const dbRes = await pool.query(
      "SELECT company_id, plate_number, status, inspection_status FROM vehicles WHERE id = $1",
      [vehicleAId]
    );
    assert.equal(dbRes.rows.length, 1);
    assert.equal(dbRes.rows[0].company_id, companyAId);
    assert.equal(dbRes.rows[0].status, "active");
    assert.equal(dbRes.rows[0].inspection_status, "unknown");
  });

  it("8. inspection_status tidak dapat ditentukan atau diubah langsung oleh Company", async () => {
    const postRes = await fetch(`${baseUrl}/api/vehicles`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        plate_number: `B ${runId.slice(4, 8).toUpperCase()} XX`,
        vehicle_type: "Fuso",
        max_weight_kg: 8000,
        max_volume_m3: 30,
        allowed_cargo_types: ["Industrial Goods"],
        inspection_status: "fit",
      }),
    });
    const postBody = await postRes.json();
    assert.equal(postRes.status, 403);
    assert.equal(postBody.error.code, "INSPECTION_STATUS_RESTRICTED");

    const patchRes = await fetch(`${baseUrl}/api/vehicles/${vehicleAId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({ inspection_status: "fit" }),
    });
    const patchBody = await patchRes.json();
    assert.equal(patchRes.status, 403);
    assert.equal(patchBody.error.code, "INSPECTION_STATUS_RESTRICTED");
  });

  it("9. Nomor polisi duplikat (case-insensitive) ditolak dengan HTTP 409", async () => {
    const res = await fetch(`${baseUrl}/api/vehicles`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyBCookie,
      },
      body: JSON.stringify({
        plate_number: plateA.toLowerCase(),
        vehicle_type: "Wingbox",
        max_weight_kg: 10000,
        max_volume_m3: 45,
        allowed_cargo_types: ["General Cargo"],
      }),
    });

    const body = await res.json();
    assert.equal(res.status, 409);
    assert.equal(body.error.code, "PLATE_NUMBER_ALREADY_EXISTS");
  });

  it("3. Perusahaan dapat melihat daftar, pencarian, filter, dan detail kendaraannya sendiri", async () => {
    const listRes = await fetch(
      `${baseUrl}/api/vehicles?search=${encodeURIComponent(plateA.slice(2, 6))}&status=active`,
      { headers: { Cookie: companyACookie } }
    );
    const listBody = await listRes.json();

    assert.equal(listRes.status, 200);
    assert.equal(listBody.data.summary.total, 1);
    assert.equal(listBody.data.summary.active, 1);
    assert.equal(listBody.data.vehicles.length, 1);
    assert.equal(listBody.data.vehicles[0].id, vehicleAId);

    const detailRes = await fetch(`${baseUrl}/api/vehicles/${vehicleAId}`, {
      headers: { Cookie: companyACookie },
    });
    const detailBody = await detailRes.json();
    assert.equal(detailRes.status, 200);
    assert.equal(detailBody.data.vehicle.plate_number, plateA);
  });

  it("4. Perusahaan dapat mengubah informasi kendaraannya sendiri", async () => {
    const res = await fetch(`${baseUrl}/api/vehicles/${vehicleAId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        vehicle_type: "CDD Long Box",
        max_weight_kg: 5200,
        allowed_cargo_types: ["General Cargo", "Electronics", "Medical Supplies"],
      }),
    });

    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.data.vehicle.vehicle_type, "CDD Long Box");
    assert.equal(body.data.vehicle.max_weight_kg, 5200);
    assert.equal(body.data.vehicle.inspection_status, "unknown");
    assert.equal(body.data.vehicle.company_id, companyAId);
    assert.deepEqual(body.data.vehicle.allowed_cargo_types, [
      "General Cargo",
      "Electronics",
      "Medical Supplies",
    ]);
  });

  it("6. Perusahaan lain tidak dapat melihat atau mengubah kendaraan milik Company A", async () => {
    const listBRes = await fetch(`${baseUrl}/api/vehicles`, {
      headers: { Cookie: companyBCookie },
    });
    const listBBody = await listBRes.json();
    assert.equal(listBRes.status, 200);
    assert.equal(listBBody.data.vehicles.length, 0);
    assert.notEqual(listBBody.data.company.id, companyAId);
    assert.equal(listBBody.data.company.id, companyBId);

    const detailRes = await fetch(`${baseUrl}/api/vehicles/${vehicleAId}`, {
      headers: { Cookie: companyBCookie },
    });
    assert.equal(detailRes.status, 404);

    const patchRes = await fetch(`${baseUrl}/api/vehicles/${vehicleAId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyBCookie,
      },
      body: JSON.stringify({ vehicle_type: "Hijacked" }),
    });
    assert.equal(patchRes.status, 404);

    const statusRes = await fetch(`${baseUrl}/api/vehicles/${vehicleAId}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyBCookie,
      },
      body: JSON.stringify({ status: "inactive" }),
    });
    assert.equal(statusRes.status, 404);
  });

  it("5. Perusahaan dapat mengubah status operasional dan kendaraan retired tidak dapat diaktifkan kembali", async () => {
    // active -> in_maintenance
    const maintRes = await fetch(`${baseUrl}/api/vehicles/${vehicleAId}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({ status: "in_maintenance" }),
    });
    const maintBody = await maintRes.json();
    assert.equal(maintRes.status, 200);
    assert.equal(maintBody.data.vehicle.status, "in_maintenance");

    // in_maintenance -> retired
    const retireRes = await fetch(`${baseUrl}/api/vehicles/${vehicleAId}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({ status: "retired" }),
    });
    const retireBody = await retireRes.json();
    assert.equal(retireRes.status, 200);
    assert.equal(retireBody.data.vehicle.status, "retired");

    // retired -> active (harus ditolak)
    const reactivateRes = await fetch(
      `${baseUrl}/api/vehicles/${vehicleAId}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: companyACookie,
        },
        body: JSON.stringify({ status: "active" }),
      }
    );
    const reactivateBody = await reactivateRes.json();
    assert.equal(reactivateRes.status, 409);
    assert.equal(reactivateBody.error.code, "VEHICLE_RETIRED_FINAL");
  });
});
