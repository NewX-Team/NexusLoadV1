import { getDatabasePool } from "../config/database.js";
import {
  AiEngineError,
  getAiEngineModelVersion,
  scoreBackhaulOpportunities,
} from "./aiEngineClient.js";
import { getCompanyProfileByUserId } from "./companyService.js";
import { insertCompanyNotifications } from "./notificationService.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Konstanta batas kelayakan dari synthetic generator V1 (generate_synthetic_dataset.py & validate_synthetic_dataset.py)
export const MIN_TURNAROUND_HOURS = 1.0;
export const MIN_PICKUP_LEAD_TIME_HOURS = 0.0;
export const MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS = 0.5;
export const MIN_DEADLINE_SLACK_HOURS = 0.0;

// Asumsi handling buffer default antara jadwal pickup shipment dan estimasi keberangkatan Trip 2
export const DEFAULT_PICKUP_TO_DEPARTURE_BUFFER_HOURS = 2.0;

export const ALLOWED_RECOMMENDATION_STATUSES = [
  "suggested",
  "viewed",
  "accepted",
  "dismissed",
  "expired",
];

/**
 * Custom error untuk Nexus Opportunity Engine (Backhaul) di Express backend.
 */
export class BackhaulOpportunityError extends Error {
  constructor(
    message,
    { statusCode = 400, code = "BACKHAUL_OPPORTUNITY_ERROR", details = null } = {}
  ) {
    super(message);
    this.name = "BackhaulOpportunityError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function getConfiguredPickupBufferHours() {
  const raw = process.env.BACKHAUL_PICKUP_BUFFER_HOURS;
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return DEFAULT_PICKUP_TO_DEPARTURE_BUFFER_HOURS;
  }
  const parsed = Number(raw);
  if (
    !Number.isFinite(parsed) ||
    parsed < MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS
  ) {
    return DEFAULT_PICKUP_TO_DEPARTURE_BUFFER_HOURS;
  }
  return parsed;
}

export function normalizeLocationOrCargo(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function assertValidUuid(id, label = "ID") {
  if (typeof id !== "string" || !UUID_REGEX.test(id)) {
    throw new BackhaulOpportunityError(`Invalid ${label} format`, {
      statusCode: 400,
      code: "INVALID_UUID",
    });
  }
}

async function resolveVerifiedCompanyForUser(userId) {
  const profile = await getCompanyProfileByUserId(userId);
  if (!profile) {
    throw new BackhaulOpportunityError(
      "Company profile must be completed before scanning backhaul opportunities",
      {
        statusCode: 403,
        code: "COMPANY_PROFILE_REQUIRED",
      }
    );
  }

  if (profile.company.verification_status !== "verified") {
    throw new BackhaulOpportunityError(
      "Only verified companies can scan and publish backhaul trips",
      {
        statusCode: 403,
        code: "COMPANY_NOT_VERIFIED",
      }
    );
  }

  return profile.company;
}

export function formatPositiveUtilizationRatio(numerator, denominator) {
  const raw = numerator / denominator;
  const fixed = Number(raw.toFixed(6));
  if (fixed > 0) {
    return fixed;
  }
  // Pertahankan nilai positif kecil (misalnya 0.0001 kg / 10000 kg) agar tidak terbulatkan menjadi 0
  return Number(raw.toPrecision(6));
}

function parseExplanationJson(rawExplanation) {
  if (
    rawExplanation &&
    typeof rawExplanation === "object" &&
    !Array.isArray(rawExplanation)
  ) {
    return rawExplanation;
  }

  if (typeof rawExplanation === "string" && rawExplanation.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawExplanation);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return {};
    }
  }

  return {};
}

function buildV3bResponseFields({
  targetSemantics,
  riskFlagVersion,
  riskFlags,
  riskFlagCount,
}) {
  const hasRiskFlags = Array.isArray(riskFlags);
  if (!targetSemantics && !riskFlagVersion && !hasRiskFlags) {
    return {};
  }

  const normalizedFlags = hasRiskFlags ? riskFlags : [];
  const resolvedCount =
    typeof riskFlagCount === "number" ? riskFlagCount : normalizedFlags.length;

  return {
    ...(targetSemantics ? { target_semantics: targetSemantics } : {}),
    ...(riskFlagVersion ? { risk_flag_version: riskFlagVersion } : {}),
    ...(hasRiskFlags
      ? {
          risk_flag_count: resolvedCount,
          risk_flags: normalizedFlags,
        }
      : {}),
  };
}

function isCargoCompatible(vehicleAllowedCargoTypes, shipmentCargoType) {
  if (
    !Array.isArray(vehicleAllowedCargoTypes) ||
    vehicleAllowedCargoTypes.length === 0
  ) {
    // Perilaku aplikasi: allowed_cargo_types kosong berarti unrestricted
    return true;
  }

  const normalizedTarget = normalizeLocationOrCargo(shipmentCargoType);
  return vehicleAllowedCargoTypes.some(
    (allowed) => normalizeLocationOrCargo(allowed) === normalizedTarget
  );
}

