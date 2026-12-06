import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import dotenv from "dotenv";
import { createApp } from "../src/app.js";
import { closeDatabasePool, getDatabasePool } from "../src/config/database.js";

dotenv.config({ quiet: true });

if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
}

const runId = crypto.randomUUID().slice(0, 8);
const testUploadRoot = path.resolve("uploads", `test-trips-${runId}`);
process.env.UPLOAD_STORAGE_DIR = testUploadRoot;

const createdUserIds = [];
const createdCompanyIds = [];
const createdVehicleIds = [];
const createdDriverProfileIds = [];
const createdTripIds = [];

let server;
let baseUrl;

let companyACookie = "";
let companyAId = "";
let companyAUserId = "";
let companyBCookie = "";
let companyBId = "";
let pendingCompanyCookie = "";
let pendingCompanyId = "";

let vehicleA1Id = ""; // fit, active
let vehicleA2Id = ""; // unknown inspection_status, active
let vehicleANotRoadworthyId = ""; // not_roadworthy, active
let vehicleB1Id = "";
let vehiclePendingId = "";

let driverA1UserId = "";
let driverA1Cookie = "";
let driverA2UserId = "";
let driverA2Cookie = "";
let driverB1UserId = "";

let primaryPublishedTripId = "";
let reportWithPhotoId = "";
let reportWithPhotoDownloadUrl = "";

// Minimal valid 1x1 PNG buffer (PNG magic bytes + IHDR + IDAT + IEND)
const VALID_1X1_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
);

function extractCookie(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  assert.ok(setCookies.length > 0, "Expected Set-Cookie header");
  return setCookies[0].split(";")[0];
}

async function setupCompany(suffix, companyName, markVerified) {
  const username = `trp_comp_${suffix}_${runId}`;
  const email = `trp_comp_${suffix}_${runId}@example.com`;
  const password = "StrongPassword123!";

  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, email, password }),
  });
  const regBody = await regRes.json();
  assert.equal(regRes.status, 201);
  const userId = regBody.data.user.id;
  createdUserIds.push(userId);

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
      address: `Jl. Armada Perjalanan ${suffix} No. 1, Jakarta`,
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

  return { cookie, companyId, userId };
}

async function setupVehicle(cookie, { inspection_status, ...payload }) {
  const res = await fetch(`${baseUrl}/api/vehicles`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  assert.equal(res.status, 201);
  const vehicleId = body.data.vehicle.id;
  createdVehicleIds.push(vehicleId);

  if (inspection_status && inspection_status !== "unknown") {
    const pool = getDatabasePool();
    await pool.query(
      "UPDATE vehicles SET inspection_status = $1 WHERE id = $2",
      [inspection_status, vehicleId]
    );
  }

  return vehicleId;
}

async function setupDriver(companyCookie, suffix) {
  const username = `trp_drv_${suffix}_${runId}`;
  const email = `trp_drv_${suffix}_${runId}@example.com`;
  const password = "DriverStrong123!";

  const res = await fetch(`${baseUrl}/api/drivers`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: companyCookie,
    },
    body: JSON.stringify({
      username,
      email,
      initial_password: password,
      full_name: `Driver ${suffix.toUpperCase()} ${runId}`,
      phone_number: "+62 812 1111 2222",
      license_number: `SIM-${suffix.toUpperCase()}-${runId}`,
      license_type: "B1_UMUM",
      license_expires_at: "2029-12-31",
    }),
  });
  const body = await res.json();
  assert.equal(res.status, 201);

  createdDriverProfileIds.push(body.data.driver.id);
  createdUserIds.push(body.data.driver.user_id);

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: email, password }),
  });
  assert.equal(loginRes.status, 200);
  const driverCookie = extractCookie(loginRes);

  return {
    userId: body.data.driver.user_id,
    driverProfileId: body.data.driver.id,
    cookie: driverCookie,
  };
}

