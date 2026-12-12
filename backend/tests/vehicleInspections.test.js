import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import { createApp } from "../src/app.js";
import { closeDatabasePool, getDatabasePool } from "../src/config/database.js";
import { recordVehicleInspectionByAdmin } from "../src/services/vehicleInspectionService.js";
import { evaluateBackhaulCandidate } from "../src/services/backhaulOpportunityService.js";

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

let server;
let baseUrl;

let superAdminId = "";
let superAdminUsername = "";
let superAdminCookie = "";

let companyUserId = "";
let companyId = "";
let companyCookie = "";

let driverUserId = "";
let driverCookie = "";

let vehicleId = "";
let rollbackTestVehicleId = "";

function extractCookie(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  assert.ok(setCookies.length > 0, "Expected Set-Cookie header");
  return setCookies[0].split(";")[0];
}

describe("Nexus Load Super Admin Vehicle Inspection Management", () => {
  before(async () => {
    const app = createApp();

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const pool = getDatabasePool();

    // 1. Register & onboard verified company
    const compUsername = `insp_comp_${runId}`;
    const compEmail = `insp_comp_${runId}@example.com`;
    const password = "StrongPassword123!";

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: compUsername,
        email: compEmail,
        password,
      }),
    });
    const regBody = await regRes.json();
    assert.equal(regRes.status, 201);
    companyUserId = regBody.data.user.id;
    createdUserIds.push(companyUserId);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: compEmail, password }),
    });
    assert.equal(loginRes.status, 200);
    companyCookie = extractCookie(loginRes);

    const onboardRes = await fetch(`${baseUrl}/api/company/profile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyCookie,
      },
      body: JSON.stringify({
        name: `PT Inspeksi Jaya ${runId}`,
        industry_category: "Logistik & Transportasi",
        address: `Jl. Inspeksi No. 1, Semarang`,
      }),
    });
    const onboardBody = await onboardRes.json();
    assert.equal(onboardRes.status, 201);
    companyId = onboardBody.data.company.id;
    createdCompanyIds.push(companyId);

    await pool.query(
      "UPDATE companies SET verification_status = 'verified' WHERE id = $1",
      [companyId]
    );

    // 2. Create two company vehicles (initial inspection_status = 'unknown')
    const veh1Res = await fetch(`${baseUrl}/api/vehicles`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyCookie,
      },
      body: JSON.stringify({
        plate_number: `H ${runId.slice(0, 4).toUpperCase()} IN`,
        vehicle_type: "CDD Box",
        max_weight_kg: 4500,
        max_volume_m3: 18,
        allowed_cargo_types: ["General Cargo", "Electronics"],
      }),
    });
    const veh1Body = await veh1Res.json();
    assert.equal(veh1Res.status, 201);
    vehicleId = veh1Body.data.vehicle.id;
    createdVehicleIds.push(vehicleId);
    assert.equal(veh1Body.data.vehicle.inspection_status, "unknown");

    const veh2Res = await fetch(`${baseUrl}/api/vehicles`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyCookie,
      },
      body: JSON.stringify({
        plate_number: `H ${runId.slice(0, 4).toUpperCase()} RB`,
        vehicle_type: "Pickup",
        max_weight_kg: 1500,
        max_volume_m3: 6,
        allowed_cargo_types: ["General Cargo"],
      }),
    });
    const veh2Body = await veh2Res.json();
    assert.equal(veh2Res.status, 201);
    rollbackTestVehicleId = veh2Body.data.vehicle.id;
    createdVehicleIds.push(rollbackTestVehicleId);

    // 3. Create driver account for authorization check & trip eligibility check
    const drvEmail = `insp_drv_${runId}@example.com`;
    const drvPass = "DriverStrong123!";
    const drvRes = await fetch(`${baseUrl}/api/drivers`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyCookie,
      },
      body: JSON.stringify({
        username: `insp_drv_${runId}`,
        email: drvEmail,
        initial_password: drvPass,
        full_name: `Supir Inspeksi ${runId}`,
        phone_number: "+62 812 9000 1111",
        license_number: `SIM-INSP-${runId}`,
        license_type: "B1_UMUM",
        license_expires_at: "2029-12-31",
      }),
    });
    const drvBody = await drvRes.json();
    assert.equal(drvRes.status, 201);
    driverUserId = drvBody.data.driver.user_id;
    createdDriverProfileIds.push(drvBody.data.driver.id);
    createdUserIds.push(driverUserId);

    const drvLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: drvEmail, password: drvPass }),
    });
    assert.equal(drvLoginRes.status, 200);
    driverCookie = extractCookie(drvLoginRes);

    // 4. Create super_admin account directly via DB and login
    superAdminUsername = `insp_sa_${runId}`;
    const superAdminEmail = `insp_sa_${runId}@nexusload.local`;
    const superAdminPass = "SuperAdminPass123!";
    const passwordHash = await bcrypt.hash(superAdminPass, 10);
    const adminRow = await pool.query(
      `INSERT INTO users (username, email, password_hash, account_type)
       VALUES ($1, $2, $3, 'super_admin')
       RETURNING id`,
      [superAdminUsername, superAdminEmail, passwordHash]
    );
    superAdminId = adminRow.rows[0].id;
    createdUserIds.push(superAdminId);

    const saLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: superAdminEmail,
        password: superAdminPass,
      }),
    });
    assert.equal(saLoginRes.status, 200);
    superAdminCookie = extractCookie(saLoginRes);
  });

  after(async () => {
    const pool = getDatabasePool();

    if (createdTripIds.length > 0) {
      await pool.query("DELETE FROM trips WHERE id = ANY($1::uuid[])", [
        createdTripIds,
      ]);
    }

    if (createdVehicleIds.length > 0) {
      await pool.query(
        "DELETE FROM vehicle_inspections WHERE vehicle_id = ANY($1::uuid[])",
        [createdVehicleIds]
      );
      await pool.query("DELETE FROM vehicles WHERE id = ANY($1::uuid[])", [
        createdVehicleIds,
      ]);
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

  it("1. Pengguna belum terautentikasi ditolak (HTTP 401) pada GET dan POST inspeksi admin", async () => {
    const getRes = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`
    );
    const getBody = await getRes.json();
    assert.equal(getRes.status, 401);
    assert.equal(getBody.error.code, "UNAUTHENTICATED");

    const postRes = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inspection_date: "2026-12-10",
          condition_status: "fit",
        }),
      }
    );
    const postBody = await postRes.json();
    assert.equal(postRes.status, 401);
    assert.equal(postBody.error.code, "UNAUTHENTICATED");
  });

  it("2. Akun company ditolak (HTTP 403) pada GET dan POST inspeksi admin", async () => {
    const getRes = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`,
      { headers: { Cookie: companyCookie } }
    );
    const getBody = await getRes.json();
    assert.equal(getRes.status, 403);
    assert.equal(getBody.error.code, "FORBIDDEN");

    const postRes = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: companyCookie,
        },
        body: JSON.stringify({
          inspection_date: "2026-12-10",
          condition_status: "fit",
        }),
      }
    );
    const postBody = await postRes.json();
    assert.equal(postRes.status, 403);
    assert.equal(postBody.error.code, "FORBIDDEN");
  });

  it("3. Akun driver ditolak (HTTP 403) pada GET dan POST inspeksi admin", async () => {
    const getRes = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`,
      { headers: { Cookie: driverCookie } }
    );
    const getBody = await getRes.json();
    assert.equal(getRes.status, 403);
    assert.equal(getBody.error.code, "FORBIDDEN");

    const postRes = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: driverCookie,
        },
        body: JSON.stringify({
          inspection_date: "2026-12-10",
          condition_status: "fit",
        }),
      }
    );
    const postBody = await postRes.json();
    assert.equal(postRes.status, 403);
    assert.equal(postBody.error.code, "FORBIDDEN");
  });

  it("4. Super Admin mencatat inspeksi fit dan sistem mengabaikan inspected_by palsu dari body", async () => {
    const spoofedInspectorId = companyUserId;
    const res = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: superAdminCookie,
        },
        body: JSON.stringify({
          inspection_date: "2026-12-01",
          condition_status: "fit",
          findings: "Rem, ban, dan sistem pendingin dalam kondisi baik.",
          recommended_action: "Jadwalkan servis berkala 6 bulan.",
          next_inspection_date: "2027-06-01",
          inspected_by: spoofedInspectorId,
        }),
      }
    );
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.inspection.vehicle_id, vehicleId);
    assert.equal(body.data.inspection.condition_status, "fit");
    assert.equal(body.data.inspection.inspection_date, "2026-12-01");
    assert.equal(body.data.inspection.next_inspection_date, "2027-06-01");
    assert.equal(body.data.inspection.inspected_by, superAdminId);
    assert.notEqual(body.data.inspection.inspected_by, spoofedInspectorId);
    assert.equal(body.data.inspection.inspected_by_username, superAdminUsername);
    assert.equal(body.data.vehicle.inspection_status, "fit");
    assert.equal(body.data.vehicle.status, "active");
    assert.equal(body.data.operational_status_note, null);

    // Konfirmasi langsung ke database
    const pool = getDatabasePool();
    const dbCheck = await pool.query(
      "SELECT inspection_status, status FROM vehicles WHERE id = $1",
      [vehicleId]
    );
    assert.equal(dbCheck.rows[0].inspection_status, "fit");
    assert.equal(dbCheck.rows[0].status, "active");
  });

  it("5. Super Admin mencatat inspeksi needs_attention dan vehicles.inspection_status terbarui", async () => {
    const res = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: superAdminCookie,
        },
        body: JSON.stringify({
          inspection_date: "2026-12-05",
          condition_status: "needs_attention",
          findings: "Kampas rem belakang mulai menipis.",
          recommended_action: "Ganti kampas rem sebelum rute jarak jauh.",
          next_inspection_date: "2027-01-05",
        }),
      }
    );
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(body.data.inspection.condition_status, "needs_attention");
    assert.equal(body.data.vehicle.inspection_status, "needs_attention");
    assert.equal(body.data.vehicle.status, "active");
  });

  it("6. Validasi input inspeksi menolak status unknown, tanggal tidak valid, next_inspection_date lebih awal, dan ID invalid", async () => {
    // 6a. Reject 'unknown'
    const unknownRes = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: superAdminCookie,
        },
        body: JSON.stringify({
          inspection_date: "2026-12-10",
          condition_status: "unknown",
        }),
      }
    );
    const unknownBody = await unknownRes.json();
    assert.equal(unknownRes.status, 400);
    assert.equal(unknownBody.error.code, "INVALID_INSPECTION_CONDITION");

    // 6b. Reject invalid calendar date (Feb 30)
    const badDateRes = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: superAdminCookie,
        },
        body: JSON.stringify({
          inspection_date: "2026-02-30",
          condition_status: "fit",
        }),
      }
    );
    const badDateBody = await badDateRes.json();
    assert.equal(badDateRes.status, 400);
    assert.equal(badDateBody.error.code, "INVALID_INSPECTION_DATE");

    // 6c. Reject next_inspection_date < inspection_date
    const reversedDateRes = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: superAdminCookie,
        },
        body: JSON.stringify({
          inspection_date: "2026-12-10",
          condition_status: "fit",
          next_inspection_date: "2026-12-09",
        }),
      }
    );
    const reversedDateBody = await reversedDateRes.json();
    assert.equal(reversedDateRes.status, 400);
    assert.equal(reversedDateBody.error.code, "INVALID_NEXT_INSPECTION_DATE");

    // 6d. Reject malformed UUID
    const badIdRes = await fetch(
      `${baseUrl}/api/admin/vehicles/not-a-uuid/inspections`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: superAdminCookie,
        },
        body: JSON.stringify({
          inspection_date: "2026-12-10",
          condition_status: "fit",
        }),
      }
    );
    const badIdBody = await badIdRes.json();
    assert.equal(badIdRes.status, 400);
    assert.equal(badIdBody.error.code, "INVALID_VEHICLE_ID");

    // 6e. Reject nonexistent vehicle UUID
    const missingIdRes = await fetch(
      `${baseUrl}/api/admin/vehicles/${crypto.randomUUID()}/inspections`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: superAdminCookie,
        },
        body: JSON.stringify({
          inspection_date: "2026-12-10",
          condition_status: "fit",
        }),
      }
    );
    const missingIdBody = await missingIdRes.json();
    assert.equal(missingIdRes.status, 404);
    assert.equal(missingIdBody.error.code, "VEHICLE_NOT_FOUND");
  });

  it("7. Rollback transaksi atomik mencegah record inspeksi tersimpan bila pembaruan vehicles gagal", async () => {
    const pool = getDatabasePool();
    const beforeCount = await pool.query(
      "SELECT COUNT(*)::int AS count FROM vehicle_inspections WHERE vehicle_id = $1",
      [rollbackTestVehicleId]
    );
    assert.equal(beforeCount.rows[0].count, 0);

    await assert.rejects(
      () =>
        recordVehicleInspectionByAdmin(
          superAdminId,
          rollbackTestVehicleId,
          {
            inspection_date: "2026-12-10",
            condition_status: "fit",
            findings: "Simulasi kegagalan setelah insert inspeksi",
          },
          {
            _beforeVehicleUpdateHook: async () => {
              throw new Error("Simulated update failure after inspection insert");
            },
          }
        ),
      /Simulated update failure after inspection insert/
    );

    const afterCount = await pool.query(
      "SELECT COUNT(*)::int AS count FROM vehicle_inspections WHERE vehicle_id = $1",
      [rollbackTestVehicleId]
    );
    assert.equal(afterCount.rows[0].count, 0);

    const vehCheck = await pool.query(
      "SELECT inspection_status FROM vehicles WHERE id = $1",
      [rollbackTestVehicleId]
    );
    assert.equal(vehCheck.rows[0].inspection_status, "unknown");
  });

  it("8. Super Admin mencatat inspeksi not_roadworthy: inspection_status berubah, vehicles.status tetap terpisah, dan operasional/backhaul terblokir", async () => {
    // Buat draft trip dengan vehicleId sebelum ditandai not_roadworthy
    const draftRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyCookie,
      },
      body: JSON.stringify({
        vehicle_id: vehicleId,
        origin_location: "Semarang",
        destination_location: "Surabaya",
        planned_departure_at: "2027-03-01T08:00:00.000Z",
        planned_arrival_at: "2027-03-01T14:00:00.000Z",
        offered_weight_kg: 3000,
        offered_volume_m3: 12,
      }),
    });
    const draftBody = await draftRes.json();
    assert.equal(draftRes.status, 201);
    const draftTripId = draftBody.data.trip.id;
    createdTripIds.push(draftTripId);

    // Catat inspeksi not_roadworthy
    const inspRes = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: superAdminCookie,
        },
        body: JSON.stringify({
          inspection_date: "2026-12-12",
          condition_status: "not_roadworthy",
          findings: "Kebocoran sistem rem utama dan ban retak.",
          recommended_action: "Larang operasi sampai perbaikan dan inspeksi ulang.",
          next_inspection_date: "2026-12-20",
        }),
      }
    );
    const inspBody = await inspRes.json();
    assert.equal(inspRes.status, 201);
    assert.equal(inspBody.data.vehicle.inspection_status, "not_roadworthy");
    assert.equal(inspBody.data.vehicle.status, "active");
    assert.equal(inspBody.data.active_trips_count, 0);
    assert.ok(
      typeof inspBody.data.operational_status_note === "string" &&
        inspBody.data.operational_status_note.includes("not_roadworthy")
    );

    // 8a. Publish trip dengan kendaraan not_roadworthy harus ditolak (HTTP 409 VEHICLE_NOT_ROADWORTHY)
    const publishRes = await fetch(
      `${baseUrl}/api/trips/${draftTripId}/publish`,
      {
        method: "POST",
        headers: { Cookie: companyCookie },
      }
    );
    const publishBody = await publishRes.json();
    assert.equal(publishRes.status, 409);
    assert.equal(publishBody.error.code, "VEHICLE_NOT_ROADWORTHY");

    // 8b. Nonaktifkan lalu coba aktifkan kembali kendaraan not_roadworthy harus ditolak
    const deactRes = await fetch(`${baseUrl}/api/vehicles/${vehicleId}/status`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyCookie,
      },
      body: JSON.stringify({ status: "in_maintenance" }),
    });
    assert.equal(deactRes.status, 200);

    const reactivateRes = await fetch(
      `${baseUrl}/api/vehicles/${vehicleId}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: companyCookie,
        },
        body: JSON.stringify({ status: "active" }),
      }
    );
    const reactivateBody = await reactivateRes.json();
    assert.equal(reactivateRes.status, 409);
    assert.equal(reactivateBody.error.code, "VEHICLE_NOT_ROADWORTHY");

    // 8c. Backhaul eligibility filter menolak kendaraan not_roadworthy
    const evalResult = evaluateBackhaulCandidate(
      {
        id: draftTripId,
        company_id: companyId,
        status: "scheduled",
        vehicle_status: "active",
        vehicle_inspection_status: "not_roadworthy",
        driver_user_id: driverUserId,
        driver_is_active: true,
        origin_location: "Semarang",
        destination_location: "Surabaya",
        planned_departure_at: "2027-03-01T08:00:00.000Z",
        planned_arrival_at: "2027-03-01T14:00:00.000Z",
        vehicle_type: "CDD Box",
        vehicle_max_weight_kg: 4500,
        vehicle_max_volume_m3: 18,
        vehicle_allowed_cargo_types: ["General Cargo"],
      },
      {
        id: crypto.randomUUID(),
        requester_company_id: crypto.randomUUID(),
        status: "open",
        origin_location: "Surabaya",
        destination_location: "Semarang",
        weight_kg: 2000,
        volume_m3: 8,
        cargo_type: "General Cargo",
        required_vehicle_type: "CDD Box",
        pickup_scheduled_at: "2027-03-01T16:00:00.000Z",
        delivery_deadline_at: "2027-03-02T10:00:00.000Z",
      }
    );
    assert.deepEqual(evalResult, {
      eligible: false,
      reason: "VEHICLE_NOT_ROADWORTHY",
    });
  });

  it("9. GET /api/admin/vehicles/:vehicleId/inspections & GET /api/admin/companies/:id menampilkan riwayat dan ringkasan inspeksi", async () => {
    const histRes = await fetch(
      `${baseUrl}/api/admin/vehicles/${vehicleId}/inspections`,
      { headers: { Cookie: superAdminCookie } }
    );
    const histBody = await histRes.json();
    assert.equal(histRes.status, 200);
    assert.equal(histBody.success, true);
    assert.equal(histBody.data.vehicle.id, vehicleId);
    assert.equal(histBody.data.vehicle.inspection_status, "not_roadworthy");
    assert.equal(histBody.data.inspections.length, 3);

    // Urutan terbaru lebih dulu (2026-12-12, 2026-12-05, 2026-12-01)
    assert.deepEqual(
      histBody.data.inspections.map((item) => item.inspection_date),
      ["2026-12-12", "2026-12-05", "2026-12-01"]
    );
    assert.deepEqual(
      histBody.data.inspections.map((item) => item.condition_status),
      ["not_roadworthy", "needs_attention", "fit"]
    );

    // Pastikan tidak ada field sensitif admin yang bocor
    const firstRecord = histBody.data.inspections[0];
    assert.equal(firstRecord.inspected_by, superAdminId);
    assert.equal(firstRecord.inspected_by_username, superAdminUsername);
    assert.equal("email" in firstRecord, false);
    assert.equal("password_hash" in firstRecord, false);

    // Pastikan GET /api/admin/companies/:id mengembalikan vehicles beserta latest_inspection
    const compRes = await fetch(
      `${baseUrl}/api/admin/companies/${companyId}`,
      { headers: { Cookie: superAdminCookie } }
    );
    const compBody = await compRes.json();
    assert.equal(compRes.status, 200);
    assert.equal(compBody.data.vehicles.length, 2);

    const inspectedVeh = compBody.data.vehicles.find((v) => v.id === vehicleId);
    assert.ok(inspectedVeh);
    assert.equal(inspectedVeh.inspections_count, 3);
    assert.ok(inspectedVeh.latest_inspection);
    assert.equal(inspectedVeh.latest_inspection.condition_status, "not_roadworthy");
    assert.equal(inspectedVeh.latest_inspection.inspection_date, "2026-12-12");

    const uninspectedVeh = compBody.data.vehicles.find(
      (v) => v.id === rollbackTestVehicleId
    );
    assert.ok(uninspectedVeh);
    assert.equal(uninspectedVeh.inspections_count, 0);
    assert.equal(uninspectedVeh.latest_inspection, null);
  });

  it("10. Company GET /api/vehicles/:id menampilkan inspeksi read-only sementara manipulasi inspection_status oleh company tetap ditolak (403)", async () => {
    const detailRes = await fetch(`${baseUrl}/api/vehicles/${vehicleId}`, {
      headers: { Cookie: companyCookie },
    });
    const detailBody = await detailRes.json();
    assert.equal(detailRes.status, 200);
    assert.equal(detailBody.data.vehicle.inspection_status, "not_roadworthy");
    assert.equal(detailBody.data.inspections.length, 3);
    assert.equal(detailBody.data.inspections[0].condition_status, "not_roadworthy");

    const postAttempt = await fetch(`${baseUrl}/api/vehicles`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyCookie,
      },
      body: JSON.stringify({
        plate_number: `H ${runId.slice(0, 4).toUpperCase()} XX`,
        vehicle_type: "Pickup",
        max_weight_kg: 1200,
        max_volume_m3: 5,
        allowed_cargo_types: ["General Cargo"],
        inspection_status: "fit",
      }),
    });
    const postAttemptBody = await postAttempt.json();
    assert.equal(postAttempt.status, 403);
    assert.equal(postAttemptBody.error.code, "INSPECTION_STATUS_RESTRICTED");

    const patchAttempt = await fetch(`${baseUrl}/api/vehicles/${vehicleId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyCookie,
      },
      body: JSON.stringify({
        inspection_status: "fit",
      }),
    });
    const patchAttemptBody = await patchAttempt.json();
    assert.equal(patchAttempt.status, 403);
    assert.equal(patchAttemptBody.error.code, "INSPECTION_STATUS_RESTRICTED");
  });

  it("11. Perusahaan tanpa kendaraan mengembalikan vehicles: [] dan PATCH verification tetap menyertakan array vehicles", async () => {
    const emptyUsername = `insp_empty_${runId}`;
    const emptyEmail = `insp_empty_${runId}@example.com`;
    const password = "StrongPassword123!";

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: emptyUsername,
        email: emptyEmail,
        password,
      }),
    });
    const regBody = await regRes.json();
    assert.equal(regRes.status, 201);
    createdUserIds.push(regBody.data.user.id);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: emptyEmail, password }),
    });
    assert.equal(loginRes.status, 200);
    const emptyCookie = extractCookie(loginRes);

    const onboardRes = await fetch(`${baseUrl}/api/company/profile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: emptyCookie,
      },
      body: JSON.stringify({
        name: `PT Tanpa Armada ${runId}`,
        industry_category: "Logistik & Transportasi",
        address: "Jl. Kosong No. 9, Bandung",
      }),
    });
    const onboardBody = await onboardRes.json();
    assert.equal(onboardRes.status, 201);
    const emptyCompanyId = onboardBody.data.company.id;
    createdCompanyIds.push(emptyCompanyId);

    const detailRes = await fetch(
      `${baseUrl}/api/admin/companies/${emptyCompanyId}`,
      { headers: { Cookie: superAdminCookie } }
    );
    const detailBody = await detailRes.json();
    assert.equal(detailRes.status, 200);
    assert.equal(detailBody.success, true);
    assert.ok(Array.isArray(detailBody.data.documents));
    assert.ok(Array.isArray(detailBody.data.vehicles));
    assert.deepEqual(detailBody.data.vehicles, []);

    // PATCH /api/admin/companies/:id/verification juga harus mengembalikan array vehicles
    const rejectRes = await fetch(
      `${baseUrl}/api/admin/companies/${companyId}/verification`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: superAdminCookie,
        },
        body: JSON.stringify({
          decision: "rejected",
          review_note: "Uji kontrak respons detail perusahaan",
        }),
      }
    );
    const rejectBody = await rejectRes.json();
    assert.equal(rejectRes.status, 200);
    assert.ok(Array.isArray(rejectBody.data.vehicles));
    assert.equal(rejectBody.data.vehicles.length, 2);
  });
});
