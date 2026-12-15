import { authFetch, type AuthApiResult } from "@/lib/api/auth";
import type { ShipmentStatus } from "@/lib/api/shipments";
import type { TripStatus } from "@/lib/api/trips";
import type { VehicleInspectionStatus } from "@/lib/api/vehicles";

export type BackhaulRecommendationStatus =
  | "suggested"
  | "viewed"
  | "accepted"
  | "dismissed"
  | "expired";

export type AllowedBackhaulStatusTransition = "viewed" | "accepted" | "dismissed";

export type OperationalRiskSeverity =
  | "low"
  | "medium"
  | "high"
  | "critical"
  | (string & {});

export interface OperationalRiskFlag {
  code: string;
  severity: OperationalRiskSeverity;
  title: string;
  description: string;
  evidence: Record<string, unknown>;
  threshold: Record<string, unknown>;
  flag_version: string;
}

export interface BackhaulVehicleInfo {
  id: string;
  plate_number: string;
  vehicle_type: string;
  max_weight_kg: number;
  max_volume_m3: number;
  inspection_status: VehicleInspectionStatus;
}

export interface BackhaulShipmentInfo {
  id: string;
  origin_location: string;
  destination_location: string;
  cargo_type: string;
  weight_kg: number;
  volume_m3: number;
  required_vehicle_type: string | null;
  pickup_scheduled_at: string;
  delivery_deadline_at: string;
  status: ShipmentStatus;
}

export interface BackhaulFirstTripSchedule {
  status: TripStatus;
  planned_departure_at: string;
  planned_arrival_at: string;
}

export interface BackhaulEstimatedReturnSchedule {
  is_estimate: boolean;
  pickup_scheduled_at: string;
  estimated_return_departure_at: string | null;
  estimated_return_arrival_at: string | null;
  pickup_buffer_assumption_hours: number;
  return_duration_proxy_note?: string;
}

export interface BackhaulFeaturesSnapshot {
  weight_utilization_ratio?: number;
  volume_utilization_ratio?: number;
  turnaround_time_hours?: number;
  pickup_to_departure_buffer_hours?: number;
  estimated_return_duration_hours?: number;
  delivery_deadline_slack_hours?: number;
  has_vehicle_preference?: number;
  vehicle_inspection_status?: string;
}

export interface BackhaulExplanation extends BackhaulFeaturesSnapshot {
  recommendation_type?: string;
  scoring_semantics?: string;
  dataset_type?: string;
  model_version?: string;
  model_type?: string | null;
  first_trip_id?: string;
  estimated_return_origin?: string;
  estimated_return_destination?: string;
  estimated_first_trip_arrival_at?: string;
  estimated_return_departure_at?: string;
  estimated_return_arrival_at?: string;
  pickup_buffer_assumption_hours?: number;
  return_duration_proxy_note?: string;
  warnings?: string[];
  target_semantics?: string;
  risk_flag_version?: string;
  risk_flag_count?: number;
  risk_flags?: OperationalRiskFlag[];
}

export interface BackhaulRecommendationItem {
  recommendation_id: string;
  status: BackhaulRecommendationStatus;
  generated_at: string;
  rank: number;
  rank_scope: string;
  opportunity_suitability_score: number;
  predicted_available_weight_kg?: number;
  model_version: string;
  model_type: string | null;
  scoring_semantics: string;
  dataset_type: string;
  target_semantics?: string;
  risk_flag_version?: string;
  risk_flag_count?: number;
  risk_flags?: OperationalRiskFlag[];
  warnings: string[];
  first_trip_id: string;
  shipment_id: string;
  requester_company_name: string;
  first_trip_origin: string;
  first_trip_destination: string;
  estimated_return_origin: string;
  estimated_return_destination: string;
  vehicle: BackhaulVehicleInfo;
  shipment: BackhaulShipmentInfo;
  first_trip_schedule: BackhaulFirstTripSchedule;
  estimated_return_schedule: BackhaulEstimatedReturnSchedule;
  features?: BackhaulFeaturesSnapshot;
  explanation?: BackhaulExplanation;
}

export interface BackhaulModelVersionGroup {
  model_version: string;
  model_type: string | null;
  target_semantics?: string;
  risk_flag_version?: string;
  count: number;
  recommendations: BackhaulRecommendationItem[];
}

export type BackhaulRankingMode =
  | "single_model_version"
  | "separated_by_model_version";

export interface BackhaulListData {
  company: {
    id: string;
    name: string;
    verification_status: string;
  };
  ranking_mode: BackhaulRankingMode;
  cross_version_score_comparison_blocked: boolean;
  applied_model_version_filter: string | null;
  model_versions_present: string[];
  recommendations_by_model_version: BackhaulModelVersionGroup[];
  recommendations: BackhaulRecommendationItem[];
}

export type BackhaulScanAiStatus = "scored" | "no_candidates" | "unavailable";

export interface BackhaulScanData {
  ai_available: boolean;
  ai_status: BackhaulScanAiStatus;
  message: string;
  ai_error_code?: string;
  ai_error_status?: number | null;
  ai_error_message?: string;
  requested_model_selector?: string;
  model_version: string | null;
  model_type: string | null;
  dataset_type: string;
  scoring_semantics: string;
  target_semantics?: string;
  risk_flag_version?: string;
  pickup_buffer_assumption_hours: number;
  eligible_trips_scanned: number;
  eligible_candidates_count: number;
  warnings?: string[];
  recommendations: BackhaulRecommendationItem[];
}