describe("Nexus Load Trip Management & Trip Reports", () => {
  before(async () => {
    const app = createApp();

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const compA = await setupCompany("a", `PT Trip A ${runId}`, true);
    companyACookie = compA.cookie;
    companyAId = compA.companyId;
    companyAUserId = compA.userId;

    const compB = await setupCompany("b", `PT Trip B ${runId}`, true);
    companyBCookie = compB.cookie;
    companyBId = compB.companyId;

    const compP = await setupCompany("p", `PT Pending Trip ${runId}`, false);
    pendingCompanyCookie = compP.cookie;
    pendingCompanyId = compP.companyId;

    vehicleA1Id = await setupVehicle(companyACookie, {
      plate_number: `B 9001 T${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 12000,
      max_volume_m3: 45,
      allowed_cargo_types: ["FMCG", "Palet"],
      status: "active",
      inspection_status: "fit",
    });

    vehicleA2Id = await setupVehicle(companyACookie, {
      plate_number: `B 9002 T${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "CDD Box",
      max_weight_kg: 5000,
      max_volume_m3: 18,
      allowed_cargo_types: ["Elektronik"],
      status: "active",
      inspection_status: "unknown",
    });

    vehicleANotRoadworthyId = await setupVehicle(companyACookie, {
      plate_number: `B 9003 T${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Fuso",
      max_weight_kg: 8000,
      max_volume_m3: 30,
      allowed_cargo_types: ["Material"],
      status: "active",
      inspection_status: "not_roadworthy",
    });

    vehicleB1Id = await setupVehicle(companyBCookie, {
      plate_number: `D 8001 T${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Tronton",
      max_weight_kg: 15000,
      max_volume_m3: 50,
      allowed_cargo_types: ["Umum"],
      status: "active",
      inspection_status: "fit",
    });

    vehiclePendingId = await setupVehicle(pendingCompanyCookie, {
      plate_number: `B 7001 T${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Pickup Box",
      max_weight_kg: 2000,
      max_volume_m3: 8,
      allowed_cargo_types: ["Paket"],
      status: "active",
      inspection_status: "fit",
    });

    const dA1 = await setupDriver(companyACookie, "a1");
    driverA1UserId = dA1.userId;
    driverA1Cookie = dA1.cookie;

    const dA2 = await setupDriver(companyACookie, "a2");
    driverA2UserId = dA2.userId;
    driverA2Cookie = dA2.cookie;

    const dB1 = await setupDriver(companyBCookie, "b1");
    driverB1UserId = dB1.userId;
  });

  after(async () => {
    const pool = getDatabasePool();

    // Strict reverse FK delete order (ON DELETE RESTRICT)
    if (createdTripIds.length > 0) {
      await pool.query(
        "DELETE FROM trip_reports WHERE trip_id = ANY($1::uuid[])",
        [createdTripIds]
      );
      await pool.query("DELETE FROM trips WHERE id = ANY($1::uuid[])", [
        createdTripIds,
      ]);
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

    await fs.rm(testUploadRoot, { recursive: true, force: true });

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }

    await closeDatabasePool();
  });

  it("1 & 2. Company pending dapat membuat draft trip, tetapi ditolak saat mempublikasikan trip (HTTP 403)", async () => {
    const createRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: pendingCompanyCookie,
      },
      body: JSON.stringify({
        vehicle_id: vehiclePendingId,
        origin_location: "Jakarta",
        destination_location: "Bandung",
        planned_departure_at: "2027-02-10T08:00:00.000Z",
        planned_arrival_at: "2027-02-10T14:00:00.000Z",
        offered_weight_kg: 1500,
        offered_volume_m3: 6,
      }),
    });

    const createBody = await createRes.json();
    assert.equal(createRes.status, 201);
    assert.equal(createBody.success, true);
    assert.equal(createBody.data.trip.status, "draft");
    assert.equal(createBody.data.trip.company_id, pendingCompanyId);
    createdTripIds.push(createBody.data.trip.id);

    const publishRes = await fetch(
      `${baseUrl}/api/trips/${createBody.data.trip.id}/publish`,
      {
        method: "POST",
        headers: { Cookie: pendingCompanyCookie },
      }
    );
    const publishBody = await publishRes.json();
    assert.equal(publishRes.status, 403);
    assert.equal(publishBody.error.code, "COMPANY_NOT_VERIFIED");
  });

  it("3. Company verified berhasil mempublikasikan perjalanan (draft -> scheduled) beserta inspection_warning bila unknown", async () => {
    const draftRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        vehicle_id: vehicleA2Id,
        driver_user_id: driverA2UserId,
        origin_location: "Jakarta Utara",
        destination_location: "Semarang",
        planned_departure_at: "2027-03-01T07:00:00.000Z",
        planned_arrival_at: "2027-03-01T18:00:00.000Z",
        offered_weight_kg: 4000,
        offered_volume_m3: 15,
      }),
    });
    const draftBody = await draftRes.json();
    assert.equal(draftRes.status, 201);
    createdTripIds.push(draftBody.data.trip.id);

    const publishRes = await fetch(
      `${baseUrl}/api/trips/${draftBody.data.trip.id}/publish`,
      {
        method: "POST",
        headers: { Cookie: companyACookie },
      }
    );
    const publishBody = await publishRes.json();
    assert.equal(publishRes.status, 200);
    assert.equal(publishBody.data.trip.status, "scheduled");
    assert.equal(typeof publishBody.data.inspection_warning, "string");
    assert.ok(publishBody.data.inspection_warning.includes("unknown"));
  });

  it("4. Publikasi ditolak apabila kendaraan berstatus inspection_status = not_roadworthy", async () => {
    const draftRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        vehicle_id: vehicleANotRoadworthyId,
        driver_user_id: driverA1UserId,
        origin_location: "Jakarta",
        destination_location: "Cirebon",
        planned_departure_at: "2027-03-05T07:00:00.000Z",
        planned_arrival_at: "2027-03-05T13:00:00.000Z",
        offered_weight_kg: 5000,
        offered_volume_m3: 20,
      }),
    });
    const draftBody = await draftRes.json();
    assert.equal(draftRes.status, 201);
    createdTripIds.push(draftBody.data.trip.id);

    const publishRes = await fetch(
      `${baseUrl}/api/trips/${draftBody.data.trip.id}/publish`,
      {
        method: "POST",
        headers: { Cookie: companyACookie },
      }
    );
    const publishBody = await publishRes.json();
    assert.equal(publishRes.status, 409);
    assert.equal(publishBody.error.code, "VEHICLE_NOT_ROADWORTHY");
  });

  it("5. Pembuatan trip ditolak apabila kendaraan atau driver bukan milik perusahaan", async () => {
    const foreignVehicleRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        vehicle_id: vehicleB1Id,
        driver_user_id: driverA1UserId,
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        planned_departure_at: "2027-03-10T08:00:00.000Z",
        planned_arrival_at: "2027-03-11T08:00:00.000Z",
        offered_weight_kg: 5000,
        offered_volume_m3: 20,
      }),
    });
    const foreignVehicleBody = await foreignVehicleRes.json();
    assert.equal(foreignVehicleRes.status, 404);
    assert.equal(foreignVehicleBody.error.code, "VEHICLE_NOT_FOUND");

    const foreignDriverRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        vehicle_id: vehicleA1Id,
        driver_user_id: driverB1UserId,
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        planned_departure_at: "2027-03-10T08:00:00.000Z",
        planned_arrival_at: "2027-03-11T08:00:00.000Z",
        offered_weight_kg: 5000,
        offered_volume_m3: 20,
      }),
    });
    const foreignDriverBody = await foreignDriverRes.json();
    assert.equal(foreignDriverRes.status, 404);
    assert.equal(foreignDriverBody.error.code, "DRIVER_NOT_FOUND");
  });

  it("6. Penawaran kapasitas melebihi kapasitas kendaraan ditolak", async () => {
    const res = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        vehicle_id: vehicleA1Id,
        driver_user_id: driverA1UserId,
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        planned_departure_at: "2027-04-01T08:00:00.000Z",
        planned_arrival_at: "2027-04-02T08:00:00.000Z",
        offered_weight_kg: 15000, // melebihi 12000
        offered_volume_m3: 30,
      }),
    });
    const body = await res.json();
    assert.equal(res.status, 400);
    assert.equal(body.error.code, "CAPACITY_EXCEEDS_VEHICLE");
  });

  it("7, 8, 9. Pencegahan bentrokan jadwal kendaraan & driver (409), serta trip cancelled diabaikan", async () => {
    // Buat & publish trip utama: vehicleA1 + driverA1 pada 2027-05-10 08:00 .. 2027-05-11 08:00
    const mainDraftRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        vehicle_id: vehicleA1Id,
        driver_user_id: driverA1UserId,
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        origin_address: "Kawasan Industri Pulogadung, Jakarta Timur",
        destination_address: "Kalianak, Surabaya",
        planned_departure_at: "2027-05-10T08:00:00.000Z",
        planned_arrival_at: "2027-05-11T08:00:00.000Z",
        offered_weight_kg: 9000,
        offered_volume_m3: 32,
      }),
    });
    const mainDraftBody = await mainDraftRes.json();
    assert.equal(mainDraftRes.status, 201);
    primaryPublishedTripId = mainDraftBody.data.trip.id;
    createdTripIds.push(primaryPublishedTripId);

    const mainPubRes = await fetch(
      `${baseUrl}/api/trips/${primaryPublishedTripId}/publish`,
      {
        method: "POST",
        headers: { Cookie: companyACookie },
      }
    );
    const mainPubBody = await mainPubRes.json();
    assert.equal(mainPubRes.status, 200);
    assert.equal(mainPubBody.data.trip.status, "scheduled");
    assert.equal(mainPubBody.data.inspection_warning, null);

    // 7. Bentrokan jadwal kendaraan yang sama (pakai driverA2)
    const vehicleConflictRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        vehicle_id: vehicleA1Id,
        driver_user_id: driverA2UserId,
        origin_location: "Jakarta",
        destination_location: "Solo",
        planned_departure_at: "2027-05-10T15:00:00.000Z",
        planned_arrival_at: "2027-05-11T02:00:00.000Z",
        offered_weight_kg: 5000,
        offered_volume_m3: 15,
      }),
    });
    const vehicleConflictBody = await vehicleConflictRes.json();
    assert.equal(vehicleConflictRes.status, 409);
    assert.equal(vehicleConflictBody.error.code, "VEHICLE_SCHEDULE_CONFLICT");

    // 8. Bentrokan jadwal pengemudi yang sama (pakai vehicleA2)
    const driverConflictRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        vehicle_id: vehicleA2Id,
        driver_user_id: driverA1UserId,
        origin_location: "Jakarta",
        destination_location: "Yogyakarta",
        planned_departure_at: "2027-05-10T12:00:00.000Z",
        planned_arrival_at: "2027-05-10T22:00:00.000Z",
        offered_weight_kg: 3000,
        offered_volume_m3: 10,
      }),
    });
    const driverConflictBody = await driverConflictRes.json();
    assert.equal(driverConflictRes.status, 409);
    assert.equal(driverConflictBody.error.code, "DRIVER_SCHEDULE_CONFLICT");

    // 9. Buat trip di rentang waktu berbeda, cancel, lalu buat trip baru di rentang waktu yang sama -> harus diizinkan
    const cancelTargetRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        vehicle_id: vehicleA1Id,
        driver_user_id: driverA1UserId,
        origin_location: "Surabaya",
        destination_location: "Denpasar",
        planned_departure_at: "2027-06-01T08:00:00.000Z",
        planned_arrival_at: "2027-06-02T08:00:00.000Z",
        offered_weight_kg: 8000,
        offered_volume_m3: 28,
      }),
    });
    const cancelTargetBody = await cancelTargetRes.json();
    assert.equal(cancelTargetRes.status, 201);
    const cancelledTripId = cancelTargetBody.data.trip.id;
    createdTripIds.push(cancelledTripId);

    const cancelRes = await fetch(
      `${baseUrl}/api/trips/${cancelledTripId}/cancel`,
      {
        method: "PATCH",
        headers: { Cookie: companyACookie },
      }
    );
    const cancelBody = await cancelRes.json();
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelBody.data.trip.status, "cancelled");

    // Slot waktu yang baru saja dibatalkan sekarang boleh dipakai kembali
    const reuseSlotRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        vehicle_id: vehicleA1Id,
        driver_user_id: driverA1UserId,
        origin_location: "Surabaya",
        destination_location: "Malang",
        planned_departure_at: "2027-06-01T09:00:00.000Z",
        planned_arrival_at: "2027-06-01T15:00:00.000Z",
        offered_weight_kg: 6000,
        offered_volume_m3: 20,
      }),
    });
    const reuseSlotBody = await reuseSlotRes.json();
    assert.equal(reuseSlotRes.status, 201);
    createdTripIds.push(reuseSlotBody.data.trip.id);
  });

  it("10. Company lain tidak dapat mengakses, mengubah, atau membatalkan trip milik Company A", async () => {
    const detailRes = await fetch(
      `${baseUrl}/api/trips/${primaryPublishedTripId}`,
      {
        headers: { Cookie: companyBCookie },
      }
    );
    assert.equal(detailRes.status, 404);

    const patchRes = await fetch(
      `${baseUrl}/api/trips/${primaryPublishedTripId}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: companyBCookie,
        },
        body: JSON.stringify({ origin_location: "Hijacked" }),
      }
    );
    assert.equal(patchRes.status, 404);

    const cancelRes = await fetch(
      `${baseUrl}/api/trips/${primaryPublishedTripId}/cancel`,
      {
        method: "PATCH",
        headers: { Cookie: companyBCookie },
      }
    );
    assert.equal(cancelRes.status, 404);
  });

  it("11. Driver hanya dapat melihat perjalanan miliknya dan tidak melihat perjalanan berstatus draft", async () => {
    // Buat draft untuk driverA1 -> tidak boleh muncul di /api/driver/trips
    const draftForDriverRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        vehicle_id: vehicleA2Id,
        driver_user_id: driverA1UserId,
        origin_location: "Tangerang",
        destination_location: "Lampung",
        planned_departure_at: "2027-07-01T08:00:00.000Z",
        planned_arrival_at: "2027-07-02T08:00:00.000Z",
        offered_weight_kg: 3000,
        offered_volume_m3: 10,
      }),
    });
    const draftForDriverBody = await draftForDriverRes.json();
    assert.equal(draftForDriverRes.status, 201);
    const draftId = draftForDriverBody.data.trip.id;
    createdTripIds.push(draftId);

    const listRes = await fetch(`${baseUrl}/api/driver/trips`, {
      headers: { Cookie: driverA1Cookie },
    });
    const listBody = await listRes.json();
    assert.equal(listRes.status, 200);
    const ids = listBody.data.trips.map((t) => t.id);
    assert.ok(ids.includes(primaryPublishedTripId));
    assert.ok(!ids.includes(draftId));
    assert.ok(listBody.data.trips.every((t) => t.status !== "draft"));

    // Driver A2 tidak boleh melihat detail perjalanan Driver A1
    const otherDriverDetailRes = await fetch(
      `${baseUrl}/api/driver/trips/${primaryPublishedTripId}`,
      {
        headers: { Cookie: driverA2Cookie },
      }
    );
    assert.equal(otherDriverDetailRes.status, 404);
  });

  it("12, 13, 14. Alur pelaporan Driver: departure -> checkpoint & incident -> arrival + foto + notifikasi + preview terotorisasi", async () => {
    // 12. Laporan departure
    const depRes = await fetch(
      `${baseUrl}/api/driver/trips/${primaryPublishedTripId}/reports`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: driverA1Cookie,
        },
        body: JSON.stringify({
          report_type: "departure",
          reported_location: "Gerbang Keluar Pulogadung, Jakarta Timur",
          description: "Muatan segel aman, berangkat sesuai jadwal.",
        }),
      }
    );
    const depBody = await depRes.json();
    assert.equal(depRes.status, 201);
    assert.equal(depBody.data.trip.status, "in_transit");
    assert.ok(depBody.data.trip.actual_departure_at);
    assert.equal(depBody.data.report.report_type, "departure");

    // 13a. Laporan checkpoint
    const cpRes = await fetch(
      `${baseUrl}/api/driver/trips/${primaryPublishedTripId}/reports`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: driverA1Cookie,
        },
        body: JSON.stringify({
          report_type: "checkpoint",
          reported_location: "Rest Area KM 207 Palikanci",
          description: "Pengecekan ban dan suhu muatan aman.",
        }),
      }
    );
    const cpBody = await cpRes.json();
    assert.equal(cpRes.status, 201);
    assert.equal(cpBody.data.trip.status, "in_transit");

    // 13b. Laporan incident (tanpa description harus ditolak, dengan description berhasil)
    const incInvalidRes = await fetch(
      `${baseUrl}/api/driver/trips/${primaryPublishedTripId}/reports`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: driverA1Cookie,
        },
        body: JSON.stringify({
          report_type: "incident",
          reported_location: "Tol Pejagan-Pemalang KM 260",
        }),
      }
    );
    assert.equal(incInvalidRes.status, 400);

    const incRes = await fetch(
      `${baseUrl}/api/driver/trips/${primaryPublishedTripId}/reports`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: driverA1Cookie,
        },
        body: JSON.stringify({
          report_type: "incident",
          reported_location: "Tol Pejagan-Pemalang KM 260",
          description: "Antrean perbaikan jembatan sekitar 30 menit.",
        }),
      }
    );
    const incBody = await incRes.json();
    assert.equal(incRes.status, 201);
    assert.equal(incBody.data.trip.status, "in_transit");

    // 14. Laporan arrival dengan multipart foto PNG
    const form = new FormData();
    form.append("report_type", "arrival");
    form.append("reported_location", "Gudang Kalianak Blok B, Surabaya");
    form.append("description", "Tiba dengan selamat dan dokumen serah terima siap.");
    form.append(
      "photo",
      new Blob([VALID_1X1_PNG], { type: "image/png" }),
      "arrival-proof.png"
    );

    const arrRes = await fetch(
      `${baseUrl}/api/driver/trips/${primaryPublishedTripId}/reports`,
      {
        method: "POST",
        headers: { Cookie: driverA1Cookie },
        body: form,
      }
    );
    const arrBody = await arrRes.json();
    assert.equal(arrRes.status, 201);
    assert.equal(arrBody.data.trip.status, "completed");
    assert.ok(arrBody.data.trip.actual_arrival_at);
    assert.equal(arrBody.data.report.has_photo, true);
    assert.ok(arrBody.data.report.photo_download_url);

    reportWithPhotoId = arrBody.data.report.id;

    // Verifikasi notifications dibuat di DB untuk company owner (departure, incident, arrival)
    const pool = getDatabasePool();
    const notifResult = await pool.query(
      `SELECT notification_type, metadata
       FROM notifications
       WHERE user_id = $1 AND metadata->>'trip_id' = $2
       ORDER BY created_at ASC`,
      [companyAUserId, primaryPublishedTripId]
    );
    assert.equal(notifResult.rows.length, 3);
    assert.deepEqual(
      notifResult.rows.map((r) => r.notification_type),
      ["trip_departure", "trip_incident", "trip_arrival"]
    );

    // Company A dapat melihat seluruh laporan & mengunduh foto terotorisasi
    const companyDetailRes = await fetch(
      `${baseUrl}/api/trips/${primaryPublishedTripId}`,
      {
        headers: { Cookie: companyACookie },
      }
    );
    const companyDetailBody = await companyDetailRes.json();
    assert.equal(companyDetailRes.status, 200);
    assert.equal(companyDetailBody.data.reports.length, 4);

    const arrivalReport = companyDetailBody.data.reports.find(
      (r) => r.id === reportWithPhotoId
    );
    assert.ok(arrivalReport?.photo_download_url);
    reportWithPhotoDownloadUrl = arrivalReport.photo_download_url;

    const photoRes = await fetch(`${baseUrl}${reportWithPhotoDownloadUrl}`, {
      headers: { Cookie: companyACookie },
    });
    assert.equal(photoRes.status, 200);
    assert.equal(photoRes.headers.get("content-type"), "image/png");
    const downloadedBuf = Buffer.from(await photoRes.arrayBuffer());
    assert.equal(downloadedBuf.equals(VALID_1X1_PNG), true);

    // Company B ditolak mengunduh foto laporan milik Company A
    const foreignPhotoRes = await fetch(
      `${baseUrl}${reportWithPhotoDownloadUrl}`,
      {
        headers: { Cookie: companyBCookie },
      }
    );
    assert.equal(foreignPhotoRes.status, 404);
  });

  it("15. Driver ditolak saat mencoba mengubah status trip secara langsung atau melaporkan trip milik driver lain", async () => {
    const directPatchRes = await fetch(
      `${baseUrl}/api/trips/${primaryPublishedTripId}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: driverA1Cookie,
        },
        body: JSON.stringify({ status: "completed" }),
      }
    );
    assert.equal(directPatchRes.status, 403);

    const directPublishRes = await fetch(
      `${baseUrl}/api/trips/${primaryPublishedTripId}/publish`,
      {
        method: "POST",
        headers: { Cookie: driverA1Cookie },
      }
    );
    assert.equal(directPublishRes.status, 403);

    const directCancelRes = await fetch(
      `${baseUrl}/api/trips/${primaryPublishedTripId}/cancel`,
      {
        method: "PATCH",
        headers: { Cookie: driverA1Cookie },
      }
    );
    assert.equal(directCancelRes.status, 403);

    // Driver A2 mencoba melapor di trip milik Driver A1 (meski sudah completed) -> 404
    const wrongDriverReportRes = await fetch(
      `${baseUrl}/api/driver/trips/${primaryPublishedTripId}/reports`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: driverA2Cookie,
        },
        body: JSON.stringify({
          report_type: "checkpoint",
          reported_location: "Lokasi Palsu",
        }),
      }
    );
    assert.equal(wrongDriverReportRes.status, 404);
  });
});
