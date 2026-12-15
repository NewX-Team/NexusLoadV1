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
const createdVehicleIds = [];
const createdDriverProfileIds = [];
const createdTripIds = [];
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

    if (createdTripIds.length > 0) {
      await pool.query(
        "DELETE FROM bookings WHERE trip_id = ANY($1::uuid[])",
        [createdTripIds]
      );
      await pool.query(
        "DELETE FROM ai_recommendations WHERE trip_id = ANY($1::uuid[])",
        [createdTripIds]
      );
      await pool.query(
        "DELETE FROM trip_reports WHERE trip_id = ANY($1::uuid[])",
        [createdTripIds]
      );
      await pool.query("DELETE FROM trips WHERE id = ANY($1::uuid[])", [
        createdTripIds,
      ]);
    }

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

  it("11 & 12. Shipment list & detail menampilkan interested_providers_count, interested_offers, matching_return_trips (Trip 2 saja), kompatibel booking, dan tanpa kontak driver", async () => {
    const pool = getDatabasePool();

    const requester = await setupCompany("int_req", `PT Int Requester ${runId}`, true);
    const providerA = await setupCompany("int_pa", `PT Int Provider A ${runId}`, true);
    const providerB = await setupCompany("int_pb", `PT Int Provider B ${runId}`, true);
    const outsider = await setupCompany("int_out", `PT Int Outsider ${runId}`, true);

    async function createTripFixture({
      cookie,
      companyId,
      plateSuffix,
      vehicleType,
      origin,
      destination,
      dep,
      arr,
      offeredWeight,
      offeredVolume,
      tripStatus = "scheduled",
    }) {
      const vehRes = await fetch(`${baseUrl}/api/vehicles`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          plate_number: `L ${plateSuffix} ${runId.slice(0, 2).toUpperCase()}`,
          vehicle_type: vehicleType,
          max_weight_kg: Math.max(offeredWeight, 12000),
          max_volume_m3: Math.max(offeredVolume, 45),
          allowed_cargo_types: ["General Cargo", "Electronics"],
        }),
      });
      const vehBody = await vehRes.json();
      assert.equal(vehRes.status, 201);
      const vehicleId = vehBody.data.vehicle.id;
      createdVehicleIds.push(vehicleId);

      const drvEmail = `shp_drv_${plateSuffix}_${runId}@example.com`;
      const drvRes = await fetch(`${baseUrl}/api/drivers`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          username: `shp_drv_${plateSuffix}_${runId}`,
          email: drvEmail,
          initial_password: "DriverPassword123!",
          full_name: `RAHASIA Driver ${plateSuffix}`,
          phone_number: "+6281199998888",
          license_number: `SIM-PRIV-${plateSuffix}-${runId}`,
          license_type: "B1_UMUM",
          license_expires_at: "2030-12-31",
        }),
      });
      const drvBody = await drvRes.json();
      assert.equal(drvRes.status, 201);
      createdDriverProfileIds.push(drvBody.data.driver.id);
      createdUserIds.push(drvBody.data.driver.user_id);

      const tripRes = await fetch(`${baseUrl}/api/trips`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({
          vehicle_id: vehicleId,
          driver_user_id: drvBody.data.driver.user_id,
          origin_location: origin,
          destination_location: destination,
          planned_departure_at: dep,
          planned_arrival_at: arr,
          offered_weight_kg: offeredWeight,
          offered_volume_m3: offeredVolume,
        }),
      });
      const tripBody = await tripRes.json();
      assert.equal(tripRes.status, 201);
      const tripId = tripBody.data.trip.id;
      createdTripIds.push(tripId);

      const pubRes = await fetch(`${baseUrl}/api/trips/${tripId}/publish`, {
        method: "POST",
        headers: { Cookie: cookie },
      });
      assert.equal(pubRes.status, 200);

      if (tripStatus !== "scheduled") {
        await pool.query("UPDATE trips SET status = $1 WHERE id = $2", [
          tripStatus,
          tripId,
        ]);
      }

      return { tripId, vehicleId, companyId };
    }

    // Buat 2 shipment open milik requester (Jakarta -> Surabaya) dan 1 non-open shipment
    const openShipRes = await fetch(`${baseUrl}/api/shipments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: requester.cookie },
      body: JSON.stringify({
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        pickup_scheduled_at: "2029-06-10T18:00:00.000Z",
        delivery_deadline_at: "2029-06-11T22:00:00.000Z",
        cargo_type: "General Cargo",
        weight_kg: 3000,
        volume_m3: 10,
        required_vehicle_type: "Wingbox",
      }),
    });
    const openShipBody = await openShipRes.json();
    assert.equal(openShipRes.status, 201);
    const openShipId = openShipBody.data.shipment.id;
    createdShipmentIds.push(openShipId);

    const zeroShipRes = await fetch(`${baseUrl}/api/shipments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: requester.cookie },
      body: JSON.stringify({
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        pickup_scheduled_at: "2029-06-10T18:00:00.000Z",
        delivery_deadline_at: "2029-06-11T22:00:00.000Z",
        cargo_type: "General Cargo",
        weight_kg: 2000,
        volume_m3: 8,
      }),
    });
    const zeroShipBody = await zeroShipRes.json();
    const zeroShipId = zeroShipBody.data.shipment.id;
    createdShipmentIds.push(zeroShipId);

    const closedShipRes = await fetch(`${baseUrl}/api/shipments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: requester.cookie },
      body: JSON.stringify({
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        pickup_scheduled_at: "2029-06-10T18:00:00.000Z",
        delivery_deadline_at: "2029-06-11T22:00:00.000Z",
        cargo_type: "General Cargo",
        weight_kg: 1500,
        volume_m3: 6,
      }),
    });
    const closedShipBody = await closedShipRes.json();
    const closedShipId = closedShipBody.data.shipment.id;
    createdShipmentIds.push(closedShipId);
    await pool.query(
      "UPDATE shipment_requests SET status = 'matched' WHERE id = $1",
      [closedShipId]
    );

    // Provider A: Trip 1A & Trip 1A_alt (Surabaya -> Jakarta), ditambah berbagai kandidat Trip 2
    const paTrip1A = await createTripFixture({
      cookie: providerA.cookie,
      companyId: providerA.companyId,
      plateSuffix: "1001",
      vehicleType: "Wingbox",
      origin: "Surabaya",
      destination: "Jakarta",
      dep: "2029-06-10T06:00:00.000Z",
      arr: "2029-06-10T16:00:00.000Z",
      offeredWeight: 8000,
      offeredVolume: 30,
    });
    const paTrip1B = await createTripFixture({
      cookie: providerA.cookie,
      companyId: providerA.companyId,
      plateSuffix: "1002",
      vehicleType: "Wingbox",
      origin: "Surabaya",
      destination: "Jakarta",
      dep: "2029-06-10T07:00:00.000Z",
      arr: "2029-06-10T17:00:00.000Z",
      offeredWeight: 8000,
      offeredVolume: 30,
    });

    // Trip 2 valid milik Provider A (offered 5000kg / 20m3, lalu ada booking confirmed 1500kg / 5m3 -> sisa 3500kg / 15m3 >= 3000kg / 10m3)
    const paValidTrip2 = await createTripFixture({
      cookie: providerA.cookie,
      companyId: providerA.companyId,
      plateSuffix: "2001",
      vehicleType: "Wingbox",
      origin: "Jakarta",
      destination: "Surabaya",
      dep: "2029-06-10T20:00:00.000Z",
      arr: "2029-06-11T10:00:00.000Z",
      offeredWeight: 5000,
      offeredVolume: 20,
    });

    const fillerShip = await fetch(`${baseUrl}/api/shipments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: outsider.cookie },
      body: JSON.stringify({
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        pickup_scheduled_at: "2029-06-10T19:00:00.000Z",
        delivery_deadline_at: "2029-06-11T15:00:00.000Z",
        cargo_type: "General Cargo",
        weight_kg: 1500,
        volume_m3: 5,
      }),
    });
    const fillerShipId = (await fillerShip.json()).data.shipment.id;
    createdShipmentIds.push(fillerShipId);
    await pool.query(
      `INSERT INTO bookings (
         trip_id, shipment_request_id, provider_company_id, requester_company_id,
         status, allocated_weight_kg, allocated_volume_m3, agreed_at
       ) VALUES ($1, $2, $3, $4, 'confirmed', 1500, 5, NOW())`,
      [paValidTrip2.tripId, fillerShipId, providerA.companyId, outsider.companyId]
    );

    // Trip 2 invalid: kapasitas sisa kurang (offered 4000, confirmed 2000 -> sisa 2000 < 3000)
    const paLowCapTrip2 = await createTripFixture({
      cookie: providerA.cookie,
      companyId: providerA.companyId,
      plateSuffix: "2002",
      vehicleType: "Wingbox",
      origin: "Jakarta",
      destination: "Surabaya",
      dep: "2029-06-10T21:00:00.000Z",
      arr: "2029-06-11T11:00:00.000Z",
      offeredWeight: 4000,
      offeredVolume: 20,
    });
    const fillerShip2 = await fetch(`${baseUrl}/api/shipments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: outsider.cookie },
      body: JSON.stringify({
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        pickup_scheduled_at: "2029-06-10T20:00:00.000Z",
        delivery_deadline_at: "2029-06-11T16:00:00.000Z",
        cargo_type: "General Cargo",
        weight_kg: 2000,
        volume_m3: 5,
      }),
    });
    const fillerShip2Id = (await fillerShip2.json()).data.shipment.id;
    createdShipmentIds.push(fillerShip2Id);
    await pool.query(
      `INSERT INTO bookings (
         trip_id, shipment_request_id, provider_company_id, requester_company_id,
         status, allocated_weight_kg, allocated_volume_m3, agreed_at
       ) VALUES ($1, $2, $3, $4, 'confirmed', 2000, 5, NOW())`,
      [paLowCapTrip2.tripId, fillerShip2Id, providerA.companyId, outsider.companyId]
    );

    // Trip 2 invalid: rute beda (Bandung -> Surabaya), jadwal terlambat, vehicle beda (CDD), status in_progress
    await createTripFixture({
      cookie: providerA.cookie,
      companyId: providerA.companyId,
      plateSuffix: "2003",
      vehicleType: "Wingbox",
      origin: "Bandung",
      destination: "Surabaya",
      dep: "2029-06-10T20:00:00.000Z",
      arr: "2029-06-11T10:00:00.000Z",
      offeredWeight: 6000,
      offeredVolume: 25,
    });
    await createTripFixture({
      cookie: providerA.cookie,
      companyId: providerA.companyId,
      plateSuffix: "2004",
      vehicleType: "Wingbox",
      origin: "Jakarta",
      destination: "Surabaya",
      dep: "2029-06-10T20:00:00.000Z",
      arr: "2029-06-12T05:00:00.000Z",
      offeredWeight: 6000,
      offeredVolume: 25,
    });
    await createTripFixture({
      cookie: providerA.cookie,
      companyId: providerA.companyId,
      plateSuffix: "2005",
      vehicleType: "CDD",
      origin: "Jakarta",
      destination: "Surabaya",
      dep: "2029-06-10T20:00:00.000Z",
      arr: "2029-06-11T10:00:00.000Z",
      offeredWeight: 6000,
      offeredVolume: 25,
    });
    await createTripFixture({
      cookie: providerA.cookie,
      companyId: providerA.companyId,
      plateSuffix: "2006",
      vehicleType: "Wingbox",
      origin: "Jakarta",
      destination: "Surabaya",
      dep: "2029-06-10T20:00:00.000Z",
      arr: "2029-06-11T10:00:00.000Z",
      offeredWeight: 6000,
      offeredVolume: 25,
      tripStatus: "in_transit",
    });

    // Trip 2 invalid: scheduled tapi tanpa driver (simulasi data seed SQL)
    const paNoDriverTrip2 = await createTripFixture({
      cookie: providerA.cookie,
      companyId: providerA.companyId,
      plateSuffix: "2007",
      vehicleType: "Wingbox",
      origin: "Jakarta",
      destination: "Surabaya",
      dep: "2029-06-10T20:00:00.000Z",
      arr: "2029-06-11T10:00:00.000Z",
      offeredWeight: 6000,
      offeredVolume: 25,
    });
    await pool.query(
      "UPDATE trips SET driver_user_id = NULL WHERE id = $1",
      [paNoDriverTrip2.tripId]
    );

    // Provider B: Trip 1B (Surabaya -> Jakarta), TIDAK punya Trip 2 yang kompatibel
    const pbTrip1 = await createTripFixture({
      cookie: providerB.cookie,
      companyId: providerB.companyId,
      plateSuffix: "3001",
      vehicleType: "Wingbox",
      origin: "Surabaya",
      destination: "Jakarta",
      dep: "2029-06-10T05:00:00.000Z",
      arr: "2029-06-10T15:00:00.000Z",
      offeredWeight: 8000,
      offeredVolume: 30,
    });

    // Insert AI recommendations:
    // - Provider A: 2 accepted recs on openShipId (distinct providers must still count 1 for A)
    // - Provider B: 1 accepted rec on openShipId
    // - zeroShipId: 1 'suggested' rec (must count 0)
    // - closedShipId: 1 'accepted' rec (must count 0 & interested_offers [])
    await pool.query(
      `INSERT INTO ai_recommendations (
         trip_id, shipment_request_id, recommendation_score, model_version, status
       ) VALUES
         ($1, $2, 0.91, '3.1.0', 'accepted'),
         ($3, $2, 0.85, '3.1.0', 'accepted'),
         ($4, $2, 0.88, '3.1.0', 'accepted'),
         ($1, $5, 0.75, '3.1.0', 'suggested'),
         ($1, $6, 0.90, '3.1.0', 'accepted')`,
      [
        paTrip1A.tripId,
        openShipId,
        paTrip1B.tripId,
        pbTrip1.tripId,
        zeroShipId,
        closedShipId,
      ]
    );

    // 1. Cek GET /api/shipments list
    const listRes = await fetch(`${baseUrl}/api/shipments?limit=50`, {
      headers: { Cookie: requester.cookie },
    });
    const listBody = await listRes.json();
    assert.equal(listRes.status, 200);

    const openItem = listBody.data.shipments.find((s) => s.id === openShipId);
    const zeroItem = listBody.data.shipments.find((s) => s.id === zeroShipId);
    const closedItem = listBody.data.shipments.find((s) => s.id === closedShipId);
    assert.equal(openItem.interested_providers_count, 2); // Provider A + Provider B
    assert.equal(zeroItem.interested_providers_count, 0);
    assert.equal(closedItem.interested_providers_count, 0);

    // 2. Outsider dilarang akses detail
    const outsiderRes = await fetch(`${baseUrl}/api/shipments/${openShipId}`, {
      headers: { Cookie: outsider.cookie },
    });
    assert.equal(outsiderRes.status, 404);

    // 3. Closed shipment detail -> interested_offers = []
    const closedDetailRes = await fetch(
      `${baseUrl}/api/shipments/${closedShipId}`,
      { headers: { Cookie: requester.cookie } }
    );
    const closedDetailBody = await closedDetailRes.json();
    assert.equal(closedDetailRes.status, 200);
    assert.equal(closedDetailBody.data.shipment.interested_providers_count, 0);
    assert.deepEqual(closedDetailBody.data.shipment.interested_offers, []);

    // 4. Open shipment detail -> multi-provider interested_offers + matching_return_trips tepat
    const detailRes = await fetch(`${baseUrl}/api/shipments/${openShipId}`, {
      headers: { Cookie: requester.cookie },
    });
    const detailBody = await detailRes.json();
    assert.equal(detailRes.status, 200);
    assert.equal(detailBody.data.shipment.interested_providers_count, 2);

    const offers = detailBody.data.shipment.interested_offers;
    assert.equal(offers.length, 3);

    const offerA = offers.find(
      (o) => o.provider_company.id === providerA.companyId
    );
    const offerB = offers.find(
      (o) => o.provider_company.id === providerB.companyId
    );
    assert.ok(offerA);
    assert.ok(offerB);
    assert.equal(offerA.offer_status, "interested");
    assert.equal(offerA.matching_return_trips.length, 1);
    assert.equal(offerA.matching_return_trips[0].id, paValidTrip2.tripId);
    assert.equal(offerA.matching_return_trips[0].remaining_weight_kg, 3500);
    assert.equal(offerA.matching_return_trips[0].remaining_volume_m3, 15);
    assert.equal(
      offerA.matching_return_trips[0].vehicle.vehicle_type,
      "Wingbox"
    );
    assert.equal(offerB.matching_return_trips.length, 0);

    // Pastikan Trip 1 tidak muncul di matching_return_trips
    const allTrip2Ids = offers.flatMap((o) =>
      o.matching_return_trips.map((t) => t.id)
    );
    assert.equal(allTrip2Ids.includes(paTrip1A.tripId), false);
    assert.equal(allTrip2Ids.includes(pbTrip1.tripId), false);
    assert.equal(allTrip2Ids.includes(paLowCapTrip2.tripId), false);
    assert.equal(allTrip2Ids.includes(paNoDriverTrip2.tripId), false);

    // 5. Pastikan tidak ada data kontak driver sama sekali
    const forbiddenKeys = [
      "driver_contact",
      "driver_id",
      "driver_profile_id",
      "full_name",
      "phone_number",
      "license_number",
    ];
    const serializedJson = JSON.stringify({ listBody, detailBody });
    for (const key of forbiddenKeys) {
      assert.equal(serializedJson.includes(`"${key}"`), false);
    }
    assert.equal(serializedJson.includes("RAHASIA Driver"), false);
    assert.equal(serializedJson.includes("+6281199998888"), false);

    // 6. Requester dapat langsung membuat booking memakai matching_return_trips[0].id
    const bookRes = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: requester.cookie },
      body: JSON.stringify({
        tripId: offerA.matching_return_trips[0].id,
        shipmentRequestId: openShipId,
      }),
    });
    const bookBody = await bookRes.json();
    assert.equal(bookRes.status, 201);
    assert.equal(bookBody.data.booking.status, "pending");
  });
});
