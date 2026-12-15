import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import { createApp } from "../src/app.js";
import { closeDatabasePool, getDatabasePool } from "../src/config/database.js";
import { deleteStoredFile } from "../src/config/storage.js";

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
const createdBookingIds = [];

let server;
let baseUrl;

// Companies:
// - Requester Company (R)
// - Provider 1 Company (P1, verified)
// - Provider 2 Company (P2, verified)
// - Outsider Company (O, verified)
let reqCookie = "";
let reqCompanyId = "";
let reqUserId = "";

let prov1Cookie = "";
let prov1CompanyId = "";
let prov1UserId = "";

let prov2Cookie = "";
let prov2CompanyId = "";
let prov2UserId = "";

let outsiderCookie = "";
let driver1Cookie = "";
let adminCookie = "";

let reqVehicleId = "";
let prov1VehicleId = "";
let prov2VehicleId = "";
let prov1DriverUserId = "";
let prov2DriverUserId = "";
let reqDriverUserId = "";

// Future schedule anchors (year 2028 so planned_departure_at > NOW())
const PICKUP_ISO = "2028-04-10T06:00:00.000Z";
const TRIP_DEP_ISO = "2028-04-10T08:00:00.000Z";
const TRIP_ARR_ISO = "2028-04-11T08:00:00.000Z";
const DEADLINE_ISO = "2028-04-11T18:00:00.000Z";
const LATE_ARR_ISO = "2028-04-12T06:00:00.000Z";

function extractCookie(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  assert.ok(setCookies.length > 0, "Expected Set-Cookie header");
  return setCookies[0].split(";")[0];
}

async function setupCompany(suffix, companyName, verified) {
  const username = `bk_comp_${suffix}_${runId}`;
  const email = `bk_comp_${suffix}_${runId}@example.com`;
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
      address: `Jl. Booking ${suffix} No. 1, Jakarta`,
    }),
  });
  const onboardBody = await onboardRes.json();
  assert.equal(onboardRes.status, 201);
  const companyId = onboardBody.data.company.id;
  createdCompanyIds.push(companyId);

  if (verified) {
    const pool = getDatabasePool();
    await pool.query(
      "UPDATE companies SET verification_status = 'verified' WHERE id = $1",
      [companyId]
    );
  }

  return { cookie, companyId, userId };
}

async function setupVehicle(cookie, payload) {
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
  const id = body.data.vehicle.id;
  createdVehicleIds.push(id);
  return id;
}

async function setupDriver(companyCookie, suffix) {
  const username = `bk_drv_${suffix}_${runId}`;
  const email = `bk_drv_${suffix}_${runId}@example.com`;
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
      phone_number: "+62 813 2222 3333",
      license_number: `SIM-BK-${suffix.toUpperCase()}-${runId}`,
      license_type: "B1_UMUM",
      license_expires_at: "2030-12-31",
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
  const cookie = extractCookie(loginRes);

  return { userId: body.data.driver.user_id, cookie };
}

async function createAndPublishTrip(cookie, payload) {
  const draftRes = await fetch(`${baseUrl}/api/trips`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
    },
    body: JSON.stringify(payload),
  });
  const draftBody = await draftRes.json();
  assert.equal(draftRes.status, 201);
  const tripId = draftBody.data.trip.id;
  createdTripIds.push(tripId);

  const pubRes = await fetch(`${baseUrl}/api/trips/${tripId}/publish`, {
    method: "POST",
    headers: { Cookie: cookie },
  });
  const pubBody = await pubRes.json();
  assert.equal(pubRes.status, 200);
  assert.equal(pubBody.data.trip.status, "scheduled");
  return pubBody.data.trip;
}

