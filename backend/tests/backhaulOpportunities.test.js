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
import {
  evaluateBackhaulCandidate,
  formatPositiveUtilizationRatio,
  serializeStoredRecommendationRow,
  updateBackhaulRecommendationStatus,
} from "../src/services/backhaulOpportunityService.js";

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
          req.url === "/api/opportunities/score?version=v3" ||
          req.url === "/api/opportunities/score?version=v3b")
      ) {
        const isV2 = req.url === "/api/opportunities/score?version=v2";
        const isV3 = req.url === "/api/opportunities/score?version=v3";
        const isV3b = req.url === "/api/opportunities/score?version=v3b";
        capturedAiEndpoints.push(req.url);

        let rawBody = "";
        req.on("data", (chunk) => {
          rawBody += chunk;
        });
        req.on("end", () => {
          if (
            mockAiMode === "error_503" ||
            (isV2 && mockAiMode === "v2_error_503") ||
            (isV3 && mockAiMode === "v3_error_503") ||
            (isV3b && mockAiMode === "v3b_error_503")
          ) {
            res.writeHead(503, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                detail: {
                  code: "MODEL_UNAVAILABLE",
                  message: isV3b
                    ? "V3B model not loaded"
                    : isV3
                      ? "V3 model not loaded"
                      : isV2
                        ? "V2 model not loaded"
                        : "Model not loaded",
                },
              })
            );
            return;
          }

          if (isV3b && mockAiMode === "v3b_error_422") {
            res.writeHead(422, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                detail: {
                  code: "RISK_FLAG_INPUT_INVALID",
                  message: "Invalid feature input for V3B risk flag service",
                },
              })
            );
            return;
          }

          if (isV3b && mockAiMode === "v3b_error_500") {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(
              JSON.stringify({
                detail: {
                  code: "RISK_FLAG_EVALUATION_ERROR",
                  message: "Unexpected V3B scoring error",
                },
              })
            );
            return;
          }

          const parsed = JSON.parse(rawBody);
          capturedAiRequests.push(parsed);

          const buildMockV3bFlags = (cand) => {
            const flags = [];
            if (cand.vehicle_inspection_status === "needs_attention") {
              flags.push({
                code: "INSPECTION_NEEDS_ATTENTION",
                severity: "medium",
                title: "Vehicle inspection needs attention",
                description:
                  "Vehicle is eligible to operate but flagged as needs_attention.",
                evidence: {
                  vehicle_inspection_status: cand.vehicle_inspection_status,
                },
                threshold: {
                  vehicle_inspection_status: "needs_attention",
                },
                flag_version: "1.0.0",
              });
            }
            const relSlack =
              cand.delivery_deadline_slack_hours /
              Math.max(cand.estimated_return_duration_hours, 0.25);
            if (cand.delivery_deadline_slack_hours <= 0.5 || relSlack < 0.08) {
              flags.push({
                code: "TIGHT_DEADLINE_RISK",
                severity: "high",
                title: "Tight delivery deadline slack",
                description:
                  "Delivery deadline slack is critically narrow relative to return trip duration.",
                evidence: {
                  delivery_deadline_slack_hours: cand.delivery_deadline_slack_hours,
                  estimated_return_duration_hours: cand.estimated_return_duration_hours,
                  relative_deadline_slack: Number(relSlack.toFixed(6)),
                },
                threshold: {
                  high_absolute_slack_hours_lte: 0.5,
                  high_relative_slack_lt: 0.08,
                },
                flag_version: "1.0.0",
              });
            } else if (relSlack < 0.15) {
              flags.push({
                code: "TIGHT_DEADLINE_RISK",
                severity: "medium",
                title: "Moderate-tight deadline slack",
                description: "Relative deadline slack is below 0.15.",
                evidence: {
                  relative_deadline_slack: Number(relSlack.toFixed(6)),
                },
                threshold: { medium_relative_slack_lt: 0.15 },
                flag_version: "1.0.0",
              });
            }
            const maxUtil = Math.max(
              cand.weight_utilization_ratio,
              cand.volume_utilization_ratio
            );
            if (maxUtil >= 0.95) {
              flags.push({
                code: "EXTREME_UTILIZATION_95PLUS",
                severity: "medium",
                title: "Near-full capacity utilization (>= 95%)",
                description:
                  "At least one capacity dimension is at or above 95% utilization.",
                evidence: {
                  weight_utilization_ratio: cand.weight_utilization_ratio,
                  volume_utilization_ratio: cand.volume_utilization_ratio,
                  max_utilization_ratio: maxUtil,
                },
                threshold: { max_utilization_ratio_gte: 0.95 },
                flag_version: "1.0.0",
              });
            }
            if (cand.turnaround_time_hours >= 24.0) {
              flags.push({
                code: "LONG_IDLE_TURNAROUND",
                severity: cand.turnaround_time_hours >= 48.0 ? "high" : "medium",
                title: "Long idle turnaround window",
                description: "Turnaround wait exceeds 24 hours.",
                evidence: { turnaround_time_hours: cand.turnaround_time_hours },
                threshold: { medium_turnaround_hours_gte: 24.0 },
                flag_version: "1.0.0",
              });
            }
            const utilDiff = Math.abs(
              cand.weight_utilization_ratio - cand.volume_utilization_ratio
            );
            if (utilDiff >= 0.5) {
              flags.push({
                code: "WEIGHT_VOLUME_IMBALANCE",
                severity: "low",
                title: "Severe weight-volume utilization imbalance",
                description: "Weight and volume ratios differ by >= 0.50.",
                evidence: {
                  utilization_imbalance: Number(utilDiff.toFixed(6)),
                },
                threshold: { utilization_imbalance_gte: 0.5 },
                flag_version: "1.0.0",
              });
            }
            return flags;
          };

          // Score deterministically using candidate features so tests verify exact ranking & mapping
          const scored = parsed.candidates.map((cand) => {
            const rawScore = isV3b
              ? Math.min(
                  0.99,
                  Math.max(
                    0.05,
                    0.28 * cand.weight_utilization_ratio +
                      0.025 * Math.min(cand.delivery_deadline_slack_hours, 12) +
                      0.12
                  )
                )
              : isV3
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

            if (!isV3b) {
              return {
                candidate_id: cand.candidate_id,
                opportunity_suitability_score: Number(rawScore.toFixed(6)),
                rank: 1,
                warnings: [],
              };
            }

            const flags = buildMockV3bFlags(cand);
            const candidatePayload = {
              candidate_id: cand.candidate_id,
              opportunity_suitability_score: Number(rawScore.toFixed(6)),
              rank: 1,
              warnings: [],
              risk_flags: flags,
              risk_flag_count: flags.length,
            };

            if (mockAiMode === "v3b_missing_risk_flags") {
              delete candidatePayload.risk_flags;
            } else if (mockAiMode === "v3b_bad_flag_count") {
              candidatePayload.risk_flag_count = flags.length + 1;
            } else if (mockAiMode === "v3b_bad_flag_schema") {
              candidatePayload.risk_flags = [
                {
                  code: "UNKNOWN_FLAG",
                  severity: "high",
                  title: "Invalid",
                  description: "Invalid",
                  evidence: {},
                  threshold: {},
                  flag_version: "1.0.0",
                },
              ];
              candidatePayload.risk_flag_count = 1;
            }

            return candidatePayload;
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
              model_version: isV3b
                ? mockAiMode === "v3b_wrong_model_version"
                  ? "3.0.0"
                  : "3.1.0"
                : isV3
                  ? "3.0.0"
                  : isV2
                    ? "2.0.0"
                    : "1.0.0",
              model_type: isV3b
                ? "LogisticRegression (spline_interaction_sigmoid)"
                : isV3
                  ? "LogisticRegression (sigmoid_calibrated)"
                  : isV2
                    ? "HistGradientBoostingClassifier"
                    : "RandomForestClassifier",
              dataset_type: "synthetic",
              scoring_semantics: "opportunity_suitability_score",
              ...(isV3b
                ? {
                    target_semantics:
                      mockAiMode === "v3b_wrong_target_semantics"
                        ? "real_booking_probability"
                        : "simulated_operational_suitability",
                    risk_flag_version: "1.0.0",
                  }
                : {}),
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

  it("V3B Phase 4B: opt-in v3b selection, strict validation, no-fallback errors, DB persistence & ranking isolation", async () => {
    const sampleCandidate = [
      {
        candidate_id: "v3b-cand-1",
        weight_utilization_ratio: 0.97,
        volume_utilization_ratio: 0.25,
        turnaround_time_hours: 26.0,
        pickup_to_departure_buffer_hours: 2.0,
        estimated_return_duration_hours: 10.0,
        delivery_deadline_slack_hours: 0.4,
        has_vehicle_preference: 1,
        vehicle_inspection_status: "needs_attention",
      },
    ];

    try {
      // 1. Default tetap v1 dan hanya v3b opt-in memanggil ?version=v3b
      delete process.env.AI_ENGINE_MODEL_VERSION;
      assert.equal(getAiEngineModelVersion(), "v1");
      process.env.AI_ENGINE_MODEL_VERSION = "";
      assert.equal(getAiEngineModelVersion(), "v1");
      assert.equal(getAiEngineModelVersion("v3b"), "v3b");
      assert.throws(
        () => getAiEngineModelVersion("v4"),
        (err) =>
          err instanceof AiEngineError &&
          err.code === "AI_ENGINE_INVALID_MODEL_VERSION"
      );

      // 2. Client memanggil ?version=v3b dan mengembalikan metadata V3B + risk_flags lengkap
      process.env.AI_ENGINE_MODEL_VERSION = "v3b";
      mockAiMode = "ok";
      capturedAiEndpoints.length = 0;
      const resV3b = await scoreBackhaulOpportunities(sampleCandidate, {
        baseUrl: mockAiBaseUrl,
      });
      assert.deepEqual(capturedAiEndpoints, [
        "/api/opportunities/score?version=v3b",
      ]);
      assert.equal(resV3b.model_version, "3.1.0");
      assert.equal(
        resV3b.model_type,
        "LogisticRegression (spline_interaction_sigmoid)"
      );
      assert.equal(
        resV3b.target_semantics,
        "simulated_operational_suitability"
      );
      assert.equal(resV3b.risk_flag_version, "1.0.0");
      assert.equal(resV3b.candidates.length, 1);
      assert.equal(resV3b.candidates[0].risk_flag_count, 5);
      assert.deepEqual(
        resV3b.candidates[0].risk_flags.map((f) => f.code),
        [
          "INSPECTION_NEEDS_ATTENTION",
          "TIGHT_DEADLINE_RISK",
          "EXTREME_UTILIZATION_95PLUS",
          "LONG_IDLE_TURNAROUND",
          "WEIGHT_VOLUME_IMBALANCE",
        ]
      );

      // 3. Validasi kontrak V3B ketat (missing/invalid risk flags/metadata ditolak eksplisit)
      for (const badMode of [
        "v3b_missing_risk_flags",
        "v3b_bad_flag_count",
        "v3b_bad_flag_schema",
        "v3b_wrong_model_version",
        "v3b_wrong_target_semantics",
      ]) {
        mockAiMode = badMode;
        await assert.rejects(
          () =>
            scoreBackhaulOpportunities(sampleCandidate, {
              baseUrl: mockAiBaseUrl,
            }),
          (err) =>
            err instanceof AiEngineError &&
            err.code === "AI_ENGINE_INVALID_CONTRACT",
          `Expected AI_ENGINE_INVALID_CONTRACT for ${badMode}`
        );
      }

      // 4. V1/V2/V3A backward compatibility: tidak mewajibkan atau menyuntikkan field V3B
      mockAiMode = "ok";
      for (const legacyVer of ["v1", "v2", "v3"]) {
        const legacyRes = await scoreBackhaulOpportunities(sampleCandidate, {
          baseUrl: mockAiBaseUrl,
          modelVersion: legacyVer,
        });
        assert.equal("target_semantics" in legacyRes, false);
        assert.equal("risk_flag_version" in legacyRes, false);
        assert.equal("risk_flags" in legacyRes.candidates[0], false);
      }

      // 5. Kegagalan HTTP 503 (unavailable) dan HTTP 422/500 (scoring error) V3B tanpa fallback diam-diam
      process.env.AI_ENGINE_MODEL_VERSION = "v3b";
      mockAiMode = "v3b_error_503";
      capturedAiEndpoints.length = 0;
      await assert.rejects(
        () =>
          scoreBackhaulOpportunities(sampleCandidate, {
            baseUrl: mockAiBaseUrl,
          }),
        (err) =>
          err instanceof AiEngineError &&
          err.code === "AI_ENGINE_BAD_RESPONSE" &&
          err.statusCode === 503 &&
          err.details?.upstreamStatus === 503
      );
      assert.deepEqual(capturedAiEndpoints, [
        "/api/opportunities/score?version=v3b",
      ]);

      mockAiMode = "v3b_error_422";
      capturedAiEndpoints.length = 0;
      await assert.rejects(
        () =>
          scoreBackhaulOpportunities(sampleCandidate, {
            baseUrl: mockAiBaseUrl,
          }),
        (err) =>
          err instanceof AiEngineError &&
          err.code === "AI_ENGINE_BAD_RESPONSE" &&
          err.statusCode === 502 &&
          err.details?.upstreamStatus === 422
      );
      const err422ScanBody = await (
        await fetch(`${baseUrl}/api/ai/opportunities/backhaul/scan`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: provACookie },
          body: JSON.stringify({}),
        })
      ).json();
      assert.equal(err422ScanBody.data.ai_available, false);
      assert.equal(err422ScanBody.data.ai_status, "unavailable");
      assert.equal(err422ScanBody.data.ai_error_status, 422);
      assert.equal(err422ScanBody.data.requested_model_selector, "v3b");
      assert.deepEqual(err422ScanBody.data.recommendations, []);

      mockAiMode = "v3b_error_500";
      await assert.rejects(
        () =>
          scoreBackhaulOpportunities(sampleCandidate, {
            baseUrl: mockAiBaseUrl,
          }),
        (err) =>
          err instanceof AiEngineError &&
          err.code === "AI_ENGINE_BAD_RESPONSE" &&
          err.statusCode === 502 &&
          err.details?.upstreamStatus === 500
      );

      // 6. Utilization micro-ratio helper tidak terbulatkan ke 0 + hard eligibility rules tetap berlaku
      assert.ok(formatPositiveUtilizationRatio(0.0001, 10000) > 0);
      assert.equal(formatPositiveUtilizationRatio(0.0001, 10000), 1e-8);
      assert.equal(formatPositiveUtilizationRatio(1000, 1500), 0.666667);

      const baseTrip = {
        id: "11111111-1111-4111-8111-111111111111",
        company_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        status: "scheduled",
        origin_location: "Surabaya",
        destination_location: "Jakarta",
        planned_departure_at: "2026-12-10T08:00:00Z",
        planned_arrival_at: "2026-12-10T18:00:00Z",
        offered_weight_kg: 1000,
        offered_volume_m3: 10,
        vehicle_status: "active",
        vehicle_inspection_status: "needs_attention",
        vehicle_type: "Wingbox",
        vehicle_max_weight_kg: 1000,
        vehicle_max_volume_m3: 10,
        vehicle_allowed_cargo_types: ["General Cargo"],
        driver_user_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        driver_is_active: true,
      };
      const baseShip = {
        id: "22222222-2222-4222-8222-222222222222",
        requester_company_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        status: "open",
        origin_location: "Jakarta",
        destination_location: "Surabaya",
        weight_kg: 970,
        volume_m3: 2.5,
        cargo_type: "General Cargo",
        required_vehicle_type: "Wingbox",
        pickup_scheduled_at: "2026-12-10T20:00:00Z",
        delivery_deadline_at: "2026-12-11T08:30:00Z",
      };
      assert.equal(evaluateBackhaulCandidate(baseTrip, baseShip, 2.0).eligible, true);
      assert.deepEqual(
        evaluateBackhaulCandidate(
          { ...baseTrip, vehicle_inspection_status: "not_roadworthy" },
          baseShip,
          2.0
        ),
        { eligible: false, reason: "VEHICLE_NOT_ROADWORTHY" }
      );

      // 7. End-to-end DB scan V3B: menjaga accepted/dismissed/expired & menyimpan explanation JSONB lengkap
      const pool = getDatabasePool();
      const vehNeedsAttnId = await setupVehicle(provACookie, {
        plate_number: `B 9595 V${runId.slice(0, 2).toUpperCase()}`,
        vehicle_type: "Wingbox",
        max_weight_kg: 1000,
        max_volume_m3: 10,
        allowed_cargo_types: ["General Cargo"],
      });
      await pool.query(
        "UPDATE vehicles SET inspection_status = 'needs_attention' WHERE id = $1",
        [vehNeedsAttnId]
      );
      const drvV3b = await setupDriver(provACookie, "v3b");
      const v3bTripId = await createAndPublishTrip(provACookie, {
        vehicle_id: vehNeedsAttnId,
        driver_user_id: drvV3b,
        origin_location: "Semarang",
        destination_location: "Malang",
        planned_departure_at: "2026-12-20T06:00:00.000Z",
        planned_arrival_at: "2026-12-20T16:00:00.000Z", // 10h
        offered_weight_kg: 1000,
        offered_volume_m3: 10,
      });

      const v3bShipRes = await fetch(`${baseUrl}/api/shipments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: reqCookie },
        body: JSON.stringify({
          origin_location: "Malang",
          destination_location: "Semarang",
          cargo_type: "General Cargo",
          weight_kg: 970, // 0.97 >= 0.95
          volume_m3: 2.5, // 0.25 -> imbalance 0.72 >= 0.50
          required_vehicle_type: "Wingbox",
          pickup_scheduled_at: "2026-12-20T20:00:00.000Z",
          delivery_deadline_at: "2026-12-21T08:15:00.000Z", // ret_dep=22:00, ret_arr=08:00 (+1d), slack=0.25h <= 0.5h
        }),
      });
      const v3bShipBody = await v3bShipRes.json();
      assert.equal(v3bShipRes.status, 201);
      const v3bShipId = v3bShipBody.data.shipment.id;
      createdShipmentIds.push(v3bShipId);

      // Tambah trip kedua + shipment expired untuk verifikasi status 'expired' tidak ditimpa rescan V3B
      const expiredTripId = await createAndPublishTrip(provACookie, {
        vehicle_id: vehNeedsAttnId,
        driver_user_id: drvV3b,
        origin_location: "Solo",
        destination_location: "Bandung",
        planned_departure_at: "2026-12-22T06:00:00.000Z",
        planned_arrival_at: "2026-12-22T14:00:00.000Z",
        offered_weight_kg: 1000,
        offered_volume_m3: 10,
      });
      const expiredShipRes = await fetch(`${baseUrl}/api/shipments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: reqCookie },
        body: JSON.stringify({
          origin_location: "Bandung",
          destination_location: "Solo",
          cargo_type: "General Cargo",
          weight_kg: 500,
          volume_m3: 5,
          required_vehicle_type: "Wingbox",
          pickup_scheduled_at: "2026-12-22T18:00:00.000Z",
          delivery_deadline_at: "2026-12-23T18:00:00.000Z",
        }),
      });
      const expiredShipId = (await expiredShipRes.json()).data.shipment.id;
      createdShipmentIds.push(expiredShipId);
      await pool.query(
        `INSERT INTO ai_recommendations (
           trip_id, shipment_request_id, recommendation_score, predicted_available_weight_kg,
           model_version, explanation, status
         ) VALUES ($1, $2, 0.4200, 1000, '1.0.0', $3::jsonb, 'expired')`,
        [
          expiredTripId,
          expiredShipId,
          JSON.stringify({
            model_type: "RandomForestClassifier",
            scoring_semantics: "opportunity_suitability_score",
            dataset_type: "synthetic",
          }),
        ]
      );

      mockAiMode = "ok";
      capturedAiEndpoints.length = 0;
      const v3bScanRes = await fetch(
        `${baseUrl}/api/ai/opportunities/backhaul/scan`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: provACookie },
          body: JSON.stringify({}),
        }
      );
      const v3bScanBody = await v3bScanRes.json();
      assert.equal(v3bScanRes.status, 200);
      assert.deepEqual(capturedAiEndpoints, [
        "/api/opportunities/score?version=v3b",
      ]);
      assert.equal(v3bScanBody.data.model_version, "3.1.0");
      assert.equal(
        v3bScanBody.data.target_semantics,
        "simulated_operational_suitability"
      );
      assert.equal(v3bScanBody.data.risk_flag_version, "1.0.0");

      const flaggedRec = v3bScanBody.data.recommendations.find(
        (r) => r.first_trip_id === v3bTripId && r.shipment_id === v3bShipId
      );
      assert.ok(flaggedRec);
      assert.equal(flaggedRec.model_version, "3.1.0");
      assert.equal(
        flaggedRec.target_semantics,
        "simulated_operational_suitability"
      );
      assert.equal(flaggedRec.risk_flag_version, "1.0.0");
      assert.deepEqual(
        flaggedRec.risk_flags.map((f) => f.code),
        [
          "INSPECTION_NEEDS_ATTENTION",
          "TIGHT_DEADLINE_RISK",
          "EXTREME_UTILIZATION_95PLUS",
          "WEIGHT_VOLUME_IMBALANCE",
        ]
      );
      assert.equal(flaggedRec.risk_flag_count, 4);

      // Status 'expired' tetap utuh pada model_version '1.0.0'
      const expiredCheck = await pool.query(
        "SELECT status, model_version FROM ai_recommendations WHERE trip_id = $1 AND shipment_request_id = $2",
        [expiredTripId, expiredShipId]
      );
      assert.equal(expiredCheck.rows[0].status, "expired");
      assert.equal(expiredCheck.rows[0].model_version, "1.0.0");

      // DB row persistence & JSONB string + object retrieval via list & serializeStoredRecommendationRow
      const dbV3bRow = await pool.query(
        "SELECT model_version, explanation FROM ai_recommendations WHERE trip_id = $1 AND shipment_request_id = $2",
        [v3bTripId, v3bShipId]
      );
      assert.equal(dbV3bRow.rows[0].model_version, "3.1.0");
      assert.equal(
        dbV3bRow.rows[0].explanation.target_semantics,
        "simulated_operational_suitability"
      );
      assert.equal(dbV3bRow.rows[0].explanation.risk_flag_version, "1.0.0");
      assert.equal(dbV3bRow.rows[0].explanation.risk_flag_count, 4);
      assert.ok(dbV3bRow.rows[0].explanation.risk_flags[0].evidence);
      assert.ok(dbV3bRow.rows[0].explanation.risk_flags[0].threshold);

      const listV3bOnly = await (
        await fetch(
          `${baseUrl}/api/ai/opportunities/backhaul?modelVersion=3.1.0`,
          { headers: { Cookie: provACookie } }
        )
      ).json();
      assert.equal(listV3bOnly.data.ranking_mode, "single_model_version");
      const retrievedFlagged = listV3bOnly.data.recommendations.find(
        (r) => r.first_trip_id === v3bTripId
      );
      assert.ok(retrievedFlagged);
      assert.equal(retrievedFlagged.risk_flag_count, 4);
      assert.equal(
        retrievedFlagged.target_semantics,
        "simulated_operational_suitability"
      );

      const listMixedV3b = await (
        await fetch(`${baseUrl}/api/ai/opportunities/backhaul`, {
          headers: { Cookie: provACookie },
        })
      ).json();
      assert.equal(
        listMixedV3b.data.ranking_mode,
        "separated_by_model_version"
      );
      assert.equal(
        listMixedV3b.data.cross_version_score_comparison_blocked,
        true
      );
      assert.deepEqual(listMixedV3b.data.model_versions_present, [
        "3.1.0",
        "1.0.0",
      ]);

      // Serialize helper mendukung JSONB string maupun object
      const baseSerializedRow = {
        recommendation_id: "33333333-3333-4333-8333-333333333333",
        recommendation_status: "suggested",
        generated_at: new Date().toISOString(),
        recommendation_score: "0.4150",
        predicted_available_weight_kg: "1000.00",
        model_version: "3.1.0",
        trip_id: v3bTripId,
        shipment_request_id: v3bShipId,
        requester_company_name: "PT Requester",
        first_trip_origin: "Semarang",
        first_trip_destination: "Malang",
        first_trip_status: "published",
        first_trip_planned_departure_at: "2026-12-20T06:00:00.000Z",
        first_trip_planned_arrival_at: "2026-12-20T16:00:00.000Z",
        vehicle_id: vehNeedsAttnId,
        vehicle_plate_number: "B 9595 V3B",
        vehicle_type: "Wingbox",
        vehicle_max_weight_kg: "1000.00",
        vehicle_max_volume_m3: "10.00",
        vehicle_inspection_status: "needs_attention",
        shipment_origin: "Malang",
        shipment_destination: "Semarang",
        shipment_cargo_type: "General Cargo",
        shipment_weight_kg: "970.00",
        shipment_volume_m3: "2.50",
        shipment_required_vehicle_type: "Wingbox",
        pickup_scheduled_at: "2026-12-20T20:00:00.000Z",
        delivery_deadline_at: "2026-12-21T08:15:00.000Z",
        shipment_status: "open",
        explanation: JSON.stringify(dbV3bRow.rows[0].explanation),
      };
      const serializedFromString = serializeStoredRecommendationRow(
        baseSerializedRow,
        1,
        2.0
      );
      assert.equal(serializedFromString.risk_flag_count, 4);
      assert.equal(
        serializedFromString.target_semantics,
        "simulated_operational_suitability"
      );
    } finally {
      mockAiMode = "ok";
      delete process.env.AI_ENGINE_MODEL_VERSION;
    }
  });

  it("8 (Driver Contact Sharing). AI recommendation accepted tanpa booking disetujui TIDAK membocorkan kontak driver; kontak baru terbuka setelah booking disetujui", async () => {
    mockAiMode = "ok";
    delete process.env.AI_ENGINE_MODEL_VERSION;

    // 1. Scan & List AI Backhaul tidak mengembalikan data kontak driver
    const scanRes = await fetch(`${baseUrl}/api/ai/opportunities/backhaul/scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: provACookie },
      body: JSON.stringify({ trip_id: provATrip1Id }),
    });
    const scanBody = await scanRes.json();
    assert.equal(scanRes.status, 200);
    assert.ok(scanBody.data.recommendations.length >= 1);
    for (const rec of scanBody.data.recommendations) {
      assert.equal("driver" in rec, false);
      assert.equal("driver_contact" in rec, false);
    }

    const firstRec = scanBody.data.recommendations[0];

    // 2. Tandai rekomendasi AI sebagai 'accepted' ("Saya tertarik") -> belum membuat booking & belum membuka kontak driver
    const acceptRecRes = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/${firstRec.recommendation_id}/status`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: provACookie },
        body: JSON.stringify({ status: "accepted" }),
      }
    );
    const acceptRecBody = await acceptRecRes.json();
    assert.equal(acceptRecRes.status, 200);
    assert.equal(acceptRecBody.data.recommendation.status, "accepted");
    assert.equal("driver" in acceptRecBody.data.recommendation, false);
    assert.equal("driver_contact" in acceptRecBody.data.recommendation, false);

    // 3. Requester mengecek daftar rekomendasi/booking saat rekomendasi AI 'accepted' tetapi belum ada booking disetujui
    const reqBookingsBefore = await (
      await fetch(`${baseUrl}/api/bookings?role=outgoing`, {
        headers: { Cookie: reqCookie },
      })
    ).json();
    assert.equal(
      reqBookingsBefore.data.bookings.some(
        (b) => b.shipment_request_id === firstRec.shipment.id && b.driver_contact !== null
      ),
      false
    );

    // 4. Alur penuh: Requester membuat booking nyata terhadap trip eligible -> pending tetap null -> provider accept -> confirmed membuka driver_contact
    const drvBackhaul = await setupDriver(provACookie, "a_bh_contact");
    const vehBackhaul = await setupVehicle(provACookie, {
      plate_number: `L 7777 B${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 10000,
      max_volume_m3: 35,
      allowed_cargo_types: ["Electronics", "General Cargo"],
    });
    const returnTripId = await createAndPublishTrip(provACookie, {
      vehicle_id: vehBackhaul,
      driver_user_id: drvBackhaul,
      origin_location: firstRec.shipment.origin_location,
      destination_location: firstRec.shipment.destination_location,
      planned_departure_at: firstRec.shipment.pickup_scheduled_at,
      planned_arrival_at: firstRec.shipment.delivery_deadline_at,
      offered_weight_kg: 8000,
      offered_volume_m3: 30,
    });

    // Buat shipment milik reqCookie jika shipment di firstRec milik company lain atau gunakan shipment cocok milik reqCookie
    const reqShipRes = await fetch(`${baseUrl}/api/shipments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: reqCookie },
      body: JSON.stringify({
        origin_location: firstRec.shipment.origin_location,
        destination_location: firstRec.shipment.destination_location,
        pickup_scheduled_at: firstRec.shipment.pickup_scheduled_at,
        delivery_deadline_at: firstRec.shipment.delivery_deadline_at,
        cargo_type: "General Cargo",
        weight_kg: 2500,
        volume_m3: 8,
        required_vehicle_type: "Wingbox",
      }),
    });
    const reqShipBody = await reqShipRes.json();
    assert.equal(reqShipRes.status, 201);
    createdShipmentIds.push(reqShipBody.data.shipment.id);

    const createBkRes = await fetch(`${baseUrl}/api/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: reqCookie },
      body: JSON.stringify({
        shipmentRequestId: reqShipBody.data.shipment.id,
        tripId: returnTripId,
      }),
    });
    const createBkBody = await createBkRes.json();
    assert.equal(createBkRes.status, 201);
    assert.equal(createBkBody.data.booking.status, "pending");
    assert.equal(createBkBody.data.booking.driver_contact, null);

    // Provider menyetujui booking -> status 'confirmed' -> kontak driver sekarang terbuka di GET /api/bookings/:id
    const provAccRes = await fetch(
      `${baseUrl}/api/bookings/${createBkBody.data.booking.id}/accept`,
      { method: "PATCH", headers: { Cookie: provACookie } }
    );
    assert.equal(provAccRes.status, 200);

    const reqBkDetailRes = await fetch(
      `${baseUrl}/api/bookings/${createBkBody.data.booking.id}`,
      { headers: { Cookie: reqCookie } }
    );
    const reqBkDetailBody = await reqBkDetailRes.json();
    assert.equal(reqBkDetailRes.status, 200);
    assert.equal(reqBkDetailBody.data.booking.status, "confirmed");
    assert.ok(reqBkDetailBody.data.booking.driver_contact);
    assert.ok(reqBkDetailBody.data.booking.driver_contact.full_name);
    assert.ok(reqBkDetailBody.data.booking.driver_contact.email);
    assert.ok(reqBkDetailBody.data.booking.driver_contact.phone_number);
    assert.equal(reqBkDetailBody.data.booking.driver_contact.profile_photo_url, null);
    assert.equal("license_number" in reqBkDetailBody.data.booking.driver_contact, false);
  });

  it("26. AI Backhaul Interest notifications: idempoten, multi-member requester, isolasi, non-open skip, dan rollback atomik", async () => {
    const pool = getDatabasePool();

    const pNotif = await setupCompany("pnotif", `PT Provider Minat ${runId}`, true);
    const rNotif = await setupCompany("rnotif", `PT Requester Notif ${runId}`, true);
    const outsider = await setupCompany("outnotif", `PT Outsider Notif ${runId}`, true);

    // Tambahkan anggota kedua ('member') ke company requester
    const memberEmail = `member_rnotif_${runId}@example.com`;
    const memberReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: `member_rnotif_${runId}`,
        email: memberEmail,
        password: "StrongPassword123!",
      }),
    });
    const memberBody = await memberReg.json();
    assert.equal(memberReg.status, 201);
    const memberUserId = memberBody.data.user.id;
    createdUserIds.push(memberUserId);

    const memberLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: memberEmail,
        password: "StrongPassword123!",
      }),
    });
    assert.equal(memberLogin.status, 200);
    const memberCookie = extractCookie(memberLogin);

    await pool.query(
      `INSERT INTO company_members (company_id, user_id, membership_type)
       VALUES ($1, $2, 'member')`,
      [rNotif.companyId, memberUserId]
    );

    const vehId = await setupVehicle(pNotif.cookie, {
      plate_number: `B 9921 NT${runId.slice(0, 2).toUpperCase()}`,
      vehicle_type: "Wingbox",
      max_weight_kg: 9000,
      max_volume_m3: 32,
      allowed_cargo_types: ["Electronics", "General Cargo"],
    });
    await pool.query(
      "UPDATE vehicles SET inspection_status = 'fit' WHERE id = $1",
      [vehId]
    );
    const drvUserId = await setupDriver(pNotif.cookie, `nt_${runId.slice(0, 4)}`);

    const trip1Id = await createAndPublishTrip(pNotif.cookie, {
      vehicle_id: vehId,
      driver_user_id: drvUserId,
      origin_location: "Surabaya",
      destination_location: "Jakarta",
      planned_departure_at: T1_DEP,
      planned_arrival_at: T1_ARR,
      offered_weight_kg: 8000,
      offered_volume_m3: 28,
      notes: "Trip 1 minat AI",
    });

    const shpSuggested = await createShipment(rNotif.cookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2029-05-10T18:00:00.000Z",
      delivery_deadline_at: "2029-05-11T22:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 4000,
      volume_m3: 14,
      required_vehicle_type: "Wingbox",
      notes: "Shipment suggested -> accepted",
    });
    const shpSuggestedId = shpSuggested.id;

    const shpViewed = await createShipment(rNotif.cookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2029-05-10T19:00:00.000Z",
      delivery_deadline_at: "2029-05-11T23:00:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 3500,
      volume_m3: 12,
      required_vehicle_type: "Wingbox",
      notes: "Shipment viewed -> accepted",
    });
    const shpViewedId = shpViewed.id;

    const shpMatched = await createShipment(rNotif.cookie, {
      origin_location: "Jakarta",
      destination_location: "Surabaya",
      pickup_scheduled_at: "2029-05-10T20:00:00.000Z",
      delivery_deadline_at: "2029-05-11T23:30:00.000Z",
      cargo_type: "General Cargo",
      weight_kg: 3000,
      volume_m3: 10,
      required_vehicle_type: "Wingbox",
      notes: "Shipment non-open",
    });
    const shpMatchedId = shpMatched.id;

    // Jalankan scan V1 agar semua rekomendasi terbentuk untuk trip1Id
    mockAiMode = "ok";
    const scanRes = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/scan`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: pNotif.cookie,
        },
        body: JSON.stringify({ trip_id: trip1Id }),
      }
    );
    assert.equal(scanRes.status, 200);

    const recRowsRes = await pool.query(
      `SELECT id, shipment_request_id, status
       FROM ai_recommendations
       WHERE trip_id = $1 AND shipment_request_id = ANY($2::uuid[])`,
      [trip1Id, [shpSuggestedId, shpViewedId, shpMatchedId]]
    );
    assert.equal(recRowsRes.rowCount, 3);
    const recSuggested = recRowsRes.rows.find(
      (r) => r.shipment_request_id === shpSuggestedId
    );
    const recViewed = recRowsRes.rows.find(
      (r) => r.shipment_request_id === shpViewedId
    );
    const recMatched = recRowsRes.rows.find(
      (r) => r.shipment_request_id === shpMatchedId
    );

    // Ubah shpMatchedId menjadi matched sebelum acceptance
    await pool.query(
      "UPDATE shipment_requests SET status = 'matched' WHERE id = $1",
      [shpMatchedId]
    );

    // A. Test rollback atomik saat insert notification gagal pada recSuggested
    const ownerLookup = await pool.query(
      "SELECT user_id FROM company_members WHERE company_id = $1 AND membership_type = 'owner' LIMIT 1",
      [pNotif.companyId]
    );
    const providerUserId = ownerLookup.rows[0].user_id;

    await assert.rejects(
      () =>
        updateBackhaulRecommendationStatus(
          providerUserId,
          recSuggested.id,
          "accepted",
          {
            insertCompanyNotifications: async () => {
              throw new Error("Simulated notification insert failure");
            },
          }
        ),
      /Simulated notification insert failure/
    );

    const afterRollbackRes = await pool.query(
      "SELECT status FROM ai_recommendations WHERE id = $1",
      [recSuggested.id]
    );
    assert.equal(afterRollbackRes.rows[0].status, "suggested");

    // B. viewed -> tidak mengirim notifikasi
    const viewPatchRes = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/${recViewed.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: pNotif.cookie,
        },
        body: JSON.stringify({ status: "viewed" }),
      }
    );
    assert.equal(viewPatchRes.status, 200);

    const notifBeforeAccept = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Cookie: rNotif.cookie },
    });
    const notifBeforeAcceptBody = await notifBeforeAccept.json();
    assert.equal(notifBeforeAcceptBody.unread_count, 0);

    // C. suggested -> accepted (harus mengirim 1 notifikasi ke owner & member requester)
    const acceptSugRes = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/${recSuggested.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: pNotif.cookie,
        },
        body: JSON.stringify({ status: "accepted" }),
      }
    );
    assert.equal(acceptSugRes.status, 200);

    // Idempotent repeat PATCH accepted -> TIDAK menambah notifikasi duplikat
    const repeatAcceptRes = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/${recSuggested.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: pNotif.cookie,
        },
        body: JSON.stringify({ status: "accepted" }),
      }
    );
    assert.equal(repeatAcceptRes.status, 200);

    // Re-scan setelah accepted -> TIDAK menambah notifikasi duplikat
    const rescanRes = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/scan`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: pNotif.cookie,
        },
        body: JSON.stringify({ trip_id: trip1Id }),
      }
    );
    assert.equal(rescanRes.status, 200);

    // D. viewed -> accepted juga mengirim notifikasi
    const acceptViewedRes = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/${recViewed.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: pNotif.cookie,
        },
        body: JSON.stringify({ status: "accepted" }),
      }
    );
    assert.equal(acceptViewedRes.status, 200);

    // E. accepted pada shipment non-open tidak mengirim notifikasi
    const acceptMatchedRes = await fetch(
      `${baseUrl}/api/ai/opportunities/backhaul/${recMatched.id}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: pNotif.cookie,
        },
        body: JSON.stringify({ status: "accepted" }),
      }
    );
    assert.equal(acceptMatchedRes.status, 200);

    // Verifikasi owner requester menerima tepat 2 notifikasi (bukan 3, bukan duplikat)
    const ownerNotifsRes = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Cookie: rNotif.cookie },
    });
    const ownerNotifsBody = await ownerNotifsRes.json();
    assert.equal(ownerNotifsRes.status, 200);
    assert.equal(ownerNotifsBody.unread_count, 2);
    assert.equal(ownerNotifsBody.notifications.length, 2);

    const firstNotif = ownerNotifsBody.notifications.find(
      (n) => n.metadata?.recommendation_id === recSuggested.id
    );
    assert.ok(firstNotif);
    assert.equal(firstNotif.notification_type, "ai_backhaul_interest");
    assert.equal(firstNotif.title, "Ada Perusahaan Berminat dengan Shipment Anda");
    assert.ok(firstNotif.message.includes(`PT Provider Minat ${runId}`));
    assert.equal(firstNotif.metadata.shipment_request_id, shpSuggestedId);
    assert.equal(firstNotif.metadata.trip_id, trip1Id);
    assert.equal(firstNotif.metadata.provider_company_id, pNotif.companyId);
    assert.equal("accepted_at" in firstNotif.metadata, false);
    assert.equal("driver_contact" in firstNotif.metadata, false);
    assert.equal("phone_number" in firstNotif.metadata, false);

    // Verifikasi member kedua juga menerima tepat 2 notifikasi
    const memberNotifsRes = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Cookie: memberCookie },
    });
    const memberNotifsBody = await memberNotifsRes.json();
    assert.equal(memberNotifsBody.unread_count, 2);
    assert.equal(memberNotifsBody.notifications.length, 2);

    // Verifikasi outsider tidak menerima notifikasi apa pun
    const outsiderNotifsRes = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Cookie: outsider.cookie },
    });
    const outsiderNotifsBody = await outsiderNotifsRes.json();
    assert.equal(outsiderNotifsBody.unread_count, 0);
    assert.equal(outsiderNotifsBody.notifications.length, 0);
  });
});