/**
 * Menghitung 8 fitur ML dan menguji seluruh hard eligibility constraints.
 * Mengembalikan { eligible: true, features, estimate } atau { eligible: false, reason }.
 */
export function evaluateBackhaulCandidate(
  tripRow,
  shipmentRow,
  pickupBufferHours = getConfiguredPickupBufferHours()
) {
  if (tripRow.status !== "scheduled" && tripRow.status !== "in_transit") {
    return { eligible: false, reason: "FIRST_TRIP_STATUS_NOT_ELIGIBLE" };
  }

  if (tripRow.vehicle_status !== "active") {
    return { eligible: false, reason: "VEHICLE_NOT_ACTIVE" };
  }

  if (tripRow.vehicle_inspection_status === "not_roadworthy") {
    return { eligible: false, reason: "VEHICLE_NOT_ROADWORTHY" };
  }

  if (!tripRow.driver_user_id || tripRow.driver_is_active !== true) {
    return { eligible: false, reason: "DRIVER_NOT_ACTIVE_OR_MISSING" };
  }

  if (shipmentRow.status !== "open") {
    return { eligible: false, reason: "SHIPMENT_NOT_OPEN" };
  }

  if (shipmentRow.requester_company_id === tripRow.company_id) {
    return { eligible: false, reason: "SAME_COMPANY_SHIPMENT" };
  }

  if (
    normalizeLocationOrCargo(shipmentRow.origin_location) !==
      normalizeLocationOrCargo(tripRow.destination_location) ||
    normalizeLocationOrCargo(shipmentRow.destination_location) !==
      normalizeLocationOrCargo(tripRow.origin_location)
  ) {
    return { eligible: false, reason: "ROUTE_MISMATCH" };
  }

  const maxWeightKg = Number(tripRow.vehicle_max_weight_kg);
  const maxVolumeM3 = Number(tripRow.vehicle_max_volume_m3);
  const shipWeightKg = Number(shipmentRow.weight_kg);
  const shipVolumeM3 = Number(shipmentRow.volume_m3);

  if (!Number.isFinite(shipWeightKg) || shipWeightKg <= 0 || shipWeightKg > maxWeightKg) {
    return { eligible: false, reason: "WEIGHT_OVERLOAD" };
  }

  if (!Number.isFinite(shipVolumeM3) || shipVolumeM3 <= 0 || shipVolumeM3 > maxVolumeM3) {
    return { eligible: false, reason: "VOLUME_OVERLOAD" };
  }

  const hasVehiclePreference =
    typeof shipmentRow.required_vehicle_type === "string" &&
    shipmentRow.required_vehicle_type.trim().length > 0
      ? 1
      : 0;

  if (
    hasVehiclePreference === 1 &&
    normalizeLocationOrCargo(shipmentRow.required_vehicle_type) !==
      normalizeLocationOrCargo(tripRow.vehicle_type)
  ) {
    return { eligible: false, reason: "VEHICLE_TYPE_MISMATCH" };
  }

  if (!isCargoCompatible(tripRow.vehicle_allowed_cargo_types, shipmentRow.cargo_type)) {
    return { eligible: false, reason: "CARGO_NOT_ALLOWED" };
  }

  // V1 pre-arrival policy: selalu gunakan trips.planned_arrival_at sebagai estimasi tiba Trip 1
  const firstTripDepartureMs = new Date(tripRow.planned_departure_at).getTime();
  const estimatedFirstTripArrivalMs = new Date(tripRow.planned_arrival_at).getTime();
  const pickupMs = new Date(shipmentRow.pickup_scheduled_at).getTime();
  const deadlineMs = new Date(shipmentRow.delivery_deadline_at).getTime();

  const estimatedReturnDurationMs = estimatedFirstTripArrivalMs - firstTripDepartureMs;
  if (estimatedReturnDurationMs <= 0) {
    return { eligible: false, reason: "INVALID_FIRST_TRIP_DURATION" };
  }

  const bufferMs = pickupBufferHours * 3600 * 1000;
  const estimatedReturnDepartureMs = pickupMs + bufferMs;
  const estimatedReturnArrivalMs =
    estimatedReturnDepartureMs + estimatedReturnDurationMs;

  const pickupLeadTimeHours =
    (pickupMs - estimatedFirstTripArrivalMs) / 3600000;
  const turnaroundTimeHours =
    (estimatedReturnDepartureMs - estimatedFirstTripArrivalMs) / 3600000;
  const pickupToDepartureBufferHours = pickupBufferHours;
  const estimatedReturnDurationHours = estimatedReturnDurationMs / 3600000;
  const deliveryDeadlineSlackHours =
    (deadlineMs - estimatedReturnArrivalMs) / 3600000;

  if (pickupLeadTimeHours < MIN_PICKUP_LEAD_TIME_HOURS) {
    return { eligible: false, reason: "PICKUP_BEFORE_FIRST_TRIP_ARRIVAL" };
  }

  if (pickupToDepartureBufferHours < MIN_PICKUP_TO_DEPARTURE_BUFFER_HOURS) {
    return { eligible: false, reason: "INSUFFICIENT_PICKUP_BUFFER" };
  }

  if (turnaroundTimeHours < MIN_TURNAROUND_HOURS) {
    return { eligible: false, reason: "INSUFFICIENT_TURNAROUND_TIME" };
  }

  if (deliveryDeadlineSlackHours < MIN_DEADLINE_SLACK_HOURS) {
    return { eligible: false, reason: "DEADLINE_EXCEEDED" };
  }

  const weightUtilRatio = formatPositiveUtilizationRatio(shipWeightKg, maxWeightKg);
  const volumeUtilRatio = formatPositiveUtilizationRatio(shipVolumeM3, maxVolumeM3);

  const features = {
    weight_utilization_ratio: weightUtilRatio,
    volume_utilization_ratio: volumeUtilRatio,
    turnaround_time_hours: Number(turnaroundTimeHours.toFixed(6)),
    pickup_to_departure_buffer_hours: Number(
      pickupToDepartureBufferHours.toFixed(6)
    ),
    estimated_return_duration_hours: Number(
      estimatedReturnDurationHours.toFixed(6)
    ),
    delivery_deadline_slack_hours: Number(
      deliveryDeadlineSlackHours.toFixed(6)
    ),
    has_vehicle_preference: hasVehiclePreference,
    vehicle_inspection_status: tripRow.vehicle_inspection_status,
  };

  return {
    eligible: true,
    features,
    estimate: {
      estimated_first_trip_arrival_at: new Date(
        estimatedFirstTripArrivalMs
      ).toISOString(),
      estimated_return_departure_at: new Date(
        estimatedReturnDepartureMs
      ).toISOString(),
      estimated_return_arrival_at: new Date(
        estimatedReturnArrivalMs
      ).toISOString(),
      pickup_buffer_assumption_hours: pickupBufferHours,
      pickup_lead_time_hours: Number(pickupLeadTimeHours.toFixed(4)),
    },
  };
}