async function createShipment(cookie, payload) {
  const res = await fetch(`${baseUrl}/api/shipments`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  assert.equal(res.status, 201);
  createdShipmentIds.push(body.data.shipment.id);
  return body.data.shipment;
}

describe("Nexus Load Booking System", () => {
  let eligibleTripP1Id = "";
  let eligibleTripP2Id = "";
  let ownCompanyTripId = "";
  let lowCapacityTripId = "";
  let wrongRouteTripId = "";
  let lateDeadlineTripId = "";

  let primaryShipmentId = "";
  let secondShipmentId = "";

  let bookingOnP1Id = "";
  let bookingOnP2Id = "";

  before(async () => {
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const req = await setupCompany("r", `PT Requester ${runId}`, true);
    reqCookie = req.cookie;
    reqCompanyId = req.companyId;
    reqUserId = req.userId;

    const p1 = await setupCompany("p1", `PT Provider Satu ${runId}`, true);
    prov1Cookie = p1.cookie;
    prov1CompanyId = p1.companyId;
    prov1UserId = p1.userId;

    const p2 = await setupCompany("p2", `PT Provider Dua ${runId}`, true);
    prov2Cookie = p2.cookie;
    prov2CompanyId = p2.companyId;
    prov2UserId = p2.userId;

    const out = await setupCompany("o", `PT Outsider ${runId}`, true);
    outsiderCookie = out.cookie;

    reqVehicleId = await setupVehicle(reqCookie, {
      plate_number: `B 1001 B${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 12000,
      max_volume_m3: 45,
      allowed_cargo_types: ["Electronics"],
    });
    prov1VehicleId = await setupVehicle(prov1Cookie, {
      plate_number: `B 2001 B${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 12000,
      max_volume_m3: 45,
      allowed_cargo_types: ["Electronics"],
    });
    prov2VehicleId = await setupVehicle(prov2Cookie, {
      plate_number: `B 3001 B${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 12000,
      max_volume_m3: 45,
      allowed_cargo_types: ["Electronics"],
    });

    const drvR = await setupDriver(reqCookie, "r");
    reqDriverUserId = drvR.userId;

    const drv1 = await setupDriver(prov1Cookie, "p1");
    prov1DriverUserId = drv1.userId;
    driver1Cookie = drv1.cookie;

    const drv2 = await setupDriver(prov2Cookie, "p2");
    prov2DriverUserId = drv2.userId;

    // Super Admin
    const pool = getDatabasePool();
    const adminPassword = "SuperAdminPassword123!";
    const adminHash = await bcrypt.hash(adminPassword, 10);
    const adminEmail = `bk_admin_${runId}@example.com`;
    const adminRes = await pool.query(
      `INSERT INTO users (username, email, password_hash, account_type, is_active)
       VALUES ($1, $2, $3, 'super_admin', TRUE)
       RETURNING id`,
      [`bk_admin_${runId}`, adminEmail, adminHash]
    );
    createdUserIds.push(adminRes.rows[0].id);
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: adminEmail, password: adminPassword }),
    });
    adminCookie = extractCookie(adminLoginRes);

    // Primary Shipment (Jakarta -> Surabaya, 7000 kg, 25 m3, Wingbox)
    const primaryShipment = await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: PICKUP_ISO,
      delivery_deadline_at: DEADLINE_ISO,
      cargo_type: "Electronics",
      weight_kg: 7000,
      volume_m3: 25,
      required_vehicle_type: "Wingbox",
    });
    primaryShipmentId = primaryShipment.id;

    // Secondary Shipment for capacity / race testing (6000 kg, 20 m3)
    const secondShipment = await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: PICKUP_ISO,
      delivery_deadline_at: DEADLINE_ISO,
      cargo_type: "General Cargo",
      weight_kg: 6000,
      volume_m3: 20,
      required_vehicle_type: "Wingbox",
    });
    secondShipmentId = secondShipment.id;

    // 1a. Eligible Trip P1 (spasi & huruf besar berbeda untuk menguji normalisasi, 10000 kg, 35 m3)
    const tripP1 = await createAndPublishTrip(prov1Cookie, {
      vehicle_id: prov1VehicleId,
      driver_user_id: prov1DriverUserId,
      origin_location: "  jakarta ",
      destination_location: "SURABAYA",
      planned_departure_at: TRIP_DEP_ISO,
      planned_arrival_at: TRIP_ARR_ISO,
      offered_weight_kg: 10000,
      offered_volume_m3: 35,
    });
    eligibleTripP1Id = tripP1.id;

    // 1b. Eligible Trip P2 (slot berbeda agar driver tidak bentrok, dalam deadline)
    const tripP2 = await createAndPublishTrip(prov2Cookie, {
      vehicle_id: prov2VehicleId,
      driver_user_id: prov2DriverUserId,
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      planned_departure_at: "2028-04-10T09:00:00.000Z",
      planned_arrival_at: "2028-04-11T10:00:00.000Z",
      offered_weight_kg: 10000,
      offered_volume_m3: 35,
    });
    eligibleTripP2Id = tripP2.id;

    // 2. Own company trip (tidak boleh muncul di available-trips)
    const ownTrip = await createAndPublishTrip(reqCookie, {
      vehicle_id: reqVehicleId,
      driver_user_id: reqDriverUserId,
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      planned_departure_at: TRIP_DEP_ISO,
      planned_arrival_at: TRIP_ARR_ISO,
      offered_weight_kg: 10000,
      offered_volume_m3: 35,
    });
    ownCompanyTripId = ownTrip.id;

    // 3. Low capacity trip on P2 (tanggal berbeda, offered_weight_kg < 7000) -> wait, must still match schedule window?
    // Gunakan P2 di window 2028-04-11T00:00 .. 2028-04-11T16:00? Tidak boleh overlap dengan tripP2!
    // Buat vehicle kedua di P1 + driver kedua di P1 supaya non-overlapping? Lebih sederhana:
    const prov1Veh2 = await setupVehicle(prov1Cookie, {
      plate_number: `B 2002 B${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 12000,
      max_volume_m3: 45,
      allowed_cargo_types: ["Electronics"],
    });
    const drvP1Extra1 = await setupDriver(prov1Cookie, "p1x1");
    const lowCapTrip = await createAndPublishTrip(prov1Cookie, {
      vehicle_id: prov1Veh2,
      driver_user_id: drvP1Extra1.userId,
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      planned_departure_at: TRIP_DEP_ISO,
      planned_arrival_at: TRIP_ARR_ISO,
      offered_weight_kg: 5000, // Kurang dari 7000
      offered_volume_m3: 35,
    });
    lowCapacityTripId = lowCapTrip.id;

    // 4. Wrong route trip
    const prov1Veh3 = await setupVehicle(prov1Cookie, {
      plate_number: `B 2003 B${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 12000,
      max_volume_m3: 45,
      allowed_cargo_types: ["Electronics"],
    });
    const drvP1Extra2 = await setupDriver(prov1Cookie, "p1x2");
    const wrongRouteTrip = await createAndPublishTrip(prov1Cookie, {
      vehicle_id: prov1Veh3,
      driver_user_id: drvP1Extra2.userId,
      origin_location: "Jakarta",
      destination_location: "Bandung",
      planned_departure_at: TRIP_DEP_ISO,
      planned_arrival_at: TRIP_ARR_ISO,
      offered_weight_kg: 10000,
      offered_volume_m3: 35,
    });
    wrongRouteTripId = wrongRouteTrip.id;

    // 5. Late deadline trip (arrival > shipment deadline)
    const prov1Veh4 = await setupVehicle(prov1Cookie, {
      plate_number: `B 2004 B${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 12000,
      max_volume_m3: 45,
      allowed_cargo_types: ["Electronics"],
    });
    const drvP1Extra3 = await setupDriver(prov1Cookie, "p1x3");
    const lateTrip = await createAndPublishTrip(prov1Cookie, {
      vehicle_id: prov1Veh4,
      driver_user_id: drvP1Extra3.userId,
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      planned_departure_at: TRIP_DEP_ISO,
      planned_arrival_at: LATE_ARR_ISO,
      offered_weight_kg: 10000,
      offered_volume_m3: 35,
    });
    lateDeadlineTripId = lateTrip.id;
  });

  after(async () => {
    const pool = getDatabasePool();

    if (createdBookingIds.length > 0) {
      await pool.query("DELETE FROM bookings WHERE id = ANY($1::uuid[])", [
        createdBookingIds,
      ]);
    }
    if (createdTripIds.length > 0) {
      const reportPhotosRes = await pool.query(
        "SELECT photo_url FROM trip_reports WHERE trip_id = ANY($1::uuid[]) AND photo_url IS NOT NULL",
        [createdTripIds]
      );
      for (const row of reportPhotosRes.rows) {
        await deleteStoredFile(row.photo_url);
      }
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

  it("1-5. Requester melihat trip memenuhi syarat, sedangkan trip sendiri, kurang kapasitas, beda rute, dan lewat deadline tidak ditampilkan", async () => {
    const res = await fetch(
      `${baseUrl}/api/bookings/available-trips?shipmentRequestId=${primaryShipmentId}`,
      { headers: { Cookie: reqCookie } }
    );
    const body = await res.json();
    assert.equal(res.status, 200);
    const tripIds = body.data.available_trips.map((t) => t.id);

    assert.ok(tripIds.includes(eligibleTripP1Id));
    assert.ok(tripIds.includes(eligibleTripP2Id));
    assert.ok(!tripIds.includes(ownCompanyTripId));
    assert.ok(!tripIds.includes(lowCapacityTripId));
    assert.ok(!tripIds.includes(wrongRouteTripId));
    assert.ok(!tripIds.includes(lateDeadlineTripId));

    const p1TripInfo = body.data.available_trips.find(
      (t) => t.id === eligibleTripP1Id
    );
    assert.equal(p1TripInfo.remaining_weight_kg, 10000);
    assert.equal(p1TripInfo.remaining_volume_m3, 35);
    assert.equal(p1TripInfo.provider_company.id, prov1CompanyId);
  });

  it("6, 7, 8, 9, 14, 18. Buat booking pending, tolak shipment asing & duplikat, terima salah satu, dan auto-cancel pending lainnya + notifikasi", async () => {
    // 7. Tidak bisa booking untuk shipment perusahaan lain
    const foreignRes = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: outsiderCookie,
      },
      body: JSON.stringify({
        shipmentRequestId: primaryShipmentId,
        tripId: eligibleTripP1Id,
      }),
    });
    assert.equal(foreignRes.status, 404);

    // 6a. Requester membuat booking pending ke P1
    const book1Res = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: reqCookie,
      },
      body: JSON.stringify({
        shipmentRequestId: primaryShipmentId,
        tripId: eligibleTripP1Id,
      }),
    });
    const book1Body = await book1Res.json();
    assert.equal(book1Res.status, 201);
    assert.equal(book1Body.data.booking.status, "pending");
    assert.equal(book1Body.data.booking.allocated_weight_kg, 7000);
    assert.equal(book1Body.data.booking.allocated_volume_m3, 25);
    assert.equal(book1Body.data.booking.agreed_price_idr, null);
    bookingOnP1Id = book1Body.data.booking.id;
    createdBookingIds.push(bookingOnP1Id);

    // 8. Duplicate pending pada shipment & trip yang sama ditolak (409)
    const dupRes = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: reqCookie,
      },
      body: JSON.stringify({
        shipmentRequestId: primaryShipmentId,
        tripId: eligibleTripP1Id,
      }),
    });
    const dupBody = await dupRes.json();
    assert.equal(dupRes.status, 409);
    assert.equal(dupBody.error.code, "DUPLICATE_PENDING_BOOKING");

    // 6b. Satu shipment boleh punya booking pending ke trip berbeda (P2)
    const book2Res = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: reqCookie,
      },
      body: JSON.stringify({
        shipmentRequestId: primaryShipmentId,
        tripId: eligibleTripP2Id,
      }),
    });
    const book2Body = await book2Res.json();
    assert.equal(book2Res.status, 201);
    bookingOnP2Id = book2Body.data.booking.id;
    createdBookingIds.push(bookingOnP2Id);

    // 9. P1 menerima booking -> confirmed, shipment -> matched, booking di P2 auto-cancelled
    const acceptRes = await fetch(
      `${baseUrl}/api/bookings/${bookingOnP1Id}/accept`,
      {
        method: "PATCH",
        headers: { Cookie: prov1Cookie },
      }
    );
    const acceptBody = await acceptRes.json();
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptBody.data.booking.status, "confirmed");
    assert.ok(acceptBody.data.booking.agreed_at);
    assert.equal(acceptBody.data.booking.shipment.status, "matched");

    // 14. Cek booking P2 sudah otomatis cancelled dan tidak bisa diterima lagi
    const p2DetailRes = await fetch(
      `${baseUrl}/api/bookings/${bookingOnP2Id}`,
      { headers: { Cookie: prov2Cookie } }
    );
    const p2DetailBody = await p2DetailRes.json();
    assert.equal(p2DetailBody.data.booking.status, "cancelled");

    const acceptCancelledRes = await fetch(
      `${baseUrl}/api/bookings/${bookingOnP2Id}/accept`,
      {
        method: "PATCH",
        headers: { Cookie: prov2Cookie },
      }
    );
    assert.equal(acceptCancelledRes.status, 409);

    // 18. Cek notifikasi terbentuk (requested ke P1 & P2, accepted ke R, auto_cancelled ke P2)
    const pool = getDatabasePool();
    const notifP1 = await pool.query(
      "SELECT notification_type FROM notifications WHERE user_id = $1",
      [prov1UserId]
    );
    assert.ok(
      notifP1.rows.some((r) => r.notification_type === "booking_requested")
    );

    const notifR = await pool.query(
      "SELECT notification_type FROM notifications WHERE user_id = $1",
      [reqUserId]
    );
    assert.ok(
      notifR.rows.some((r) => r.notification_type === "booking_accepted")
    );

    const notifP2 = await pool.query(
      "SELECT notification_type FROM notifications WHERE user_id = $1",
      [prov2UserId]
    );
    assert.ok(
      notifP2.rows.some((r) => r.notification_type === "booking_auto_cancelled")
    );
  });

  it("10, 12. Provider menolak booking pending & perusahaan lain tidak dapat mengakses/mengubah booking", async () => {
    const rejectTargetRes = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: reqCookie,
      },
      body: JSON.stringify({
        shipmentRequestId: secondShipmentId,
        tripId: eligibleTripP2Id,
      }),
    });
    const rejectTargetBody = await rejectTargetRes.json();
    assert.equal(rejectTargetRes.status, 201);
    const rejectBookingId = rejectTargetBody.data.booking.id;
    createdBookingIds.push(rejectBookingId);

    // 12. Outsider ditolak melihat & menolak
    const outDetailRes = await fetch(
      `${baseUrl}/api/bookings/${rejectBookingId}`,
      { headers: { Cookie: outsiderCookie } }
    );
    assert.equal(outDetailRes.status, 404);

    const outRejectRes = await fetch(
      `${baseUrl}/api/bookings/${rejectBookingId}/reject`,
      {
        method: "PATCH",
        headers: { Cookie: outsiderCookie },
      }
    );
    assert.equal(outRejectRes.status, 404);

    // 10. Provider 2 menolak booking pending -> rejected
    const rejectRes = await fetch(
      `${baseUrl}/api/bookings/${rejectBookingId}/reject`,
      {
        method: "PATCH",
        headers: { Cookie: prov2Cookie },
      }
    );
    const rejectBody = await rejectRes.json();
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectBody.data.booking.status, "rejected");
  });

  it("13 & 17. Dua booking tidak dapat melebihi kapasitas trip (termasuk race), dan pembatalan mengembalikan kapasitas & status shipment open", async () => {
    // Saat ini trip P1 (kapasitas 10000 kg / 35 m3) sudah terpakai 7000 kg / 25 m3 (sisa 3000 kg / 10 m3).
    // Shipment 2 butuh 6000 kg -> tidak boleh muncul di available-trips dan ditolak di POST /api/bookings
    const availRes = await fetch(
      `${baseUrl}/api/bookings/available-trips?shipmentRequestId=${secondShipmentId}`,
      { headers: { Cookie: reqCookie } }
    );
    const availBody = await availRes.json();
    assert.equal(availRes.status, 200);
    assert.ok(
      !availBody.data.available_trips.some((t) => t.id === eligibleTripP1Id)
    );

    const overCapCreateRes = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: reqCookie,
      },
      body: JSON.stringify({
        shipmentRequestId: secondShipmentId,
        tripId: eligibleTripP1Id,
      }),
    });
    assert.equal(overCapCreateRes.status, 409);

    // Uji skenario kapasitas cukup sebelum accept, lalu dua shipment 6000 kg berlomba di tripP2 (kapasitas 10000 kg)
    const raceShipment = await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: PICKUP_ISO,
      delivery_deadline_at: DEADLINE_ISO,
      cargo_type: "General Cargo",
      weight_kg: 6000,
      volume_m3: 20,
      required_vehicle_type: "Wingbox",
    });

    const raceBook1Res = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: reqCookie,
      },
      body: JSON.stringify({
        shipmentRequestId: secondShipmentId,
        tripId: eligibleTripP2Id,
      }),
    });
    const raceBook1 = (await raceBook1Res.json()).data.booking;
    createdBookingIds.push(raceBook1.id);

    const raceBook2Res = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: reqCookie,
      },
      body: JSON.stringify({
        shipmentRequestId: raceShipment.id,
        tripId: eligibleTripP2Id,
      }),
    });
    const raceBook2 = (await raceBook2Res.json()).data.booking;
    createdBookingIds.push(raceBook2.id);

    // Jalankan accept paralel terhadap tripP2 (6000 + 6000 = 12000 > 10000): hanya 1 boleh sukses (200), 1 harus ditolak (409)
    const [accA, accB] = await Promise.all([
      fetch(`${baseUrl}/api/bookings/${raceBook1.id}/accept`, {
        method: "PATCH",
        headers: { Cookie: prov2Cookie },
      }),
      fetch(`${baseUrl}/api/bookings/${raceBook2.id}/accept`, {
        method: "PATCH",
        headers: { Cookie: prov2Cookie },
      }),
    ]);

    const statuses = [accA.status, accB.status].sort();
    assert.deepEqual(statuses, [200, 409]);

    const winningBookingId = accA.status === 200 ? raceBook1.id : raceBook2.id;
    const losingShipmentId =
      accA.status === 200 ? raceShipment.id : secondShipmentId;

    // 17. Batalkan winning booking -> kapasitas trip P2 kembali 10000 kg dan shipment kembali open
    const cancelConfirmedRes = await fetch(
      `${baseUrl}/api/bookings/${winningBookingId}/cancel`,
      {
        method: "PATCH",
        headers: { Cookie: reqCookie },
      }
    );
    const cancelConfirmedBody = await cancelConfirmedRes.json();
    assert.equal(cancelConfirmedRes.status, 200);
    assert.equal(cancelConfirmedBody.data.booking.status, "cancelled");
    assert.equal(cancelConfirmedBody.data.booking.shipment.status, "open");

    // Verifikasi trip P2 kembali muncul dengan remaining_weight_kg = 10000 untuk losingShipmentId
    const afterCancelAvailRes = await fetch(
      `${baseUrl}/api/bookings/available-trips?shipmentRequestId=${losingShipmentId}`,
      { headers: { Cookie: reqCookie } }
    );
    const afterCancelAvailBody = await afterCancelAvailRes.json();
    assert.equal(afterCancelAvailRes.status, 200);
    const p2AfterCancel = afterCancelAvailBody.data.available_trips.find(
      (t) => t.id === eligibleTripP2Id
    );
    assert.ok(p2AfterCancel);
    assert.equal(p2AfterCancel.remaining_weight_kg, 10000);
  });

  it("15, 16, 11b, 18. Sinkronisasi status Trip -> Booking -> Shipment (departure -> in_transit/in_progress, arrival -> completed) + larangan cancel aktif + tolakan Driver/Super Admin", async () => {
    // 15. Driver P1 melaporkan departure pada eligibleTripP1Id
    const depRes = await fetch(
      `${baseUrl}/api/driver/trips/${eligibleTripP1Id}/reports`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: driver1Cookie,
        },
        body: JSON.stringify({
          report_type: "departure",
          reported_location: "Pulogadung, Jakarta",
        }),
      }
    );
    const depBody = await depRes.json();
    assert.equal(depRes.status, 201);
    assert.equal(depBody.data.trip.status, "in_transit");

    const midBookingRes = await fetch(
      `${baseUrl}/api/bookings/${bookingOnP1Id}`,
      { headers: { Cookie: reqCookie } }
    );
    const midBookingBody = await midBookingRes.json();
    assert.equal(midBookingRes.status, 200);
    assert.equal(midBookingBody.data.booking.status, "in_progress");
    assert.equal(midBookingBody.data.booking.shipment.status, "in_transit");

    // 11b. Pembatalan booking yang sudah in_progress harus ditolak (409)
    const cancelInProgressRes = await fetch(
      `${baseUrl}/api/bookings/${bookingOnP1Id}/cancel`,
      {
        method: "PATCH",
        headers: { Cookie: reqCookie },
      }
    );
    assert.equal(cancelInProgressRes.status, 409);

    // 16. Driver P1 melaporkan arrival pada eligibleTripP1Id
    const arrRes = await fetch(
      `${baseUrl}/api/driver/trips/${eligibleTripP1Id}/reports`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: driver1Cookie,
        },
        body: JSON.stringify({
          report_type: "arrival",
          reported_location: "Tanjung Perak, Surabaya",
        }),
      }
    );
    const arrBody = await arrRes.json();
    assert.equal(arrRes.status, 201);
    assert.equal(arrBody.data.trip.status, "completed");

    const doneBookingRes = await fetch(
      `${baseUrl}/api/bookings/${bookingOnP1Id}`,
      { headers: { Cookie: reqCookie } }
    );
    const doneBookingBody = await doneBookingRes.json();
    assert.equal(doneBookingRes.status, 200);
    assert.equal(doneBookingBody.data.booking.status, "completed");
    assert.equal(doneBookingBody.data.booking.shipment.status, "completed");

    // 18. Notifikasi trip_departure & trip_arrival dikirim ke requester company
    const pool = getDatabasePool();
    const reqNotifs = await pool.query(
      "SELECT notification_type FROM notifications WHERE user_id = $1",
      [reqUserId]
    );
    const types = reqNotifs.rows.map((r) => r.notification_type);
    assert.ok(types.includes("trip_departure"));
    assert.ok(types.includes("trip_arrival"));
    assert.ok(types.includes("booking_rejected"));

    // Driver dan Super Admin ditolak akses endpoint Booking (HTTP 403)
    for (const cookie of [driver1Cookie, adminCookie]) {
      const bRes = await fetch(`${baseUrl}/api/bookings`, {
        headers: { Cookie: cookie },
      });
      assert.equal(bRes.status, 403);
    }
  });

  it("19. Driver Contact Sharing & Privacy: RBAC ketat per status booking, AI/listing tertutup, tanpa field sensitif, dan foto laporan terotorisasi", async () => {
    const VALID_PNG = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
    ]);

    // Siapkan kendaraan & driver baru khusus uji skenario kontak & foto laporan
    const drvShare = await setupDriver(prov1Cookie, "share1");
    const vehShareId = await setupVehicle(prov1Cookie, {
      plate_number: `B 9090 S${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 12000,
      max_volume_m3: 45,
      allowed_cargo_types: ["Electronics", "General Cargo"],
    });
    const shareTrip = await createAndPublishTrip(prov1Cookie, {
      vehicle_id: vehShareId,
      driver_user_id: drvShare.userId,
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      planned_departure_at: "2028-06-10T08:00:00.000Z",
      planned_arrival_at: "2028-06-11T08:00:00.000Z",
      offered_weight_kg: 10000,
      offered_volume_m3: 35,
    });

    // Trip lain milik provider 2 untuk menguji larangan akses silang trip foto
    const otherTrip = await createAndPublishTrip(prov2Cookie, {
      vehicle_id: await setupVehicle(prov2Cookie, {
        plate_number: `B 9191 S${runId.slice(0, 2).toUpperCase()}`,
        vehicle_type: "Wingbox",
        max_weight_kg: 12000,
        max_volume_m3: 45,
        allowed_cargo_types: ["General Cargo"],
      }),
      driver_user_id: (await setupDriver(prov2Cookie, "share2")).userId,
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      planned_departure_at: "2028-06-10T09:00:00.000Z",
      planned_arrival_at: "2028-06-11T09:00:00.000Z",
      offered_weight_kg: 10000,
      offered_volume_m3: 35,
    });

    const shipMain = await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2028-06-10T06:00:00.000Z",
      delivery_deadline_at: "2028-06-11T18:00:00.000Z",
      cargo_type: "Electronics",
      weight_kg: 3000,
      volume_m3: 10,
      required_vehicle_type: "Wingbox",
    });

    const shipCancel = await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2028-06-10T06:00:00.000Z",
      delivery_deadline_at: "2028-06-11T18:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 2000,
      volume_m3: 8,
      required_vehicle_type: "Wingbox",
    });

    const shipReject = await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2028-06-10T06:00:00.000Z",
      delivery_deadline_at: "2028-06-11T18:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 2000,
      volume_m3: 8,
      required_vehicle_type: "Wingbox",
    });

    // Shipment terpisah yang hanya memesan otherTrip (bukan shareTrip)
    const shipOtherTrip = await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2028-06-10T06:00:00.000Z",
      delivery_deadline_at: "2028-06-11T18:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 2000,
      volume_m3: 8,
      required_vehicle_type: "Wingbox",
    });

    // Available trips tidak membocorkan kontak driver
    const availRes = await fetch(
      `${baseUrl}/api/bookings/available-trips?shipmentRequestId=${shipMain.id}`,
      { headers: { Cookie: reqCookie } }
    );
    const availBody = await availRes.json();
    assert.equal(availRes.status, 200);
    for (const availTrip of availBody.data.available_trips) {
      assert.equal("driver" in availTrip, false);
      assert.equal("driver_contact" in availTrip, false);
    }

    // Buat booking: pending, cancelled, rejected, dan confirmed pada otherTrip
    const createBk = async (shipmentId, tripId) => {
      const r = await fetch(`${baseUrl}/api/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: reqCookie },
        body: JSON.stringify({ shipmentRequestId: shipmentId, tripId }),
      });
      const b = await r.json();
      assert.equal(r.status, 201);
      createdBookingIds.push(b.data.booking.id);
      return b.data.booking;
    };

    const mainBooking = await createBk(shipMain.id, shareTrip.id);
    const cancelBooking = await createBk(shipCancel.id, shareTrip.id);
    const rejectBooking = await createBk(shipReject.id, shareTrip.id);
    const otherTripBooking = await createBk(shipOtherTrip.id, otherTrip.id);

    // 1. Unauthenticated ditolak
    assert.equal((await fetch(`${baseUrl}/api/bookings`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/bookings/${mainBooking.id}`)).status,
      401
    );

    // 2. Booking pending -> driver_contact === null, trip_reports === [], shipment approved_booking_id === null
    const pendingDetailRes = await fetch(
      `${baseUrl}/api/bookings/${mainBooking.id}`,
      { headers: { Cookie: reqCookie } }
    );
    const pendingDetailBody = await pendingDetailRes.json();
    assert.equal(pendingDetailRes.status, 200);
    assert.equal(pendingDetailBody.data.booking.driver_contact, null);
    assert.deepEqual(pendingDetailBody.data.booking.trip_reports, []);

    const shipBeforeRes = await fetch(`${baseUrl}/api/shipments/${shipMain.id}`, {
      headers: { Cookie: reqCookie },
    });
    const shipBeforeBody = await shipBeforeRes.json();
    assert.equal(shipBeforeRes.status, 200);
    assert.equal(shipBeforeBody.data.shipment.approved_booking_id, null);
    assert.equal("driver_contact" in shipBeforeBody.data.shipment, false);

    // 3 & 4. Rejected & Cancelled -> driver_contact === null
    await fetch(`${baseUrl}/api/bookings/${cancelBooking.id}/cancel`, {
      method: "PATCH",
      headers: { Cookie: reqCookie },
    });
    await fetch(`${baseUrl}/api/bookings/${rejectBooking.id}/reject`, {
      method: "PATCH",
      headers: { Cookie: prov1Cookie },
    });

    for (const deniedId of [cancelBooking.id, rejectBooking.id]) {
      const deniedRes = await fetch(`${baseUrl}/api/bookings/${deniedId}`, {
        headers: { Cookie: reqCookie },
      });
      const deniedBody = await deniedRes.json();
      assert.equal(deniedRes.status, 200);
      assert.equal(deniedBody.data.booking.driver_contact, null);
      assert.deepEqual(deniedBody.data.booking.trip_reports, []);
    }

    // Konfirmasi booking otherTripBooking (bukan shareTrip) untuk uji isolasi foto antar-trip
    await fetch(`${baseUrl}/api/bookings/${otherTripBooking.id}/accept`, {
      method: "PATCH",
      headers: { Cookie: prov2Cookie },
    });

    // Driver melaporkan departure + incident (berfoto PNG) saat booking mainBooking masih PENDING -> requester tetap dilarang akses foto
    const depShareRes = await fetch(
      `${baseUrl}/api/driver/trips/${shareTrip.id}/reports`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: drvShare.cookie },
        body: JSON.stringify({
          report_type: "departure",
          reported_location: "Jakarta Utara",
        }),
      }
    );
    assert.equal(depShareRes.status, 201);

    // Kembalikan status trip ke scheduled sementara atau gunakan trip lain untuk accept?
    // Catatan: acceptCompanyBooking mensyaratkan trip.status === 'scheduled'.
    // Oleh karena itu uji acceptCompanyBooking lebih dulu pada mainBooking, baru departure + incident!
    // (Trip shareTrip saat ini sudah terlanjur in_transit karena departure di atas -> batalkan/ganti dengan trip shareTrip2 untuk fase confirmed->in_progress->completed!)
    const shareTrip2 = await createAndPublishTrip(prov1Cookie, {
      vehicle_id: await setupVehicle(prov1Cookie, {
        plate_number: `B 9292 S${runId.slice(0, 2).toUpperCase()}`,
        vehicle_type: "Wingbox",
        max_weight_kg: 12000,
        max_volume_m3: 45,
        allowed_cargo_types: ["Electronics"],
      }),
      driver_user_id: (await setupDriver(prov1Cookie, "share3")).userId,
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      planned_departure_at: "2028-06-15T08:00:00.000Z",
      planned_arrival_at: "2028-06-16T08:00:00.000Z",
      offered_weight_kg: 10000,
      offered_volume_m3: 35,
    });
    const shipShare2 = await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2028-06-15T06:00:00.000Z",
      delivery_deadline_at: "2028-06-16T18:00:00.000Z",
      cargo_type: "Electronics",
      weight_kg: 3000,
      volume_m3: 10,
      required_vehicle_type: "Wingbox",
    });
    const bookingShare2 = await createBk(shipShare2.id, shareTrip2.id);

    // Cari driver3 & login cookie untuk shareTrip2
    const pool = getDatabasePool();
    const drv3Res = await pool.query(
      `SELECT dp.user_id, u.email, dp.full_name, dp.phone_number
       FROM trips t
       INNER JOIN driver_profiles dp ON dp.user_id = t.driver_user_id
       INNER JOIN users u ON u.id = dp.user_id
       WHERE t.id = $1`,
      [shareTrip2.id]
    );
    const drv3Info = drv3Res.rows[0];
    const drv3LoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: drv3Info.email,
        password: "DriverStrong123!",
      }),
    });
    const drv3Cookie = extractCookie(drv3LoginRes);

    // Sebelum bookingShare2 disetujui -> pending tidak bisa melihat kontak di list/detail
    const listPendingRes = await fetch(
      `${baseUrl}/api/bookings?role=outgoing`,
      { headers: { Cookie: reqCookie } }
    );
    const listPendingBody = await listPendingRes.json();
    const pendingInList = listPendingBody.data.bookings.find(
      (b) => b.id === bookingShare2.id
    );
    assert.equal(pendingInList.driver_contact, null);

    // 5. Provider accept bookingShare2 -> status 'confirmed' -> driver_contact tersedia + approved_booking_id terisi
    const accShare2Res = await fetch(
      `${baseUrl}/api/bookings/${bookingShare2.id}/accept`,
      { method: "PATCH", headers: { Cookie: prov1Cookie } }
    );
    assert.equal(accShare2Res.status, 200);

    const confirmedDetailRes = await fetch(
      `${baseUrl}/api/bookings/${bookingShare2.id}`,
      { headers: { Cookie: reqCookie } }
    );
    const confirmedDetailBody = await confirmedDetailRes.json();
    assert.equal(confirmedDetailRes.status, 200);
    const confirmedBk = confirmedDetailBody.data.booking;
    assert.equal(confirmedBk.status, "confirmed");
    assert.deepEqual(Object.keys(confirmedBk.driver_contact).sort(), [
      "email",
      "full_name",
      "phone_number",
      "profile_photo_url",
    ]);
    assert.equal(confirmedBk.driver_contact.full_name, drv3Info.full_name);
    assert.equal(confirmedBk.driver_contact.email, drv3Info.email);
    assert.equal(confirmedBk.driver_contact.phone_number, drv3Info.phone_number);
    assert.equal(confirmedBk.driver_contact.profile_photo_url, null);
    assert.equal("password_hash" in confirmedBk.driver_contact, false);
    assert.equal("license_number" in confirmedBk.driver_contact, false);
    assert.equal("username" in confirmedBk.driver_contact, false);
    assert.equal(
      confirmedBk.trip.provider_company_name,
      `PT Provider Satu ${runId}`
    );

    const shipAfterRes = await fetch(
      `${baseUrl}/api/shipments/${shipShare2.id}`,
      { headers: { Cookie: reqCookie } }
    );
    const shipAfterBody = await shipAfterRes.json();
    assert.equal(shipAfterRes.status, 200);
    assert.equal(
      shipAfterBody.data.shipment.approved_booking_id,
      bookingShare2.id
    );
    assert.equal("driver_contact" in shipAfterBody.data.shipment, false);

    // 6 & 16. Driver melaporkan departure + incident dengan foto PNG -> in_progress + foto streaming
    const dep2Res = await fetch(
      `${baseUrl}/api/driver/trips/${shareTrip2.id}/reports`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: drv3Cookie },
        body: JSON.stringify({
          report_type: "departure",
          reported_location: "Cikarang",
        }),
      }
    );
    assert.equal(dep2Res.status, 201);

    const incForm = new FormData();
    incForm.append("report_type", "incident");
    incForm.append("reported_location", "Tol Cipali KM 102");
    incForm.append("description", "Ban pecah sedang diganti");
    incForm.append(
      "photo",
      new Blob([VALID_PNG], { type: "image/png" }),
      "incident.png"
    );
    const incRes = await fetch(
      `${baseUrl}/api/driver/trips/${shareTrip2.id}/reports`,
      {
        method: "POST",
        headers: { Cookie: drv3Cookie },
        body: incForm,
      }
    );
    const incBody = await incRes.json();
    assert.equal(incRes.status, 201);
    const incidentReportId = incBody.data.report.id;

    // Requester melihat booking in_progress + driver_contact + trip_reports (termasuk incident)
    const inProgDetailRes = await fetch(
      `${baseUrl}/api/bookings/${bookingShare2.id}`,
      { headers: { Cookie: reqCookie } }
    );
    const inProgDetailBody = await inProgDetailRes.json();
    assert.equal(inProgDetailRes.status, 200);
    assert.equal(inProgDetailBody.data.booking.status, "in_progress");
    assert.ok(inProgDetailBody.data.booking.driver_contact);
    assert.equal(inProgDetailBody.data.booking.trip_reports.length, 2);
    const incidentDto = inProgDetailBody.data.booking.trip_reports.find(
      (r) => r.report_type === "incident"
    );
    assert.ok(incidentDto);
    assert.equal(incidentDto.has_photo, true);
    assert.equal(
      incidentDto.photo_download_url,
      `/api/trips/${shareTrip2.id}/reports/${incidentReportId}/photo`
    );
    assert.equal("driver_user_id" in incidentDto, false);
    assert.equal("license_number" in incidentDto, false);

    // 14 & 16. Requester mengakses foto insiden melalui authenticated streaming
    const reqPhotoRes = await fetch(
      `${baseUrl}/api/trips/${shareTrip2.id}/reports/${incidentReportId}/photo`,
      { headers: { Cookie: reqCookie } }
    );
    assert.equal(reqPhotoRes.status, 200);
    assert.equal(reqPhotoRes.headers.get("content-type"), "image/png");
    assert.equal(
      reqPhotoRes.headers.get("x-content-type-options"),
      "nosniff"
    );
    const reqPhotoBuf = Buffer.from(await reqPhotoRes.arrayBuffer());
    assert.deepEqual(reqPhotoBuf, VALID_PNG);

    // 1. Unauthenticated ditolak pada foto
    assert.equal(
      (
        await fetch(
          `${baseUrl}/api/trips/${shareTrip2.id}/reports/${incidentReportId}/photo`
        )
      ).status,
      401
    );

    // 9. Outsider company ditolak booking detail & foto
    assert.equal(
      (
        await fetch(`${baseUrl}/api/bookings/${bookingShare2.id}`, {
          headers: { Cookie: outsiderCookie },
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(
          `${baseUrl}/api/trips/${shareTrip2.id}/reports/${incidentReportId}/photo`,
          { headers: { Cookie: outsiderCookie } }
        )
      ).status,
      404
    );

    // 15. Booking pada trip lain (otherTripBooking -> otherTrip) tidak bisa dipakai untuk mengakses foto shareTrip2
    // Requester lain (prov2 tidak terlibat pada shareTrip2, sedangkan req memiliki otherTripBooking saja pada otherTrip;
    // buat company P2 sebagai requester pada otherTrip lalu cek akses foto shareTrip2 -> harus ditolak 404)
    const outsiderReqShip = await createShipment(outsiderCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2028-06-10T06:00:00.000Z",
      delivery_deadline_at: "2028-06-11T18:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 1000,
      volume_m3: 4,
      required_vehicle_type: "Wingbox",
    });
    const outBkRes = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: outsiderCookie },
      body: JSON.stringify({
        shipmentRequestId: outsiderReqShip.id,
        tripId: otherTrip.id,
      }),
    });
    const outBk = (await outBkRes.json()).data.booking;
    createdBookingIds.push(outBk.id);
    await fetch(`${baseUrl}/api/bookings/${outBk.id}/accept`, {
      method: "PATCH",
      headers: { Cookie: prov2Cookie },
    });
    assert.equal(
      (
        await fetch(
          `${baseUrl}/api/trips/${shareTrip2.id}/reports/${incidentReportId}/photo`,
          { headers: { Cookie: outsiderCookie } }
        )
      ).status,
      404
    );

    // 11 & 12. Driver lain (driver1Cookie) dan Super Admin (adminCookie) ditolak
    assert.equal(
      (await fetch(`${baseUrl}/api/drivers`, { headers: { Cookie: driver1Cookie } }))
        .status,
      403
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/driver/trips/${shareTrip2.id}`, {
          headers: { Cookie: driver1Cookie },
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(
          `${baseUrl}/api/trips/${shareTrip2.id}/reports/${incidentReportId}/photo`,
          { headers: { Cookie: driver1Cookie } }
        )
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(
          `${baseUrl}/api/driver/trips/${shareTrip2.id}/reports/${incidentReportId}/photo`,
          { headers: { Cookie: driver1Cookie } }
        )
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/bookings/${bookingShare2.id}`, {
          headers: { Cookie: adminCookie },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/trips/${shareTrip2.id}`, {
          headers: { Cookie: adminCookie },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(
          `${baseUrl}/api/trips/${shareTrip2.id}/reports/${incidentReportId}/photo`,
          { headers: { Cookie: adminCookie } }
        )
      ).status,
      403
    );

    // 10. Provider (prov1) melihat driver lengkap (termasuk email & phone_number) di GET /api/trips/:id; requester tetap 404 di GET /api/trips/:id
    const provTripRes = await fetch(`${baseUrl}/api/trips/${shareTrip2.id}`, {
      headers: { Cookie: prov1Cookie },
    });
    const provTripBody = await provTripRes.json();
    assert.equal(provTripRes.status, 200);
    assert.equal(provTripBody.data.trip.driver.email, drv3Info.email);
    assert.equal(
      provTripBody.data.trip.driver.phone_number,
      drv3Info.phone_number
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/trips/${shareTrip2.id}`, {
          headers: { Cookie: reqCookie },
        })
      ).status,
      404
    );

    // 7. Arrival -> completed: kontak driver tetap tampil pada riwayat booking & foto masih dapat diakses
    const arr2Res = await fetch(
      `${baseUrl}/api/driver/trips/${shareTrip2.id}/reports`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: drv3Cookie },
        body: JSON.stringify({
          report_type: "arrival",
          reported_location: "Surabaya",
        }),
      }
    );
    assert.equal(arr2Res.status, 201);

    const completedDetailRes = await fetch(
      `${baseUrl}/api/bookings/${bookingShare2.id}`,
      { headers: { Cookie: reqCookie } }
    );
    const completedDetailBody = await completedDetailRes.json();
    assert.equal(completedDetailRes.status, 200);
    assert.equal(completedDetailBody.data.booking.status, "completed");
    assert.equal(completedDetailBody.data.booking.trip.status, "completed");
    assert.equal(
      completedDetailBody.data.booking.driver_contact.email,
      drv3Info.email
    );
    assert.equal(completedDetailBody.data.booking.trip_reports.length, 3);
    assert.equal(
      (
        await fetch(
          `${baseUrl}/api/trips/${shareTrip2.id}/reports/${incidentReportId}/photo`,
          { headers: { Cookie: reqCookie } }
        )
      ).status,
      200
    );
  });

  it("20. Driver Assignment Validation & Contact Status: trip tanpa driver ditolak pada listing, POST booking, accept (rollback), driver perusahaan lain ditolak, serta status kontak unassigned/pending/confirmed konsisten", async () => {
    const pool = getDatabasePool();

    const drvValid = await setupDriver(prov1Cookie, "val20");
    const drvOtherCompany = await setupDriver(prov2Cookie, "other20");
    const vehValidId = await setupVehicle(prov1Cookie, {
      plate_number: `B 9595 V${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 12000,
      max_volume_m3: 45,
      allowed_cargo_types: ["General Cargo"],
    });
    const vehNoDrvId = await setupVehicle(prov1Cookie, {
      plate_number: `B 9696 N${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 12000,
      max_volume_m3: 45,
      allowed_cargo_types: ["General Cargo"],
    });

    // 5a. Driver milik perusahaan lain (prov2) ditolak saat membuat trip oleh prov1
    const crossDriverTripRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: prov1Cookie },
      body: JSON.stringify({
        vehicle_id: vehValidId,
        driver_user_id: drvOtherCompany.userId,
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        planned_departure_at: "2028-07-10T08:00:00.000Z",
        planned_arrival_at: "2028-07-11T08:00:00.000Z",
        offered_weight_kg: 8000,
        offered_volume_m3: 30,
      }),
    });
    assert.equal(crossDriverTripRes.status, 404);

    // Trip valid milik prov1
    const tripWithDriver = await createAndPublishTrip(prov1Cookie, {
      vehicle_id: vehValidId,
      driver_user_id: drvValid.userId,
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      planned_departure_at: "2028-07-10T08:00:00.000Z",
      planned_arrival_at: "2028-07-11T08:00:00.000Z",
      offered_weight_kg: 10000,
      offered_volume_m3: 35,
    });

    // Trip scheduled tanpa driver (simulasi seed/SQL langsung)
    const noDriverInsertRes = await pool.query(
      `INSERT INTO trips (
         company_id, vehicle_id, driver_user_id, origin_location, destination_location,
         planned_departure_at, planned_arrival_at, offered_weight_kg, offered_volume_m3, status
       ) VALUES (
         $1, $2, NULL, 'Jakarta', 'Surabaya',
         '2028-07-10T09:00:00.000Z', '2028-07-11T09:00:00.000Z', 10000, 35, 'scheduled'
       ) RETURNING id`,
      [prov1CompanyId, vehNoDrvId]
    );
    const tripWithoutDriverId = noDriverInsertRes.rows[0].id;
    createdTripIds.push(tripWithoutDriverId);

    const shipTest = await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2028-07-10T06:00:00.000Z",
      delivery_deadline_at: "2028-07-11T18:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 3000,
      volume_m3: 10,
      required_vehicle_type: "Wingbox",
    });

    // 1. Trip tanpa driver tidak muncul di available-trips
    const availRes = await fetch(
      `${baseUrl}/api/bookings/available-trips?shipmentRequestId=${shipTest.id}`,
      { headers: { Cookie: reqCookie } }
    );
    const availBody = await availRes.json();
    assert.equal(availRes.status, 200);
    const availIds = availBody.data.available_trips.map((t) => t.id);
    assert.equal(availIds.includes(tripWithDriver.id), true);
    assert.equal(availIds.includes(tripWithoutDriverId), false);

    // 3. POST /api/bookings ke trip tanpa driver ditolak eksplisit
    const bookNoDrvRes = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: reqCookie },
      body: JSON.stringify({
        shipmentRequestId: shipTest.id,
        tripId: tripWithoutDriverId,
      }),
    });
    const bookNoDrvBody = await bookNoDrvRes.json();
    assert.equal(bookNoDrvRes.status, 409);
    assert.equal(bookNoDrvBody.error.code, "DRIVER_REQUIRED_FOR_BOOKING");

    // 8. Buat booking valid (pending) -> driver_contact null, driver_contact_status pending_approval
    const createValidRes = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: reqCookie },
      body: JSON.stringify({
        shipmentRequestId: shipTest.id,
        tripId: tripWithDriver.id,
      }),
    });
    const createValidBody = await createValidRes.json();
    assert.equal(createValidRes.status, 201);
    assert.equal(createValidBody.data.booking.status, "pending");
    assert.equal(createValidBody.data.booking.driver_contact, null);
    assert.equal(
      createValidBody.data.booking.driver_contact_status,
      "pending_approval"
    );
    const bookingId = createValidBody.data.booking.id;
    createdBookingIds.push(bookingId);

    // 4. Bila driver trip terhapus sebelum approval, accept ditolak dan transaksi rollback
    await pool.query(
      "UPDATE trips SET driver_user_id = NULL WHERE id = $1",
      [tripWithDriver.id]
    );
    const acceptNoDrvRes = await fetch(
      `${baseUrl}/api/bookings/${bookingId}/accept`,
      {
        method: "PATCH",
        headers: { Cookie: prov1Cookie },
      }
    );
    const acceptNoDrvBody = await acceptNoDrvRes.json();
    assert.equal(acceptNoDrvRes.status, 409);
    assert.equal(acceptNoDrvBody.error.code, "DRIVER_REQUIRED_FOR_BOOKING");

    const rollbackCheckRes = await pool.query(
      `SELECT b.status AS booking_status, sr.status AS shipment_status
       FROM bookings b
       INNER JOIN shipment_requests sr ON sr.id = b.shipment_request_id
       WHERE b.id = $1`,
      [bookingId]
    );
    assert.equal(rollbackCheckRes.rows[0].booking_status, "pending");
    assert.equal(rollbackCheckRes.rows[0].shipment_status, "open");

    // Kembalikan driver lalu approve booking -> confirmed + available driver_contact
    await pool.query("UPDATE trips SET driver_user_id = $1 WHERE id = $2", [
      drvValid.userId,
      tripWithDriver.id,
    ]);
    const acceptOkRes = await fetch(
      `${baseUrl}/api/bookings/${bookingId}/accept`,
      {
        method: "PATCH",
        headers: { Cookie: prov1Cookie },
      }
    );
    const acceptOkBody = await acceptOkRes.json();
    assert.equal(acceptOkRes.status, 200);
    assert.equal(acceptOkBody.data.booking.status, "confirmed");
    assert.equal(
      acceptOkBody.data.booking.driver_contact_status,
      "available"
    );
    assert.ok(acceptOkBody.data.booking.driver_contact.full_name);

    // 7. Simulasi booking confirmed historis tanpa driver_user_id -> tidak crash, status 'unassigned', contact null
    await pool.query(
      "UPDATE trips SET driver_user_id = NULL WHERE id = $1",
      [tripWithDriver.id]
    );
    const unassignedDetailRes = await fetch(
      `${baseUrl}/api/bookings/${bookingId}`,
      { headers: { Cookie: reqCookie } }
    );
    const unassignedDetailBody = await unassignedDetailRes.json();
    assert.equal(unassignedDetailRes.status, 200);
    assert.equal(unassignedDetailBody.data.booking.status, "confirmed");
    assert.equal(unassignedDetailBody.data.booking.driver_contact, null);
    assert.equal(
      unassignedDetailBody.data.booking.driver_contact_status,
      "unassigned"
    );
  });
});
