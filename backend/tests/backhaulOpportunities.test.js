import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import dotenv from "dotenv";
import { createApp } from "../src/app.js";
import { closeDatabasePool, getDatabasePool } from "../src/config/database.js";
import {
  AiEngineError,
  getAiEngineModelVersion,
  scoreBackhaulOpportunities,
} from "../src/services/aiEngineClient.js";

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
let mockAiServer;
let mockAiBaseUrl;
let originalAiEngineUrl;
let originalAiEngineModelVersion;

// Mock AI Engine behavior control
let mockAiMode = "ok"; // "ok" | "unavailable" | "error_503" | "v2_error_503"
const capturedAiRequests = [];
const capturedAiEndpoints = [];

const EXPECTED_8_FEATURES = [
  "weight_utilization_ratio",
  "volume_utilization_ratio",
  "turnaround_time_hours",
  "pickup_to_departure_buffer_hours",
  "estimated_return_duration_hours",
  "delivery_deadline_slack_hours",
  "has_vehicle_preference",
  "vehicle_inspection_status",
];

// Schedule constants (year 2029 so always future)
const T1_DEP = "2029-05-10T06:00:00.000Z";
const T1_ARR = "2029-05-10T16:00:00.000Z"; // 10h trip duration

function extractCookie(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  assert.ok(setCookies.length > 0, "Expected Set-Cookie header");
  return setCookies[0].split(";")[0];
}

async function setupCompany(suffix, companyName, verified = true) {
  const username = `ai_bh_${suffix}_${runId}`;
  const email = `ai_bh_${suffix}_${runId}@example.com`;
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
      industry_category: "Logistik & Distribusi",
      address: `Jl. Backhaul ${suffix} No. 1, Surabaya`,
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

  return { cookie, companyId, userId: regBody.data.user.id };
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
  createdVehicleIds.push(body.data.vehicle.id);
  return body.data.vehicle.id;
}

async function setupDriver(companyCookie, suffix) {
  const username = `ai_bh_drv_${suffix}_${runId}`;
  const email = `ai_bh_drv_${suffix}_${runId}@example.com`;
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
      full_name: `Driver ${suffix.toUpperCase()}`,
      phone_number: "+62 812 3333 4444",
      license_number: `SIM-BH-${suffix.toUpperCase()}-${runId}`,
      license_type: "B1_UMUM",
      license_expires_at: "2031-12-31",
    }),
  });
  const body = await res.json();
  assert.equal(res.status, 201);
  createdDriverProfileIds.push(body.data.driver.id);
  createdUserIds.push(body.data.driver.user_id);
  return body.data.driver.user_id;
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
  assert.equal(pubRes.status, 200);
  return tripId;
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