function buildRecommendationOutput({
  recommendationId,
  status,
  generatedAt,
  rank,
  score,
  modelVersion,
  modelType,
  warnings,
  targetSemantics,
  riskFlagVersion,
  riskFlags,
  riskFlagCount,
  tripRow,
  shipmentRow,
  features,
  estimate,
}) {
  return {
    recommendation_id: recommendationId,
    status,
    generated_at: generatedAt,
    rank,
    rank_scope: "within_model_version",
    opportunity_suitability_score: Number(Number(score).toFixed(4)),
    model_version: modelVersion,
    model_type: modelType || null,
    scoring_semantics: "opportunity_suitability_score",
    dataset_type: "synthetic",
    ...buildV3bResponseFields({
      targetSemantics,
      riskFlagVersion,
      riskFlags,
      riskFlagCount,
    }),
    warnings: warnings || [],
    first_trip_id: tripRow.id,
    shipment_id: shipmentRow.id,
    requester_company_name: shipmentRow.requester_company_name,
    first_trip_origin: tripRow.origin_location,
    first_trip_destination: tripRow.destination_location,
    estimated_return_origin: tripRow.destination_location,
    estimated_return_destination: tripRow.origin_location,
    vehicle: {
      id: tripRow.vehicle_id,
      plate_number: tripRow.vehicle_plate_number,
      vehicle_type: tripRow.vehicle_type,
      max_weight_kg: Number(tripRow.vehicle_max_weight_kg),
      max_volume_m3: Number(tripRow.vehicle_max_volume_m3),
      inspection_status: tripRow.vehicle_inspection_status,
    },
    shipment: {
      id: shipmentRow.id,
      origin_location: shipmentRow.origin_location,
      destination_location: shipmentRow.destination_location,
      cargo_type: shipmentRow.cargo_type,
      weight_kg: Number(shipmentRow.weight_kg),
      volume_m3: Number(shipmentRow.volume_m3),
      required_vehicle_type: shipmentRow.required_vehicle_type,
      pickup_scheduled_at: shipmentRow.pickup_scheduled_at,
      delivery_deadline_at: shipmentRow.delivery_deadline_at,
      status: shipmentRow.status,
    },
    first_trip_schedule: {
      status: tripRow.status,
      planned_departure_at: tripRow.planned_departure_at,
      planned_arrival_at: tripRow.planned_arrival_at,
    },
    estimated_return_schedule: {
      is_estimate: true,
      pickup_scheduled_at: shipmentRow.pickup_scheduled_at,
      estimated_return_departure_at: estimate.estimated_return_departure_at,
      estimated_return_arrival_at: estimate.estimated_return_arrival_at,
      pickup_buffer_assumption_hours: estimate.pickup_buffer_assumption_hours,
      return_duration_proxy_note:
        "Estimasi durasi balik memakai proksi durasi rencana Trip 1 (planned_arrival_at - planned_departure_at), bukan estimasi lalu lintas aktual.",
    },
    features,
  };
}

/**
 * Memindai peluang perjalanan balik (backhaul) milik perusahaan yang login,
 * menghitung 8 fitur, mengirim ke FastAPI sesuai versi model aktif untuk scoring/ranking, dan menyimpan ke ai_recommendations.
 */
