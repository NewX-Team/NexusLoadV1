import { authFetch, type AuthApiResult } from "@/lib/api/auth";

export type VehicleOperationalStatus =
  | "active"
  | "in_maintenance"
  | "inactive"
  | "retired";

export type VehicleInspectionStatus =
  | "unknown"
  | "fit"
  | "needs_attention"
  | "not_roadworthy";

export type OfficialVehicleInspectionResult =
  | "fit"
  | "needs_attention"
  | "not_roadworthy";

export interface VehicleInspectionRecord {
  id: string;
  vehicle_id: string;
  inspected_by: string;
  inspected_by_username: string | null;
  inspection_date: string;
  condition_status: VehicleInspectionStatus;
  findings: string | null;
  recommended_action: string | null;
  next_inspection_date: string | null;
  created_at: string;
}

export interface VehicleRecord {
  id: string;
  company_id: string;
  plate_number: string;
  vehicle_type: string;
  max_weight_kg: number;
  max_volume_m3: number;
  allowed_cargo_types: string[];
  status: VehicleOperationalStatus;
  inspection_status: VehicleInspectionStatus;
  created_at: string;
  updated_at: string;
}

export interface VehicleSummary {
  total: number;
  active: number;
  in_maintenance: number;
  inactive: number;
  retired: number;
}

export interface VehiclesListData {
  company: {
    id: string;
    name: string;
    verification_status: string;
  };
  summary: VehicleSummary;
  vehicles: VehicleRecord[];
}

export interface CreateVehiclePayload {
  plate_number: string;
  vehicle_type: string;
  max_weight_kg: number;
  max_volume_m3: number;
  allowed_cargo_types: string[];
}

export type UpdateVehiclePayload = Partial<CreateVehiclePayload>;

export function fetchVehicles(
  filters: {
    search?: string;
    status?: string;
    vehicle_type?: string;
  } = {},
  signal?: AbortSignal
): Promise<AuthApiResult<VehiclesListData>> {
  const params = new URLSearchParams();
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.status?.trim()) params.set("status", filters.status.trim());
  if (filters.vehicle_type?.trim()) {
    params.set("vehicle_type", filters.vehicle_type.trim());
  }

  const query = params.toString();
  const path = query ? `/api/vehicles?${query}` : "/api/vehicles";

  return authFetch<VehiclesListData>(path, {
    method: "GET",
    signal,
  });
}

export function fetchVehicleById(
  id: string,
  signal?: AbortSignal
): Promise<
  AuthApiResult<{
    vehicle: VehicleRecord;
    inspections?: VehicleInspectionRecord[];
  }>
> {
  return authFetch<{
    vehicle: VehicleRecord;
    inspections?: VehicleInspectionRecord[];
  }>(`/api/vehicles/${id}`, {
    method: "GET",
    signal,
  });
}

export function createVehicle(
  payload: CreateVehiclePayload
): Promise<AuthApiResult<{ vehicle: VehicleRecord }>> {
  return authFetch<{ vehicle: VehicleRecord }>("/api/vehicles", {
    method: "POST",
    body: payload,
  });
}

export function updateVehicle(
  id: string,
  payload: UpdateVehiclePayload
): Promise<AuthApiResult<{ vehicle: VehicleRecord }>> {
  return authFetch<{ vehicle: VehicleRecord }>(`/api/vehicles/${id}`, {
    method: "PATCH",
    body: payload,
  });
}

export function updateVehicleStatus(
  id: string,
  status: VehicleOperationalStatus
): Promise<AuthApiResult<{ vehicle: VehicleRecord }>> {
  return authFetch<{ vehicle: VehicleRecord }>(`/api/vehicles/${id}/status`, {
    method: "PATCH",
    body: { status },
  });
}