export interface BackhaulStatusUpdateData {
  recommendation: {
    id: string;
    trip_id: string;
    shipment_request_id: string;
    recommendation_score: number;
    model_version: string;
    status: BackhaulRecommendationStatus;
    generated_at: string;
  };
}

export type BackhaulApiErrorResult = Extract<AuthApiResult<never>, { ok: false }>;

const BACKHAUL_SCAN_TIMEOUT_MS = 125000;

export function scanBackhaulOpportunities(
  options: { tripId?: string; signal?: AbortSignal } = {}
): Promise<AuthApiResult<BackhaulScanData>> {
  const body =
    options.tripId && options.tripId.trim().length > 0
      ? { tripId: options.tripId.trim() }
      : {};

  return authFetch<BackhaulScanData>("/api/ai/opportunities/backhaul/scan", {
    method: "POST",
    body,
    signal: options.signal,
    timeoutMs: BACKHAUL_SCAN_TIMEOUT_MS,
  });
}

export function fetchBackhaulRecommendations(
  filters: {
    status?: string;
    tripId?: string;
    modelVersion?: string;
  } = {},
  signal?: AbortSignal
): Promise<AuthApiResult<BackhaulListData>> {
  const params = new URLSearchParams();
  if (filters.status?.trim()) params.set("status", filters.status.trim());
  if (filters.tripId?.trim()) params.set("tripId", filters.tripId.trim());
  if (filters.modelVersion?.trim()) {
    params.set("modelVersion", filters.modelVersion.trim());
  }

  const query = params.toString();
  const path = query
    ? `/api/ai/opportunities/backhaul?${query}`
    : "/api/ai/opportunities/backhaul";

  return authFetch<BackhaulListData>(path, { method: "GET", signal });
}

export function updateBackhaulRecommendationStatus(
  recommendationId: string,
  status: AllowedBackhaulStatusTransition
): Promise<AuthApiResult<BackhaulStatusUpdateData>> {
  return authFetch<BackhaulStatusUpdateData>(
    `/api/ai/opportunities/backhaul/${recommendationId}/status`,
    {
      method: "PATCH",
      body: { status },
    }
  );
}

export function formatBackhaulDateTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function formatNormalizedScore(score?: number | null): string {
  if (typeof score !== "number" || !Number.isFinite(score)) return "-";
  return `${score.toFixed(4)} / 1.0000`;
}

export function formatHoursValue(hours?: number | null): string {
  if (typeof hours !== "number" || !Number.isFinite(hours)) return "-";
  return `${hours.toFixed(1)} jam`;
}

export function getTurnaroundHours(
  rec: BackhaulRecommendationItem
): number | null {
  const fromExplanation = rec.explanation?.turnaround_time_hours;
  if (typeof fromExplanation === "number" && Number.isFinite(fromExplanation)) {
    return fromExplanation;
  }
  const fromFeatures = rec.features?.turnaround_time_hours;
  if (typeof fromFeatures === "number" && Number.isFinite(fromFeatures)) {
    return fromFeatures;
  }

  const arrivalMs = Date.parse(rec.first_trip_schedule?.planned_arrival_at || "");
  const pickupMs = Date.parse(rec.shipment?.pickup_scheduled_at || "");
  if (Number.isFinite(arrivalMs) && Number.isFinite(pickupMs)) {
    return Number(((pickupMs - arrivalMs) / 3600000).toFixed(2));
  }
  return null;
}

export function getDeadlineSlackHours(
  rec: BackhaulRecommendationItem
): number | null {
  const fromExplanation = rec.explanation?.delivery_deadline_slack_hours;
  if (typeof fromExplanation === "number" && Number.isFinite(fromExplanation)) {
    return fromExplanation;
  }
  const fromFeatures = rec.features?.delivery_deadline_slack_hours;
  if (typeof fromFeatures === "number" && Number.isFinite(fromFeatures)) {
    return fromFeatures;
  }

  const estArrMs = Date.parse(
    rec.estimated_return_schedule?.estimated_return_arrival_at || ""
  );
  const deadlineMs = Date.parse(rec.shipment?.delivery_deadline_at || "");
  if (Number.isFinite(estArrMs) && Number.isFinite(deadlineMs)) {
    return Number(((deadlineMs - estArrMs) / 3600000).toFixed(2));
  }
  return null;
}

export function getReturnDurationHours(
  rec: BackhaulRecommendationItem
): number | null {
  const fromExplanation = rec.explanation?.estimated_return_duration_hours;
  if (typeof fromExplanation === "number" && Number.isFinite(fromExplanation)) {
    return fromExplanation;
  }
  const fromFeatures = rec.features?.estimated_return_duration_hours;
  if (typeof fromFeatures === "number" && Number.isFinite(fromFeatures)) {
    return fromFeatures;
  }
  return null;
}

export function hasEvaluatedRiskFlags(
  rec: Pick<BackhaulRecommendationItem, "risk_flags">
): rec is { risk_flags: OperationalRiskFlag[] } {
  return Array.isArray(rec.risk_flags);
}