export async function scanBackhaulOpportunities(userId, options = {}) {
  let requestedModelSelector;
  try {
    requestedModelSelector = getAiEngineModelVersion(options.modelVersion);
  } catch (error) {
    if (error instanceof AiEngineError) {
      throw new BackhaulOpportunityError(error.message, {
        statusCode: error.statusCode || 500,
        code: error.code,
        details: error.details,
      });
    }
    throw error;
  }

  const company = await resolveVerifiedCompanyForUser(userId);
  const pickupBufferHours = getConfiguredPickupBufferHours();
  const pool = getDatabasePool();

  let targetTripId = null;
  if (options.tripId !== undefined && options.tripId !== null && String(options.tripId).trim() !== "") {
    targetTripId = String(options.tripId).trim();
    assertValidUuid(targetTripId, "tripId");
  }

  // Ambil Trip 1 yang memenuhi syarat pre-arrival V1 milik perusahaan login
  const tripConditions = [
    "t.company_id = $1",
    "t.status IN ('scheduled', 'in_transit')",
    "t.planned_arrival_at > NOW()",
    "t.planned_arrival_at > t.planned_departure_at",
    "t.driver_user_id IS NOT NULL",
    "u.is_active = TRUE",
    "v.status = 'active'",
    "v.inspection_status <> 'not_roadworthy'",
    "v.max_weight_kg > 0",
    "v.max_volume_m3 > 0",
  ];
  const tripParams = [company.id];
  if (targetTripId) {
    // Verifikasi kepemilikan trip bila filter tripId diberikan
    const checkTripRes = await pool.query(
      "SELECT id FROM trips WHERE id = $1 AND company_id = $2 LIMIT 1",
      [targetTripId, company.id]
    );
    if (checkTripRes.rowCount === 0) {
      throw new BackhaulOpportunityError("Trip not found", {
        statusCode: 404,
        code: "TRIP_NOT_FOUND",
      });
    }
    tripParams.push(targetTripId);
    tripConditions.push(`t.id = $${tripParams.length}`);
  }

  const [tripsRes, shipmentsRes] = await Promise.all([
    pool.query(
      `SELECT
         t.*,
         v.plate_number AS vehicle_plate_number,
         v.vehicle_type,
         v.max_weight_kg AS vehicle_max_weight_kg,
         v.max_volume_m3 AS vehicle_max_volume_m3,
         v.allowed_cargo_types AS vehicle_allowed_cargo_types,
         v.status AS vehicle_status,
         v.inspection_status AS vehicle_inspection_status,
         u.is_active AS driver_is_active
       FROM trips t
       INNER JOIN vehicles v ON v.id = t.vehicle_id
       INNER JOIN driver_profiles dp ON dp.user_id = t.driver_user_id AND dp.company_id = t.company_id
       INNER JOIN users u ON u.id = dp.user_id
       WHERE ${tripConditions.join(" AND ")}
       ORDER BY t.planned_arrival_at ASC`,
      tripParams
    ),
    pool.query(
      `SELECT
         sr.*,
         rc.name AS requester_company_name
       FROM shipment_requests sr
       INNER JOIN companies rc ON rc.id = sr.requester_company_id
       WHERE sr.status = 'open'
         AND sr.requester_company_id <> $1
         AND sr.weight_kg > 0
         AND sr.volume_m3 > 0
         AND sr.delivery_deadline_at > sr.pickup_scheduled_at
         AND NOT EXISTS (
           SELECT 1
           FROM bookings b
           WHERE b.shipment_request_id = sr.id
             AND b.status IN ('confirmed', 'in_progress', 'completed')
         )
       ORDER BY sr.pickup_scheduled_at ASC`,
      [company.id]
    ),
  ]);

  const eligiblePairs = [];
  const pairLookup = new Map();

  for (const tripRow of tripsRes.rows) {
    for (const shipmentRow of shipmentsRes.rows) {
      const evaluation = evaluateBackhaulCandidate(
        tripRow,
        shipmentRow,
        pickupBufferHours
      );
      if (!evaluation.eligible) {
        continue;
      }

      const candidateId = `${tripRow.id}::${shipmentRow.id}`;
      const candidateRecord = {
        candidate_id: candidateId,
        tripRow,
        shipmentRow,
        features: evaluation.features,
        estimate: evaluation.estimate,
      };
      eligiblePairs.push(candidateRecord);
      pairLookup.set(candidateId, candidateRecord);
    }
  }

  if (eligiblePairs.length === 0) {
    return {
      ai_available: true,
      ai_status: "no_candidates",
      message:
        "Tidak ditemukan pasangan trip dan shipment open arah balik yang memenuhi syarat kelayakan.",
      model_version: null,
      model_type: null,
      dataset_type: "synthetic",
      scoring_semantics: "opportunity_suitability_score",
      pickup_buffer_assumption_hours: pickupBufferHours,
      eligible_trips_scanned: tripsRes.rowCount,
      eligible_candidates_count: 0,
      recommendations: [],
    };
  }

  // Kirim tepat 8 fitur model + candidate_id ke FastAPI (batching <=100 per request di aiEngineClient)
  const aiPayloadCandidates = eligiblePairs.map((pair) => ({
    candidate_id: pair.candidate_id,
    ...pair.features,
  }));

  let scoringResult;
  try {
    const scoreFn = options.scoreFn || scoreBackhaulOpportunities;
    scoringResult = await scoreFn(aiPayloadCandidates, {
      baseUrl: options.aiEngineUrl,
      modelVersion: requestedModelSelector,
    });
  } catch (error) {
    if (error instanceof AiEngineError) {
      if (error.code === "AI_ENGINE_INVALID_MODEL_VERSION") {
        throw new BackhaulOpportunityError(error.message, {
          statusCode: error.statusCode || 500,
          code: error.code,
          details: error.details,
        });
      }
      return {
        ai_available: false,
        ai_status: "unavailable",
        message:
          "Rekomendasi AI sementara tidak tersedia karena layanan AI Engine tidak dapat dihubungi atau belum siap.",
        ai_error_code: error.code,
        ai_error_status: error.details?.upstreamStatus ?? error.statusCode ?? null,
        ai_error_message: error.message,
        requested_model_selector: requestedModelSelector,
        model_version: null,
        model_type: null,
        dataset_type: "synthetic",
        scoring_semantics: "opportunity_suitability_score",
        pickup_buffer_assumption_hours: pickupBufferHours,
        eligible_trips_scanned: tripsRes.rowCount,
        eligible_candidates_count: eligiblePairs.length,
        recommendations: [],
      };
    }
    throw error;
  }

  // Persist ke tabel ai_recommendations tanpa duplikasi dan tanpa menghidupkan status non-suggested
  const client = await pool.connect();
  const persistedRecommendations = [];

  try {
    await client.query("BEGIN");

    const scannedTripIds = Array.from(
      new Set(eligiblePairs.map((pair) => pair.tripRow.id))
    ).sort();

    // Kunci baris trip pemilik secara terurut untuk serialisasi scan konkuren
    await client.query(
      `SELECT id
       FROM trips
       WHERE id = ANY($1::uuid[]) AND company_id = $2
       ORDER BY id
       FOR UPDATE`,
      [scannedTripIds, company.id]
    );

    for (const scored of scoringResult.candidates) {
      const pair = pairLookup.get(scored.candidate_id);
      if (!pair) continue;

      const { tripRow, shipmentRow, features, estimate } = pair;
      const scoreDecimal = Number(
        scored.opportunity_suitability_score.toFixed(4)
      );
      const predictedAvailableWeightKg = Number(
        Number(tripRow.vehicle_max_weight_kg).toFixed(2)
      );

      // Penjelasan bebas PII yang disimpan ke JSONB
      const explanationJson = {
        recommendation_type: "backhaul",
        scoring_semantics: "opportunity_suitability_score",
        dataset_type: scoringResult.dataset_type || "synthetic",
        model_version: scoringResult.model_version,
        model_type: scoringResult.model_type || null,
        first_trip_id: tripRow.id,
        estimated_return_origin: tripRow.destination_location,
        estimated_return_destination: tripRow.origin_location,
        estimated_first_trip_arrival_at: estimate.estimated_first_trip_arrival_at,
        estimated_return_departure_at: estimate.estimated_return_departure_at,
        estimated_return_arrival_at: estimate.estimated_return_arrival_at,
        pickup_buffer_assumption_hours: estimate.pickup_buffer_assumption_hours,
        return_duration_proxy_note:
          "estimated_return_duration_hours uses Trip 1 planned duration as a pre-arrival proxy.",
        turnaround_time_hours: features.turnaround_time_hours,
        pickup_to_departure_buffer_hours:
          features.pickup_to_departure_buffer_hours,
        estimated_return_duration_hours:
          features.estimated_return_duration_hours,
        delivery_deadline_slack_hours: features.delivery_deadline_slack_hours,
        weight_utilization_ratio: features.weight_utilization_ratio,
        volume_utilization_ratio: features.volume_utilization_ratio,
        has_vehicle_preference: features.has_vehicle_preference,
        vehicle_inspection_status: features.vehicle_inspection_status,
        warnings: scored.warnings || [],
        ...buildV3bResponseFields({
          targetSemantics: scoringResult.target_semantics,
          riskFlagVersion: scoringResult.risk_flag_version,
          riskFlags: scored.risk_flags,
          riskFlagCount: scored.risk_flag_count,
        }),
      };

      const existingRes = await client.query(
        `SELECT id, status, generated_at
         FROM ai_recommendations
         WHERE trip_id = $1 AND shipment_request_id = $2
         ORDER BY generated_at DESC
         FOR UPDATE`,
        [tripRow.id, shipmentRow.id]
      );

      const latestExisting = existingRes.rows[0] || null;
      let savedRow;

      if (latestExisting) {
        if (
          latestExisting.status === "dismissed" ||
          latestExisting.status === "accepted" ||
          latestExisting.status === "expired"
        ) {
          // Jangan menghidupkan kembali atau menimpa rekomendasi yang sudah ditindaklanjuti
          continue;
        }

        // Perbarui skor & penjelasan untuk status 'suggested' (atau 'viewed' sambil menjaga statusnya)
        const updateRes = await client.query(
          `UPDATE ai_recommendations
           SET
             recommendation_score = $1,
             predicted_available_weight_kg = $2,
             model_version = $3,
             explanation = $4::jsonb,
             generated_at = NOW()
           WHERE id = $5
           RETURNING id, status, generated_at`,
          [
            scoreDecimal,
            predictedAvailableWeightKg,
            scoringResult.model_version,
            JSON.stringify(explanationJson),
            latestExisting.id,
          ]
        );
        savedRow = updateRes.rows[0];
      } else {
        const insertRes = await client.query(
          `INSERT INTO ai_recommendations (
             trip_id,
             shipment_request_id,
             recommendation_score,
             predicted_available_weight_kg,
             model_version,
             explanation,
             status
           )
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'suggested')
           RETURNING id, status, generated_at`,
          [
            tripRow.id,
            shipmentRow.id,
            scoreDecimal,
            predictedAvailableWeightKg,
            scoringResult.model_version,
            JSON.stringify(explanationJson),
          ]
        );
        savedRow = insertRes.rows[0];
      }

      persistedRecommendations.push(
        buildRecommendationOutput({
          recommendationId: savedRow.id,
          status: savedRow.status,
          generatedAt: savedRow.generated_at,
          rank: persistedRecommendations.length + 1,
          score: scoreDecimal,
          modelVersion: scoringResult.model_version,
          modelType: scoringResult.model_type || null,
          warnings: scored.warnings || [],
          targetSemantics: scoringResult.target_semantics,
          riskFlagVersion: scoringResult.risk_flag_version,
          riskFlags: scored.risk_flags,
          riskFlagCount: scored.risk_flag_count,
          tripRow,
          shipmentRow,
          features,
          estimate,
        })
      );
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  return {
    ai_available: true,
    ai_status: "scored",
    message: "Pemindaian peluang backhaul selesai.",
    model_version: scoringResult.model_version,
    model_type: scoringResult.model_type,
    dataset_type: scoringResult.dataset_type,
    scoring_semantics: scoringResult.scoring_semantics,
    ...(scoringResult.target_semantics
      ? { target_semantics: scoringResult.target_semantics }
      : {}),
    ...(scoringResult.risk_flag_version
      ? { risk_flag_version: scoringResult.risk_flag_version }
      : {}),
    pickup_buffer_assumption_hours: pickupBufferHours,
    eligible_trips_scanned: tripsRes.rowCount,
    eligible_candidates_count: eligiblePairs.length,
    warnings: scoringResult.warnings || [],
    recommendations: persistedRecommendations,
  };
}

function compareModelVersionsDesc(versionA, versionB) {
  const partsA = String(versionA || "")
    .split(".")
    .map((p) => Number.parseInt(p, 10));
  const partsB = String(versionB || "")
    .split(".")
    .map((p) => Number.parseInt(p, 10));
  const maxLen = Math.max(partsA.length, partsB.length);

  for (let i = 0; i < maxLen; i += 1) {
    const a = Number.isFinite(partsA[i]) ? partsA[i] : -1;
    const b = Number.isFinite(partsB[i]) ? partsB[i] : -1;
    if (b !== a) {
      return b - a;
    }
  }

  return String(versionB || "").localeCompare(String(versionA || ""));
}

export function serializeStoredRecommendationRow(
  row,
  rankWithinVersion,
  pickupBufferHours
) {
  const expl = parseExplanationJson(row.explanation);
  return {
    recommendation_id: row.recommendation_id,
    status: row.recommendation_status,
    generated_at: row.generated_at,
    rank: rankWithinVersion,
    rank_scope: "within_model_version",
    opportunity_suitability_score: Number(row.recommendation_score),
    predicted_available_weight_kg:
      row.predicted_available_weight_kg !== null
        ? Number(row.predicted_available_weight_kg)
        : Number(row.vehicle_max_weight_kg),
    model_version: row.model_version,
    model_type: expl.model_type || null,
    scoring_semantics:
      expl.scoring_semantics || "opportunity_suitability_score",
    dataset_type: expl.dataset_type || "synthetic",
    ...buildV3bResponseFields({
      targetSemantics: expl.target_semantics,
      riskFlagVersion: expl.risk_flag_version,
      riskFlags: expl.risk_flags,
      riskFlagCount: expl.risk_flag_count,
    }),
    warnings: Array.isArray(expl.warnings) ? expl.warnings : [],
    first_trip_id: row.trip_id,
    shipment_id: row.shipment_request_id,
    requester_company_name: row.requester_company_name,
    first_trip_origin: row.first_trip_origin,
    first_trip_destination: row.first_trip_destination,
    estimated_return_origin:
      expl.estimated_return_origin || row.first_trip_destination,
    estimated_return_destination:
      expl.estimated_return_destination || row.first_trip_origin,
    vehicle: {
      id: row.vehicle_id,
      plate_number: row.vehicle_plate_number,
      vehicle_type: row.vehicle_type,
      max_weight_kg: Number(row.vehicle_max_weight_kg),
      max_volume_m3: Number(row.vehicle_max_volume_m3),
      inspection_status: row.vehicle_inspection_status,
    },
    shipment: {
      id: row.shipment_request_id,
      origin_location: row.shipment_origin,
      destination_location: row.shipment_destination,
      cargo_type: row.shipment_cargo_type,
      weight_kg: Number(row.shipment_weight_kg),
      volume_m3: Number(row.shipment_volume_m3),
      required_vehicle_type: row.shipment_required_vehicle_type,
      pickup_scheduled_at: row.pickup_scheduled_at,
      delivery_deadline_at: row.delivery_deadline_at,
      status: row.shipment_status,
    },
    first_trip_schedule: {
      status: row.first_trip_status,
      planned_departure_at: row.first_trip_planned_departure_at,
      planned_arrival_at: row.first_trip_planned_arrival_at,
    },
    estimated_return_schedule: {
      is_estimate: true,
      pickup_scheduled_at: row.pickup_scheduled_at,
      estimated_return_departure_at: expl.estimated_return_departure_at || null,
      estimated_return_arrival_at: expl.estimated_return_arrival_at || null,
      pickup_buffer_assumption_hours:
        expl.pickup_buffer_assumption_hours ?? pickupBufferHours,
    },
    explanation: expl,
  };
}

/**
 * Mengambil rekomendasi backhaul tersimpan milik perusahaan yang login.
 * Jika hasil berisi lebih dari satu model_version tanpa filter modelVersion,
 * skor mentah antar-versi TIDAK dibandingkan secara global; ranking dipisahkan per model_version.
 */
export async function listCompanyBackhaulRecommendations(
  userId,
  filters = {}
) {
  const company = await resolveVerifiedCompanyForUser(userId);
  const pool = getDatabasePool();
  const pickupBufferHours = getConfiguredPickupBufferHours();

  const conditions = ["t.company_id = $1"];
  const params = [company.id];

  if (typeof filters.status === "string" && filters.status.trim().length > 0) {
    const statusFilter = filters.status.trim();
    if (!ALLOWED_RECOMMENDATION_STATUSES.includes(statusFilter)) {
      throw new BackhaulOpportunityError("Invalid recommendation status filter", {
        statusCode: 400,
        code: "INVALID_RECOMMENDATION_STATUS",
      });
    }
    params.push(statusFilter);
    conditions.push(`ar.status = $${params.length}`);
  }

  if (typeof filters.tripId === "string" && filters.tripId.trim().length > 0) {
    const tripIdFilter = filters.tripId.trim();
    assertValidUuid(tripIdFilter, "tripId");
    params.push(tripIdFilter);
    conditions.push(`ar.trip_id = $${params.length}`);
  }

  let appliedModelVersionFilter = null;
  if (
    typeof filters.modelVersion === "string" &&
    filters.modelVersion.trim().length > 0
  ) {
    appliedModelVersionFilter = filters.modelVersion.trim();
    if (appliedModelVersionFilter.length > 50) {
      throw new BackhaulOpportunityError("Invalid modelVersion filter", {
        statusCode: 400,
        code: "INVALID_MODEL_VERSION_FILTER",
      });
    }
    params.push(appliedModelVersionFilter);
    conditions.push(`ar.model_version = $${params.length}`);
  }

  const res = await pool.query(
    `SELECT
       ar.id AS recommendation_id,
       ar.trip_id,
       ar.shipment_request_id,
       ar.recommendation_score,
       ar.predicted_available_weight_kg,
       ar.model_version,
       ar.explanation,
       ar.status AS recommendation_status,
       ar.generated_at,
       t.origin_location AS first_trip_origin,
       t.destination_location AS first_trip_destination,
       t.status AS first_trip_status,
       t.planned_departure_at AS first_trip_planned_departure_at,
       t.planned_arrival_at AS first_trip_planned_arrival_at,
       v.id AS vehicle_id,
       v.plate_number AS vehicle_plate_number,
       v.vehicle_type,
       v.max_weight_kg AS vehicle_max_weight_kg,
       v.max_volume_m3 AS vehicle_max_volume_m3,
       v.inspection_status AS vehicle_inspection_status,
       sr.origin_location AS shipment_origin,
       sr.destination_location AS shipment_destination,
       sr.cargo_type AS shipment_cargo_type,
       sr.weight_kg AS shipment_weight_kg,
       sr.volume_m3 AS shipment_volume_m3,
       sr.required_vehicle_type AS shipment_required_vehicle_type,
       sr.pickup_scheduled_at,
       sr.delivery_deadline_at,
       sr.status AS shipment_status,
       rc.name AS requester_company_name
     FROM ai_recommendations ar
     INNER JOIN trips t ON t.id = ar.trip_id
     INNER JOIN vehicles v ON v.id = t.vehicle_id
     INNER JOIN shipment_requests sr ON sr.id = ar.shipment_request_id
     INNER JOIN companies rc ON rc.id = sr.requester_company_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY ar.recommendation_score DESC, ar.generated_at DESC`,
    params
  );

  // Kelompokkan baris per model_version (urutan dalam tiap grup tetap recommendation_score DESC)
  const groupedByVersion = new Map();
  for (const row of res.rows) {
    const ver = row.model_version;
    if (!groupedByVersion.has(ver)) {
      groupedByVersion.set(ver, []);
    }
    groupedByVersion.get(ver).push(row);
  }

  const sortedVersionKeys = Array.from(groupedByVersion.keys()).sort(
    compareModelVersionsDesc
  );

  const recommendationsByModelVersion = sortedVersionKeys.map((ver) => {
    const versionRows = groupedByVersion.get(ver);
    const serialized = versionRows.map((row, idx) =>
      serializeStoredRecommendationRow(row, idx + 1, pickupBufferHours)
    );
    const firstModelType = serialized.find((r) => r.model_type)?.model_type || null;
    const firstTargetSemantics =
      serialized.find((r) => r.target_semantics)?.target_semantics || null;
    const firstRiskFlagVersion =
      serialized.find((r) => r.risk_flag_version)?.risk_flag_version || null;
    return {
      model_version: ver,
      model_type: firstModelType,
      ...(firstTargetSemantics ? { target_semantics: firstTargetSemantics } : {}),
      ...(firstRiskFlagVersion ? { risk_flag_version: firstRiskFlagVersion } : {}),
      count: serialized.length,
      recommendations: serialized,
    };
  });

  const recommendations = recommendationsByModelVersion.flatMap(
    (group) => group.recommendations
  );
  const hasMultipleVersions = sortedVersionKeys.length > 1;

  return {
    company: {
      id: company.id,
      name: company.name,
      verification_status: company.verification_status,
    },
    ranking_mode: hasMultipleVersions
      ? "separated_by_model_version"
      : "single_model_version",
    cross_version_score_comparison_blocked: hasMultipleVersions,
    applied_model_version_filter: appliedModelVersionFilter,
    model_versions_present: sortedVersionKeys,
    recommendations_by_model_version: recommendationsByModelVersion,
    recommendations,
  };
}

/**
 * Memperbarui status rekomendasi milik perusahaan secara eksplisit ('viewed', 'accepted', 'dismissed').
 */
export async function updateBackhaulRecommendationStatus(
  userId,
  recommendationId,
  nextStatus,
  options = {}
) {
  assertValidUuid(recommendationId, "recommendation ID");
  if (!["viewed", "accepted", "dismissed"].includes(nextStatus)) {
    throw new BackhaulOpportunityError(
      "Status transition target must be one of: viewed, accepted, dismissed",
      {
        statusCode: 400,
        code: "INVALID_RECOMMENDATION_STATUS",
      }
    );
  }

  const insertNotificationsFn =
    options.insertCompanyNotifications || insertCompanyNotifications;
  const company = await resolveVerifiedCompanyForUser(userId);
  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existingRes = await client.query(
      `SELECT
         ar.id,
         ar.status,
         ar.trip_id,
         ar.shipment_request_id,
         t.company_id AS provider_company_id,
         pc.name AS provider_company_name,
         sr.requester_company_id,
         sr.status AS shipment_status
       FROM ai_recommendations ar
       INNER JOIN trips t ON t.id = ar.trip_id
       INNER JOIN companies pc ON pc.id = t.company_id
       INNER JOIN shipment_requests sr ON sr.id = ar.shipment_request_id
       WHERE ar.id = $1 AND t.company_id = $2
       FOR UPDATE OF ar`,
      [recommendationId, company.id]
    );

    if (existingRes.rowCount === 0) {
      throw new BackhaulOpportunityError("Recommendation not found", {
        statusCode: 404,
        code: "RECOMMENDATION_NOT_FOUND",
      });
    }

    const existing = existingRes.rows[0];
    const currentStatus = existing.status;
    if (currentStatus === "expired" || currentStatus === "dismissed") {
      throw new BackhaulOpportunityError(
        `Recommendation with status '${currentStatus}' cannot be changed`,
        {
          statusCode: 409,
          code: "RECOMMENDATION_STATUS_LOCKED",
        }
      );
    }

    const updateRes = await client.query(
      `UPDATE ai_recommendations
       SET status = $1
       WHERE id = $2
       RETURNING id, trip_id, shipment_request_id, recommendation_score, model_version, status, generated_at`,
      [nextStatus, recommendationId]
    );

    const isNewAcceptance =
      nextStatus === "accepted" &&
      (currentStatus === "suggested" || currentStatus === "viewed") &&
      existing.shipment_status === "open" &&
      existing.requester_company_id !== existing.provider_company_id;

    if (isNewAcceptance) {
      await insertNotificationsFn(client, existing.requester_company_id, {
        notificationType: "ai_backhaul_interest",
        title: "Ada Perusahaan Berminat dengan Shipment Anda",
        message: `${existing.provider_company_name} tertarik dengan permintaan pengiriman Anda melalui AI Backhaul.`,
        metadata: {
          recommendation_id: existing.id,
          shipment_request_id: existing.shipment_request_id,
          trip_id: existing.trip_id,
          provider_company_id: existing.provider_company_id,
        },
      });
    }

    await client.query("COMMIT");

    const updated = updateRes.rows[0];
    return {
      recommendation: {
        ...updated,
        recommendation_score: Number(updated.recommendation_score),
      },
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