describe("Nexus Opportunity Engine — Backhaul Express Integration", () => {
  let provACookie = "";
  let provACompanyId = "";
  let provBCookie = "";
  let reqCookie = "";

  let provATrip1Id = "";
  let provBTripId = "";
  let notRoadworthyTripId = "";

  let eligibleStrongShipmentId = "";
  let eligibleWeakerShipmentId = "";

  before(async () => {
    originalAiEngineUrl = process.env.AI_ENGINE_URL;
    originalAiEngineModelVersion = process.env.AI_ENGINE_MODEL_VERSION;
    delete process.env.AI_ENGINE_MODEL_VERSION;

    // Start lightweight mock FastAPI server on local random port
    mockAiServer = http.createServer((req, res) => {
      if (req.method === "GET" && req.url === "/api/health") {
        if (mockAiMode === "error_503") {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ detail: "unhealthy" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: "healthy",
            service: "Nexus Load AI Engine",
            version: "0.1.0",
            timestamp: new Date().toISOString(),
            model_loaded: true,
            model_status: "loaded",
          })
        );
        return;
      }

      if (
        req.method === "POST" &&
        (req.url === "/api/opportunities/score" ||
          req.url === "/api/opportunities/score?version=v2" ||
          req.url === "/api/opportunities/score?version=v3")
      ) {
        const isV2 = req.url === "/api/opportunities/score?version=v2";
        const isV3 = req.url === "/api/opportunities/score?version=v3";
        capturedAiEndpoints.push(req.url);

        let rawBody = "";
        req.on("data", (chunk) => {
          rawBody += chunk;
        });
        req.on("end", () => {
          if (
            mockAiMode === "error_503" ||
            (isV2 && mockAiMode === "v2_error_503") ||
            (isV3 && mockAiMode === "v3_error_503")
          ) {
            res.writeHead(503, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                detail: {
                  code: "MODEL_UNAVAILABLE",
                  message: isV3
                    ? "V3 model not loaded"
                    : isV2
                      ? "V2 model not loaded"
                      : "Model not loaded",
                },
              })
            );
            return;
          }

          const parsed = JSON.parse(rawBody);
          capturedAiRequests.push(parsed);

          // Score deterministically using candidate features so tests verify exact ranking & mapping
          const scored = parsed.candidates.map((cand) => {
            const rawScore = isV3
              ? Math.min(
                  0.99,
                  Math.max(
                    0.05,
                    0.32 * cand.weight_utilization_ratio +
                      0.02 * Math.min(cand.delivery_deadline_slack_hours, 12) +
                      0.1
                  )
                )
              : isV2
                ? Math.min(
                    0.99,
                    Math.max(
                      0.05,
                      0.22 * cand.weight_utilization_ratio +
                        0.015 * Math.min(cand.delivery_deadline_slack_hours, 12) +
                        0.06
                    )
                  )
                : Math.min(
                    0.99,
                    Math.max(
                      0.05,
                      0.45 * cand.weight_utilization_ratio +
                        0.03 * Math.min(cand.delivery_deadline_slack_hours, 12) +
                        0.15
                    )
                  );
            return {
              candidate_id: cand.candidate_id,
              opportunity_suitability_score: Number(rawScore.toFixed(6)),
              rank: 1,
              warnings: [],
            };
          });

          scored.sort((a, b) => {
            if (b.opportunity_suitability_score !== a.opportunity_suitability_score) {
              return b.opportunity_suitability_score - a.opportunity_suitability_score;
            }
            return a.candidate_id.localeCompare(b.candidate_id);
          });
          scored.forEach((item, idx) => {
            item.rank = idx + 1;
          });

          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              success: true,
              model_version: isV3 ? "3.0.0" : isV2 ? "2.0.0" : "1.0.0",
              model_type: isV3
                ? "LogisticRegression (sigmoid_calibrated)"
                : isV2
                  ? "HistGradientBoostingClassifier"
                  : "RandomForestClassifier",
              dataset_type: "synthetic",
              scoring_semantics: "opportunity_suitability_score",
              warnings: [],
              candidates: scored,
            })
          );
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise((resolve) => {
      mockAiServer.listen(0, "127.0.0.1", () => {
        mockAiBaseUrl = `http://127.0.0.1:${mockAiServer.address().port}`;
        process.env.AI_ENGINE_URL = mockAiBaseUrl;
        resolve();
      });
    });

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const pA = await setupCompany("pa", `PT Provider A ${runId}`, true);
    provACookie = pA.cookie;
    provACompanyId = pA.companyId;

    const pB = await setupCompany("pb", `PT Provider B ${runId}`, true);
    provBCookie = pB.cookie;

    const rC = await setupCompany("rc", `PT Requester C ${runId}`, true);
    reqCookie = rC.cookie;

    // Provider A Vehicle 1 (Wingbox fit, max 10000kg / 35m3, Electronics & General Cargo)
    const vehA1Id = await setupVehicle(provACookie, {
      plate_number: `L 1101 B${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 10000,
      max_volume_m3: 35,
      allowed_cargo_types: ["Electronics", "General Cargo"],
    });
    const pool = getDatabasePool();
    await pool.query(
      "UPDATE vehicles SET inspection_status = 'fit' WHERE id = $1",
      [vehA1Id]
    );
    const drvA1 = await setupDriver(provACookie, "a1");

    // Provider A Trip 1: Surabaya -> Jakarta
    provATrip1Id = await createAndPublishTrip(provACookie, {
      vehicle_id: vehA1Id,
      driver_user_id: drvA1,
      origin_location: "Surabaya",
      destination_location: "Jakarta",
      planned_departure_at: T1_DEP,
      planned_arrival_at: T1_ARR,
      offered_weight_kg: 8000,
      offered_volume_m3: 30,
    });

    // Provider A Vehicle 2 (not_roadworthy) -> Trip inserted in DB as scheduled to test hard rejection
    const vehABadId = await setupVehicle(provACookie, {
      plate_number: `L 1102 B${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 10000,
      max_volume_m3: 35,
      allowed_cargo_types: ["General Cargo"],
    });
    const drvA2 = await setupDriver(provACookie, "a2");
    const badDraftRes = await fetch(`${baseUrl}/api/trips`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: provACookie,
      },
      body: JSON.stringify({
        vehicle_id: vehABadId,
        driver_user_id: drvA2,
        origin_location: "Surabaya",
        destination_location: "Jakarta",
        planned_departure_at: T1_DEP,
        planned_arrival_at: T1_ARR,
        offered_weight_kg: 9000,
        offered_volume_m3: 30,
      }),
    });
    const badDraftBody = await badDraftRes.json();
    notRoadworthyTripId = badDraftBody.data.trip.id;
    createdTripIds.push(notRoadworthyTripId);
    await pool.query("UPDATE trips SET status = 'scheduled' WHERE id = $1", [
      notRoadworthyTripId,
    ]);
    await pool.query(
      "UPDATE vehicles SET inspection_status = 'not_roadworthy' WHERE id = $1",
      [vehABadId]
    );

    // Provider B Trip 1: Surabaya -> Jakarta (tidak boleh muncul saat A melakukan scan)
    const vehBId = await setupVehicle(provBCookie, {
      plate_number: `B 2201 B${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 12000,
      max_volume_m3: 40,
      allowed_cargo_types: ["General Cargo"],
    });
    const drvB = await setupDriver(provBCookie, "b1");
    provBTripId = await createAndPublishTrip(provBCookie, {
      vehicle_id: vehBId,
      driver_user_id: drvB,
      origin_location: "Surabaya",
      destination_location: "Jakarta",
      planned_departure_at: T1_DEP,
      planned_arrival_at: T1_ARR,
      offered_weight_kg: 10000,
      offered_volume_m3: 35,
    });

    // Shipment 3 (own company shipment -> tidak boleh jadi kandidat sendiri!)
    await createShipment(provACookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2029-05-10T18:00:00.000Z",
      delivery_deadline_at: "2029-05-11T16:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 5000,
      volume_m3: 20,
    });

    // Shipment 4a (ELIGIBLE STRONG: Jakarta -> Surabaya, 7500kg/24m3, pickup 18:00, +2h buffer -> dep 20:00, arr 06:00, deadline 18:00 -> slack 12h)
    const sStrong = await createShipment(reqCookie, {
      origin_location: "  jakarta ",
      destination_location: "SURABAYA",
      pickup_scheduled_at: "2029-05-10T18:00:00.000Z",
      delivery_deadline_at: "2029-05-11T18:00:00.000Z",
      cargo_type: "Electronics",
      weight_kg: 7500,
      volume_m3: 24,
      required_vehicle_type: "Wingbox",
    });
    eligibleStrongShipmentId = sStrong.id;

    // Shipment 4b (ELIGIBLE WEAKER: 2500kg/10m3, slack 1h)
    const sWeaker = await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2029-05-10T17:00:00.000Z",
      delivery_deadline_at: "2029-05-11T06:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 2500,
      volume_m3: 10,
    });
    eligibleWeakerShipmentId = sWeaker.id;

    // Shipment 5 (WRONG DIRECTION: Surabaya -> Jakarta, searah bukan balik)
    await createShipment(reqCookie, {
      origin_location: "Surabaya",
      destination_location: "Jakarta",
      pickup_scheduled_at: "2029-05-10T18:00:00.000Z",
      delivery_deadline_at: "2029-05-11T18:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 5000,
      volume_m3: 20,
    });

    // Shipment 6 (WEIGHT OVERLOAD: 15000 > 10000)
    await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2029-05-10T18:00:00.000Z",
      delivery_deadline_at: "2029-05-11T18:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 15000,
      volume_m3: 20,
    });

    // Shipment 7 (VOLUME OVERLOAD: 48 > 35)
    await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2029-05-10T18:00:00.000Z",
      delivery_deadline_at: "2029-05-11T18:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 5000,
      volume_m3: 48,
    });

    // Shipment 8 (PICKUP BEFORE PLANNED ARRIVAL: 14:00 < 16:00)
    await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2029-05-10T14:00:00.000Z",
      delivery_deadline_at: "2029-05-11T18:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 5000,
      volume_m3: 20,
    });

    // Shipment 9 (INSUFFICIENT DEADLINE: pickup 18:00 +2h = 20:00 +10h = May 11 06:00, deadline May 11 04:00 -> slack -2h)
    await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2029-05-10T18:00:00.000Z",
      delivery_deadline_at: "2029-05-11T04:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 5000,
      volume_m3: 20,
    });

    // Shipment 11 (CARGO MISMATCH: Frozen Goods not in Electronics/General Cargo)
    await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2029-05-10T18:00:00.000Z",
      delivery_deadline_at: "2029-05-11T18:00:00.000Z",
      cargo_type: "Frozen Goods",
      weight_kg: 5000,
      volume_m3: 20,
    });

    // Shipment 12 (REQUIRED VEHICLE TYPE MISMATCH: Fuso vs Wingbox)
    await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2029-05-10T18:00:00.000Z",
      delivery_deadline_at: "2029-05-11T18:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 5000,
      volume_m3: 20,
      required_vehicle_type: "Fuso",
    });
  });

  after(async () => {
    if (originalAiEngineUrl === undefined) {
      delete process.env.AI_ENGINE_URL;
    } else {
      process.env.AI_ENGINE_URL = originalAiEngineUrl;
    }
    if (originalAiEngineModelVersion === undefined) {
      delete process.env.AI_ENGINE_MODEL_VERSION;
    } else {
      process.env.AI_ENGINE_MODEL_VERSION = originalAiEngineModelVersion;
    }

    const pool = getDatabasePool();

    if (createdTripIds.length > 0) {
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

    if (mockAiServer) {
      await new Promise((resolve) => mockAiServer.close(resolve));
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await closeDatabasePool();
  });

  it("1-16. Scan backhaul memfilter ketat, mengirim tepat 8 fitur ke FastAPI, mengurutkan rank descending, dan menyimpan ke ai_recommendations", async () => {
    capturedAiRequests.length = 0;
    mockAiMode = "ok";

    const scanRes = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/scan`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: provACookie,
        },
        body: JSON.stringify({}),
      }
    );

    const scanBody = await scanRes.json();
    assert.equal(scanRes.status, 200);
    assert.equal(scanBody.success, true);
    assert.equal(scanBody.data.ai_available, true);
    assert.equal(scanBody.data.model_version, "1.0.0");
    assert.equal(scanBody.data.eligible_candidates_count, 2);

    const recs = scanBody.data.recommendations;
    assert.equal(recs.length, 2);

    // Pastikan hanya trip milik Provider A (bukan not_roadworthy & bukan trip Provider B)
    assert.ok(recs.every((r) => r.first_trip_id === provATrip1Id));
    assert.ok(!recs.some((r) => r.first_trip_id === provBTripId));
    assert.ok(!recs.some((r) => r.first_trip_id === notRoadworthyTripId));

    // Pastikan hanya 2 shipment eligible yang ditemukan & terurut ranking descending
    assert.deepEqual(
      recs.map((r) => r.shipment_id),
      [eligibleStrongShipmentId, eligibleWeakerShipmentId]
    );
    assert.deepEqual(
      recs.map((r) => r.rank),
      [1, 2]
    );
    assert.ok(
      recs[0].opportunity_suitability_score >
        recs[1].opportunity_suitability_score
    );

    // 13. Verifikasi payload tepat 8 fitur + candidate_id yang dikirim ke FastAPI
    assert.equal(capturedAiRequests.length, 1);
    const sentCandidates = capturedAiRequests[0].candidates;
    assert.equal(sentCandidates.length, 2);
    for (const c of sentCandidates) {
      assert.deepEqual(Object.keys(c).sort(), [
        "candidate_id",
        ...EXPECTED_8_FEATURES,
      ].sort());
      assert.equal(c.pickup_to_departure_buffer_hours, 2);
      assert.equal(c.estimated_return_duration_hours, 10);
      assert.equal(c.vehicle_inspection_status, "fit");
    }

    // 16. Verifikasi tersimpan di ai_recommendations tanpa PII
    const pool = getDatabasePool();
    const dbRes = await pool.query(
      "SELECT * FROM ai_recommendations WHERE trip_id = $1 ORDER BY recommendation_score DESC",
      [provATrip1Id]
    );
    assert.equal(dbRes.rowCount, 2);
    assert.equal(dbRes.rows[0].status, "suggested");
    assert.equal(Number(dbRes.rows[0].predicted_available_weight_kg), 10000);
    assert.equal(dbRes.rows[0].explanation.recommendation_type, "backhaul");
    assert.equal(dbRes.rows[0].explanation.estimated_return_origin, "Jakarta");
    assert.equal(
      dbRes.rows[0].explanation.estimated_return_destination,
      "Surabaya"
    );
  });

  it("17 & 18. Scan berulang tidak menduplikasi baris, tidak menghidupkan dismissed, dan isolasi antar-perusahaan terjaga", async () => {
    // Tandai rank 2 sebagai dismissed oleh Provider A
    const listBefore = await (
      await fetch(`${baseUrl}/api/ai/opportunities/backhaul`, {
        headers: { Cookie: provACookie },
      })
    ).json();
    const weakerRec = listBefore.data.recommendations.find(
      (r) => r.shipment_id === eligibleWeakerShipmentId
    );
    assert.ok(weakerRec);

    const dismissRes = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/${weakerRec.recommendation_id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: provACookie,
        },
        body: JSON.stringify({ status: "dismissed" }),
      }
    );
    assert.equal(dismissRes.status, 200);

    // Provider B mencoba melihat/mengubah milik Provider A -> kosong / 404
    const provBList = await (
      await fetch(`${baseUrl}/api/ai/opportunities/backhaul`, {
        headers: { Cookie: provBCookie },
      })
    ).json();
    assert.equal(provBList.data.recommendations.length, 0);

    const provBPatch = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/${weakerRec.recommendation_id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: provBCookie,
        },
        body: JSON.stringify({ status: "accepted" }),
      }
    );
    assert.equal(provBPatch.status, 404);

    // Scan ulang oleh Provider A: tidak membuat baris baru dan tidak menghidupkan dismissed
    const rescanRes = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/scan`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: provACookie,
        },
        body: JSON.stringify({}),
      }
    );
    const rescanBody = await rescanRes.json();
    assert.equal(rescanRes.status, 200);
    // Hanya kandidat yang tidak dismissed yang dikembalikan sebagai aktif
    assert.equal(rescanBody.data.recommendations.length, 1);
    assert.equal(
      rescanBody.data.recommendations[0].shipment_id,
      eligibleStrongShipmentId
    );

    const pool = getDatabasePool();
    const countRes = await pool.query(
      "SELECT COUNT(*)::int AS total FROM ai_recommendations WHERE trip_id = $1",
      [provATrip1Id]
    );
    assert.equal(countRes.rows[0].total, 2);

    const dismissedRowRes = await pool.query(
      "SELECT status FROM ai_recommendations WHERE id = $1",
      [weakerRec.recommendation_id]
    );
    assert.equal(dismissedRowRes.rows[0].status, "dismissed");
  });

  it("19 & 20. AI Engine unavailable ditangani eksplisit tanpa skor palsu, dan /api/ai/health tetap kompatibel", async () => {
    // 20a. Existing health endpoint saat AI Engine sehat
    mockAiMode = "ok";
    const healthOkRes = await fetch(`${baseUrl}/api/ai/health`);
    const healthOkBody = await healthOkRes.json();
    assert.equal(healthOkRes.status, 200);
    assert.equal(healthOkBody.success, true);
    assert.equal(healthOkBody.aiEngine.status, "healthy");

    // 19 & 20b. Saat AI Engine mengembalikan 503
    mockAiMode = "error_503";
    const healthDownRes = await fetch(`${baseUrl}/api/ai/health`);
    assert.equal(healthDownRes.status, 503);

    const scanDownRes = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/scan`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: provACookie,
        },
        body: JSON.stringify({}),
      }
    );
    const scanDownBody = await scanDownRes.json();
    assert.equal(scanDownRes.status, 200);
    assert.equal(scanDownBody.data.ai_available, false);
    assert.equal(scanDownBody.data.ai_status, "unavailable");
    assert.deepEqual(scanDownBody.data.recommendations, []);
    assert.equal(scanDownBody.data.eligible_candidates_count, 2);
  });

  it("Kontrak Client: scoreBackhaulOpportunities melakukan chunking >100 kandidat dan re-ranking global", async () => {
    mockAiMode = "ok";
    capturedAiRequests.length = 0;

    const batch105 = Array.from({ length: 105 }, (_, i) => ({
      candidate_id: `cand-${String(i).padStart(3, "0")}`,
      weight_utilization_ratio: Number((0.15 + (i % 70) * 0.01).toFixed(4)),
      volume_utilization_ratio: 0.5,
      turnaround_time_hours: 4.0,
      pickup_to_departure_buffer_hours: 2.0,
      estimated_return_duration_hours: 8.0,
      delivery_deadline_slack_hours: Number(((i % 12) + 1).toFixed(2)),
      has_vehicle_preference: 1,
      vehicle_inspection_status: "fit",
    }));

    const result = await scoreBackhaulOpportunities(batch105, {
      baseUrl: mockAiBaseUrl,
    });
    assert.equal(capturedAiRequests.length, 2);
    assert.equal(capturedAiRequests[0].candidates.length, 100);
    assert.equal(capturedAiRequests[1].candidates.length, 5);
    assert.equal(result.candidates.length, 105);
    assert.equal(result.candidates[0].rank, 1);
    assert.equal(result.candidates[104].rank, 105);

    // Pastikan skor terurut descending global lintas batch
    for (let i = 1; i < result.candidates.length; i += 1) {
      assert.ok(
        result.candidates[i - 1].opportunity_suitability_score >=
          result.candidates[i].opportunity_suitability_score
      );
    }
  });

  it("V2 Integrasi (1-4): Default v1, v2 memanggil ?version=v2, invalid config ditolak, dan gagal v2 tidak fallback ke v1", async () => {
    const sampleCandidate = [
      {
        candidate_id: "cfg-test-001",
        weight_utilization_ratio: 0.45,
        volume_utilization_ratio: 0.5,
        turnaround_time_hours: 4.0,
        pickup_to_departure_buffer_hours: 2.0,
        estimated_return_duration_hours: 10.0,
        delivery_deadline_slack_hours: 12.0,
        has_vehicle_preference: 1,
        vehicle_inspection_status: "fit",
      },
    ];

    try {
      // 1. Default saat AI_ENGINE_MODEL_VERSION unset -> V1
      delete process.env.AI_ENGINE_MODEL_VERSION;
      assert.equal(getAiEngineModelVersion(), "v1");
      mockAiMode = "ok";
      capturedAiEndpoints.length = 0;

      const resDefault = await scoreBackhaulOpportunities(sampleCandidate, {
        baseUrl: mockAiBaseUrl,
      });
      assert.deepEqual(capturedAiEndpoints, ["/api/opportunities/score"]);
      assert.equal(resDefault.model_version, "1.0.0");
      assert.equal(resDefault.model_type, "RandomForestClassifier");

      // 2. AI_ENGINE_MODEL_VERSION=v2 -> memanggil /api/opportunities/score?version=v2 & baca model_type aktual
      process.env.AI_ENGINE_MODEL_VERSION = "v2";
      assert.equal(getAiEngineModelVersion(), "v2");
      capturedAiEndpoints.length = 0;

      const resV2 = await scoreBackhaulOpportunities(sampleCandidate, {
        baseUrl: mockAiBaseUrl,
      });
      assert.deepEqual(capturedAiEndpoints, [
        "/api/opportunities/score?version=v2",
      ]);
      assert.equal(resV2.model_version, "2.0.0");
      assert.equal(resV2.model_type, "HistGradientBoostingClassifier");

      // 3. Konfigurasi invalid -> ditolak eksplisit tanpa memanggil endpoint apa pun
      process.env.AI_ENGINE_MODEL_VERSION = "v4";
      capturedAiEndpoints.length = 0;
      await assert.rejects(
        () => scoreBackhaulOpportunities(sampleCandidate, { baseUrl: mockAiBaseUrl }),
        (err) =>
          err instanceof AiEngineError &&
          err.code === "AI_ENGINE_INVALID_MODEL_VERSION"
      );
      assert.equal(capturedAiEndpoints.length, 0);

      const badScanRes = await fetch(
        `${baseUrl}/api/ai/opportunities/backhaul/scan`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: provACookie,
          },
          body: JSON.stringify({}),
        }
      );
      const badScanBody = await badScanRes.json();
      assert.equal(badScanRes.status, 500);
      assert.equal(badScanBody.success, false);
      assert.equal(badScanBody.error.code, "AI_ENGINE_INVALID_MODEL_VERSION");
      assert.equal(capturedAiEndpoints.length, 0);

      // 4. Kegagalan V2 tidak diam-diam fallback ke V1
      process.env.AI_ENGINE_MODEL_VERSION = "v2";
      mockAiMode = "v2_error_503";
      capturedAiEndpoints.length = 0;

      await assert.rejects(
        () => scoreBackhaulOpportunities(sampleCandidate, { baseUrl: mockAiBaseUrl }),
        (err) =>
          err instanceof AiEngineError &&
          err.code === "AI_ENGINE_BAD_RESPONSE" &&
          err.statusCode === 503
      );
      assert.deepEqual(capturedAiEndpoints, [
        "/api/opportunities/score?version=v2",
      ]);

      capturedAiEndpoints.length = 0;
      const v2DownScanRes = await fetch(
        `${baseUrl}/api/ai/opportunities/backhaul/scan`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: provACookie,
          },
          body: JSON.stringify({}),
        }
      );
      const v2DownScanBody = await v2DownScanRes.json();
      assert.equal(v2DownScanRes.status, 200);
      assert.equal(v2DownScanBody.data.ai_available, false);
      assert.equal(v2DownScanBody.data.ai_status, "unavailable");
      assert.equal(v2DownScanBody.data.requested_model_selector, "v2");
      assert.deepEqual(capturedAiEndpoints, [
        "/api/opportunities/score?version=v2",
      ]);
    } finally {
      mockAiMode = "ok";
      delete process.env.AI_ENGINE_MODEL_VERSION;
    }
  });

  it("V2 Integrasi (5-9): Rescan V2 update viewed/suggested, lindungi accepted/dismissed/expired, dan list tidak campur ranking V1 vs V2", async () => {
    const pool = getDatabasePool();

    // Buat 2 shipment tambahan agar kita punya keempat status: suggested, viewed, accepted/expired, dismissed
    const sAccepted = await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      cargo_type: "General Cargo",
      weight_kg: 3000,
      volume_m3: 15,
      required_vehicle_type: "Wingbox",
      pickup_scheduled_at: "2029-05-10T18:00:00.000Z",
      delivery_deadline_at: "2029-05-11T18:00:00.000Z",
    });
    const sExpired = await createShipment(reqCookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      cargo_type: "General Cargo",
      weight_kg: 2500,
      volume_m3: 14,
      required_vehicle_type: "Wingbox",
      pickup_scheduled_at: "2029-05-10T18:00:00.000Z",
      delivery_deadline_at: "2029-05-11T17:00:00.000Z",
    });

    try {
      // Scan dengan V1 dahulu (AI_ENGINE_MODEL_VERSION=v1)
      process.env.AI_ENGINE_MODEL_VERSION = "v1";
      mockAiMode = "ok";
      capturedAiEndpoints.length = 0;

      const v1Scan = await fetch(`${baseUrl}/api/ai/opportunities/backhaul/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: provACookie },
        body: JSON.stringify({}),
      });
      assert.equal(v1Scan.status, 200);
      assert.deepEqual(capturedAiEndpoints, ["/api/opportunities/score"]);

      // Ambil semua rekomendasi untuk mengatur status:
      // - eligibleStrongShipmentId -> viewed (harus ikut update ke V2, tetap viewed)
      // - eligibleWeakerShipmentId -> sudah dismissed dari test sebelumnya (harus tetap V1)
      // - sAccepted.id -> accepted via PATCH (harus tetap V1)
      // - sExpired.id -> expired via SQL setup test (harus tetap V1)
      const listV1 = await (
        await fetch(`${baseUrl}/api/ai/opportunities/backhaul`, {
          headers: { Cookie: provACookie },
        })
      ).json();
      const recStrong = listV1.data.recommendations.find(
        (r) => r.shipment_id === eligibleStrongShipmentId
      );
      const recAcc = listV1.data.recommendations.find(
        (r) => r.shipment_id === sAccepted.id
      );
      const recExp = listV1.data.recommendations.find(
        (r) => r.shipment_id === sExpired.id
      );
      assert.ok(recStrong && recAcc && recExp);

      await fetch(
        `${baseUrl}/api/ai/opportunities/backhaul/${recStrong.recommendation_id}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Cookie: provACookie },
          body: JSON.stringify({ status: "viewed" }),
        }
      );
      await fetch(
        `${baseUrl}/api/ai/opportunities/backhaul/${recAcc.recommendation_id}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Cookie: provACookie },
          body: JSON.stringify({ status: "accepted" }),
        }
      );
      await pool.query(
        "UPDATE ai_recommendations SET status = 'expired' WHERE id = $1",
        [recExp.recommendation_id]
      );

      // Tambah satu shipment open baru yang akan masuk sebagai 'suggested' baru saat scan V2
      const sSuggestedNew = await createShipment(reqCookie, {
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        cargo_type: "General Cargo",
        weight_kg: 1800,
        volume_m3: 10,
        required_vehicle_type: "Wingbox",
        pickup_scheduled_at: "2029-05-10T18:00:00.000Z",
        delivery_deadline_at: "2029-05-11T16:00:00.000Z",
      });

      // Rescan menggunakan V2!
      process.env.AI_ENGINE_MODEL_VERSION = "v2";
      capturedAiEndpoints.length = 0;

      const v2ScanRes = await fetch(
        `${baseUrl}/api/ai/opportunities/backhaul/scan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: provACookie },
          body: JSON.stringify({}),
        }
      );
      const v2ScanBody = await v2ScanRes.json();
      assert.equal(v2ScanRes.status, 200);
      assert.deepEqual(capturedAiEndpoints, [
        "/api/opportunities/score?version=v2",
      ]);
      assert.equal(v2ScanBody.data.model_version, "2.0.0");
      assert.equal(v2ScanBody.data.model_type, "HistGradientBoostingClassifier");

      // Hanya viewed (eligibleStrongShipmentId) + suggested baru (sSuggestedNew.id) yang diproses V2
      assert.equal(v2ScanBody.data.recommendations.length, 2);
      const updatedViewed = v2ScanBody.data.recommendations.find(
        (r) => r.shipment_id === eligibleStrongShipmentId
      );
      const insertedSuggested = v2ScanBody.data.recommendations.find(
        (r) => r.shipment_id === sSuggestedNew.id
      );
      assert.ok(updatedViewed && insertedSuggested);
      assert.equal(updatedViewed.status, "viewed");
      assert.equal(updatedViewed.model_version, "2.0.0");
      assert.equal(updatedViewed.model_type, "HistGradientBoostingClassifier");
      assert.equal(insertedSuggested.status, "suggested");
      assert.equal(insertedSuggested.model_version, "2.0.0");
      assert.equal(
        insertedSuggested.model_type,
        "HistGradientBoostingClassifier"
      );

      // Verifikasi baris DB untuk metadata netral versi & proteksi accepted/dismissed/expired
      const dbAllRes = await pool.query(
        "SELECT id, shipment_request_id, status, model_version, recommendation_score, explanation FROM ai_recommendations WHERE trip_id = $1",
        [provATrip1Id]
      );
      const byShip = new Map(
        dbAllRes.rows.map((r) => [r.shipment_request_id, r])
      );

      assert.equal(byShip.get(eligibleStrongShipmentId).status, "viewed");
      assert.equal(byShip.get(eligibleStrongShipmentId).model_version, "2.0.0");
      assert.equal(
        byShip.get(eligibleStrongShipmentId).explanation.model_type,
        "HistGradientBoostingClassifier"
      );
      assert.ok(
        !String(
          byShip.get(eligibleStrongShipmentId).explanation
            .return_duration_proxy_note
        ).includes("V1")
      );

      assert.equal(byShip.get(sSuggestedNew.id).status, "suggested");
      assert.equal(byShip.get(sSuggestedNew.id).model_version, "2.0.0");

      // Status historis accepted, dismissed, expired tetap mempertahankan model_version '1.0.0' & skor V1 lama
      assert.equal(byShip.get(sAccepted.id).status, "accepted");
      assert.equal(byShip.get(sAccepted.id).model_version, "1.0.0");
      assert.equal(
        Number(byShip.get(sAccepted.id).recommendation_score),
        recAcc.opportunity_suitability_score
      );
      assert.equal(byShip.get(eligibleWeakerShipmentId).status, "dismissed");
      assert.equal(byShip.get(eligibleWeakerShipmentId).model_version, "1.0.0");
      assert.equal(byShip.get(sExpired.id).status, "expired");
      assert.equal(byShip.get(sExpired.id).model_version, "1.0.0");

      // 9. Pembacaan GET /api/ai/opportunities/backhaul tidak mencampur ranking skor V1 dan V2
      const mixedListRes = await fetch(
        `${baseUrl}/api/ai/opportunities/backhaul`,
        { headers: { Cookie: provACookie } }
      );
      const mixedListBody = await mixedListRes.json();
      assert.equal(mixedListRes.status, 200);
      assert.equal(
        mixedListBody.data.ranking_mode,
        "separated_by_model_version"
      );
      assert.equal(
        mixedListBody.data.cross_version_score_comparison_blocked,
        true
      );
      assert.deepEqual(mixedListBody.data.model_versions_present, [
        "2.0.0",
        "1.0.0",
      ]);
      assert.equal(
        mixedListBody.data.recommendations_by_model_version.length,
        2
      );

      const v2Group = mixedListBody.data.recommendations_by_model_version[0];
      const v1Group = mixedListBody.data.recommendations_by_model_version[1];
      assert.equal(v2Group.model_version, "2.0.0");
      assert.equal(v2Group.count, 2);
      assert.deepEqual(
        v2Group.recommendations.map((r) => r.rank),
        [1, 2]
      );
      assert.equal(v1Group.model_version, "1.0.0");
      assert.equal(v1Group.count, 3);
      assert.deepEqual(
        v1Group.recommendations.map((r) => r.rank),
        [1, 2, 3]
      );

      // Pastikan skor V1 yang lebih tinggi secara angka mentah tidak menyalip V2 dalam daftar utama
      assert.deepEqual(
        mixedListBody.data.recommendations.map((r) => r.model_version),
        ["2.0.0", "2.0.0", "1.0.0", "1.0.0", "1.0.0"]
      );
      assert.ok(
        v1Group.recommendations[0].opportunity_suitability_score >
          v2Group.recommendations[0].opportunity_suitability_score
      );

      // Filter eksplisit ?modelVersion=1.0.0 dan ?modelVersion=2.0.0
      const onlyV1 = await (
        await fetch(
          `${baseUrl}/api/ai/opportunities/backhaul?modelVersion=1.0.0`,
          { headers: { Cookie: provACookie } }
        )
      ).json();
      assert.equal(onlyV1.data.ranking_mode, "single_model_version");
      assert.equal(onlyV1.data.cross_version_score_comparison_blocked, false);
      assert.equal(onlyV1.data.recommendations.length, 3);
      assert.ok(
        onlyV1.data.recommendations.every((r) => r.model_version === "1.0.0")
      );

      const onlyV2 = await (
        await fetch(
          `${baseUrl}/api/ai/opportunities/backhaul?modelVersion=2.0.0`,
          { headers: { Cookie: provACookie } }
        )
      ).json();
      assert.equal(onlyV2.data.ranking_mode, "single_model_version");
      assert.equal(onlyV2.data.recommendations.length, 2);
      assert.ok(
        onlyV2.data.recommendations.every((r) => r.model_version === "2.0.0")
      );
    } finally {
      mockAiMode = "ok";
      delete process.env.AI_ENGINE_MODEL_VERSION;
    }
  });

  it("V3A Opt-in Integrasi: v1/v2/v3 routing, error v3 tanpa fallback, simpan 3.0.0, dan pisah ranking antarversi", async () => {
    const sampleCandidate = [
      {
        candidate_id: "v3-optin-001",
        weight_utilization_ratio: 0.666667,
        volume_utilization_ratio: 0.666667,
        turnaround_time_hours: 4.0,
        pickup_to_departure_buffer_hours: 2.0,
        estimated_return_duration_hours: 4.0,
        delivery_deadline_slack_hours: 16.0,
        has_vehicle_preference: 1,
        vehicle_inspection_status: "unknown",
      },
    ];

    try {
      // 1. Environment kosong / whitespace -> default v1
      process.env.AI_ENGINE_MODEL_VERSION = "   ";
      assert.equal(getAiEngineModelVersion(), "v1");
      mockAiMode = "ok";
      capturedAiEndpoints.length = 0;

      const resEmptyEnv = await scoreBackhaulOpportunities(sampleCandidate, {
        baseUrl: mockAiBaseUrl,
      });
      assert.deepEqual(capturedAiEndpoints, ["/api/opportunities/score"]);
      assert.equal(resEmptyEnv.model_version, "1.0.0");
      assert.equal(resEmptyEnv.model_type, "RandomForestClassifier");

      // 2. Explicit v1 -> V1
      process.env.AI_ENGINE_MODEL_VERSION = "v1";
      capturedAiEndpoints.length = 0;
      const resV1 = await scoreBackhaulOpportunities(sampleCandidate, {
        baseUrl: mockAiBaseUrl,
      });
      assert.deepEqual(capturedAiEndpoints, ["/api/opportunities/score"]);
      assert.equal(resV1.model_version, "1.0.0");

      // 3. Explicit v2 -> V2
      process.env.AI_ENGINE_MODEL_VERSION = "v2";
      capturedAiEndpoints.length = 0;
      const resV2 = await scoreBackhaulOpportunities(sampleCandidate, {
        baseUrl: mockAiBaseUrl,
      });
      assert.deepEqual(capturedAiEndpoints, [
        "/api/opportunities/score?version=v2",
      ]);
      assert.equal(resV2.model_version, "2.0.0");

      // 4. Explicit v3 -> V3A (?version=v3)
      process.env.AI_ENGINE_MODEL_VERSION = "v3";
      assert.equal(getAiEngineModelVersion(), "v3");
      capturedAiEndpoints.length = 0;
      const resV3 = await scoreBackhaulOpportunities(sampleCandidate, {
        baseUrl: mockAiBaseUrl,
      });
      assert.deepEqual(capturedAiEndpoints, [
        "/api/opportunities/score?version=v3",
      ]);
      assert.equal(resV3.model_version, "3.0.0");
      assert.equal(
        resV3.model_type,
        "LogisticRegression (sigmoid_calibrated)"
      );

      // 5. Error V3 -> gagal eksplisit tanpa fallback ke V1/V2
      mockAiMode = "v3_error_503";
      capturedAiEndpoints.length = 0;
      await assert.rejects(
        () =>
          scoreBackhaulOpportunities(sampleCandidate, {
            baseUrl: mockAiBaseUrl,
          }),
        (err) =>
          err instanceof AiEngineError &&
          err.code === "AI_ENGINE_BAD_RESPONSE" &&
          err.statusCode === 503
      );
      assert.deepEqual(capturedAiEndpoints, [
        "/api/opportunities/score?version=v3",
      ]);

      capturedAiEndpoints.length = 0;
      const v3DownScanRes = await fetch(
        `${baseUrl}/api/ai/opportunities/backhaul/scan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: provACookie },
          body: JSON.stringify({}),
        }
      );
      const v3DownScanBody = await v3DownScanRes.json();
      assert.equal(v3DownScanRes.status, 200);
      assert.equal(v3DownScanBody.data.ai_available, false);
      assert.equal(v3DownScanBody.data.ai_status, "unavailable");
      assert.equal(v3DownScanBody.data.requested_model_selector, "v3");
      assert.deepEqual(capturedAiEndpoints, [
        "/api/opportunities/score?version=v3",
      ]);

      // 6. Scan sukses menggunakan V3 -> menyimpan model_version '3.0.0' & model_type aktual,
      //    lalu pembacaan list memisahkan ranking '3.0.0' vs historis '1.0.0'
      mockAiMode = "ok";
      capturedAiEndpoints.length = 0;
      const v3ScanRes = await fetch(
        `${baseUrl}/api/ai/opportunities/backhaul/scan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: provACookie },
          body: JSON.stringify({}),
        }
      );
      const v3ScanBody = await v3ScanRes.json();
      assert.equal(v3ScanRes.status, 200);
      assert.deepEqual(capturedAiEndpoints, [
        "/api/opportunities/score?version=v3",
      ]);
      assert.equal(v3ScanBody.data.model_version, "3.0.0");
      assert.equal(
        v3ScanBody.data.model_type,
        "LogisticRegression (sigmoid_calibrated)"
      );
      assert.equal(v3ScanBody.data.recommendations.length, 2);

      const pool = getDatabasePool();
      const dbV3Res = await pool.query(
        "SELECT status, model_version, explanation FROM ai_recommendations WHERE trip_id = $1 AND model_version = '3.0.0'",
        [provATrip1Id]
      );
      assert.equal(dbV3Res.rowCount, 2);
      assert.ok(
        dbV3Res.rows.every(
          (r) =>
            r.explanation.model_type ===
            "LogisticRegression (sigmoid_calibrated)"
        )
      );

      const listMixedV3 = await (
        await fetch(`${baseUrl}/api/ai/opportunities/backhaul`, {
          headers: { Cookie: provACookie },
        })
      ).json();
      assert.equal(listMixedV3.data.ranking_mode, "separated_by_model_version");
      assert.equal(
        listMixedV3.data.cross_version_score_comparison_blocked,
        true
      );
      assert.deepEqual(listMixedV3.data.model_versions_present, [
        "3.0.0",
        "1.0.0",
      ]);

      const onlyV3 = await (
        await fetch(
          `${baseUrl}/api/ai/opportunities/backhaul?modelVersion=3.0.0`,
          { headers: { Cookie: provACookie } }
        )
      ).json();
      assert.equal(onlyV3.data.ranking_mode, "single_model_version");
      assert.equal(onlyV3.data.recommendations.length, 2);
      assert.ok(
        onlyV3.data.recommendations.every((r) => r.model_version === "3.0.0")
      );
    } finally {
      mockAiMode = "ok";
      delete process.env.AI_ENGINE_MODEL_VERSION;
    }
  });
});
