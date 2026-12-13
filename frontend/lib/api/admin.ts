import { authFetch, type AuthApiResult } from "@/lib/api/auth";
import { getBackendBaseUrl } from "@/lib/api/health";
import type {
  OfficialVehicleInspectionResult,
  VehicleInspectionRecord,
  VehicleInspectionStatus,
  VehicleOperationalStatus,
  VehicleRecord,
} from "@/lib/api/vehicles";

export interface AdminCompanySummary {
  total: number;
  pending: number;
  under_review: number;
  verified: number;
  rejected: number;
  suspended: number;
}

export interface AdminCompanyListItem {
  id: string;
  name: string;
  description: string | null;
  industry_category: string;
  contact_email: string | null;
  contact_phone: string | null;
  address: string;
  verification_status: string;
  created_at: string;
  updated_at: string;
  owner_username: string | null;
  owner_email: string | null;
  documents_count: number;
  pending_documents_count: number;
}

export interface AdminCompanyDocument {
  id: string;
  company_id: string;
  document_type: string;
  review_status: "pending" | "approved" | "rejected";
  uploaded_by: string;
  uploaded_by_username: string | null;
  reviewed_by: string | null;
  reviewed_by_username: string | null;
  review_note: string | null;
  uploaded_at: string;
  reviewed_at: string | null;
  download_url: string;
}

export interface AdminVehicleLatestInspection {
  id: string;
  inspection_date: string;
  condition_status: VehicleInspectionStatus;
  findings: string | null;
  recommended_action: string | null;
  next_inspection_date: string | null;
  inspected_by_username: string | null;
  created_at: string;
}

export interface AdminCompanyVehicle extends VehicleRecord {
  status: VehicleOperationalStatus;
  inspections_count: number;
  latest_inspection: AdminVehicleLatestInspection | null;
}

export interface AdminCompanyDetailData {
  company: {
    id: string;
    name: string;
    description: string | null;
    industry_category: string;
    contact_email: string | null;
    contact_phone: string | null;
    address: string;
    verification_status: string;
    created_at: string;
    updated_at: string;
    owner_user_id: string | null;
    owner_username: string | null;
    owner_email: string | null;
  };
  documents: AdminCompanyDocument[];
  vehicles: AdminCompanyVehicle[];
}

export interface AdminVehicleInspectionsData {
  vehicle: VehicleRecord & { company_name?: string };
  inspections: VehicleInspectionRecord[];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeOptionalString(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  return value;
}

function normalizeLatestInspection(
  raw: unknown
): { ok: true; value: AdminVehicleLatestInspection | null } | { ok: false } {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }

  if (!isPlainRecord(raw)) {
    return { ok: false };
  }

  if (
    typeof raw.id !== "string" ||
    typeof raw.inspection_date !== "string" ||
    typeof raw.condition_status !== "string"
  ) {
    return { ok: false };
  }

  const findings = normalizeOptionalString(raw.findings);
  const recommendedAction = normalizeOptionalString(raw.recommended_action);
  const nextInspectionDate = normalizeOptionalString(raw.next_inspection_date);
  const inspectedByUsername = normalizeOptionalString(raw.inspected_by_username);

  if (
    findings === undefined ||
    recommendedAction === undefined ||
    nextInspectionDate === undefined ||
    inspectedByUsername === undefined
  ) {
    return { ok: false };
  }

  return {
    ok: true,
    value: {
      id: raw.id,
      inspection_date: raw.inspection_date,
      condition_status: raw.condition_status as VehicleInspectionStatus,
      findings,
      recommended_action: recommendedAction,
      next_inspection_date: nextInspectionDate,
      inspected_by_username: inspectedByUsername,
      created_at:
        typeof raw.created_at === "string"
          ? raw.created_at
          : raw.inspection_date,
    },
  };
}

function normalizeAdminCompanyVehicle(
  raw: unknown
): { ok: true; value: AdminCompanyVehicle } | { ok: false } {
  if (!isPlainRecord(raw)) {
    return { ok: false };
  }

  if (
    typeof raw.id !== "string" ||
    !raw.id ||
    typeof raw.plate_number !== "string" ||
    !raw.plate_number ||
    typeof raw.vehicle_type !== "string" ||
    !raw.vehicle_type ||
    typeof raw.status !== "string" ||
    !raw.status ||
    typeof raw.inspection_status !== "string" ||
    !raw.inspection_status
  ) {
    return { ok: false };
  }

  const normalizedLatest = normalizeLatestInspection(raw.latest_inspection);
  if (!normalizedLatest.ok) {
    return { ok: false };
  }

  let inspectionsCount = normalizedLatest.value ? 1 : 0;
  if (raw.inspections_count !== undefined && raw.inspections_count !== null) {
    const parsedCount = Number(raw.inspections_count);
    if (!Number.isFinite(parsedCount) || parsedCount < 0) {
      return { ok: false };
    }
    inspectionsCount = Math.trunc(parsedCount);
  }

  const maxWeightKg = Number(raw.max_weight_kg);
  const maxVolumeM3 = Number(raw.max_volume_m3);
  if (!Number.isFinite(maxWeightKg) || !Number.isFinite(maxVolumeM3)) {
    return { ok: false };
  }

  return {
    ok: true,
    value: {
      id: raw.id,
      company_id: typeof raw.company_id === "string" ? raw.company_id : "",
      plate_number: raw.plate_number,
      vehicle_type: raw.vehicle_type,
      max_weight_kg: maxWeightKg,
      max_volume_m3: maxVolumeM3,
      allowed_cargo_types: Array.isArray(raw.allowed_cargo_types)
        ? raw.allowed_cargo_types.filter(
            (item): item is string => typeof item === "string"
          )
        : [],
      status: raw.status as VehicleOperationalStatus,
      inspection_status: raw.inspection_status as VehicleInspectionStatus,
      created_at: typeof raw.created_at === "string" ? raw.created_at : "",
      updated_at: typeof raw.updated_at === "string" ? raw.updated_at : "",
      inspections_count: inspectionsCount,
      latest_inspection: normalizedLatest.value,
    },
  };
}

export function normalizeAdminCompanyDetailData(
  raw: unknown
): { ok: true; data: AdminCompanyDetailData } | { ok: false; message: string } {
  if (!isPlainRecord(raw)) {
    return {
      ok: false,
      message:
        "Respons detail perusahaan tidak valid: payload bukan objek JSON.",
    };
  }

  if (
    !isPlainRecord(raw.company) ||
    typeof raw.company.id !== "string" ||
    typeof raw.company.name !== "string"
  ) {
    return {
      ok: false,
      message:
        "Respons detail perusahaan tidak valid: data profil perusahaan tidak lengkap.",
    };
  }

  if (!Array.isArray(raw.documents)) {
    return {
      ok: false,
      message:
        "Respons detail perusahaan tidak valid: daftar dokumen legalitas (`documents`) tidak tersedia.",
    };
  }

  if (!Array.isArray(raw.vehicles)) {
    return {
      ok: false,
      message:
        "Respons detail perusahaan tidak valid: daftar kendaraan (`vehicles`) tidak tersedia. Pastikan backend Express menjalankan versi terbaru.",
    };
  }

  const normalizedVehicles: AdminCompanyVehicle[] = [];
  for (const item of raw.vehicles) {
    const normalized = normalizeAdminCompanyVehicle(item);
    if (!normalized.ok) {
      return {
        ok: false,
        message:
          "Respons detail perusahaan tidak valid: format data kendaraan atau inspeksi tidak sesuai kontrak.",
      };
    }
    normalizedVehicles.push(normalized.value);
  }

  return {
    ok: true,
    data: {
      company: raw.company as AdminCompanyDetailData["company"],
      documents: raw.documents as AdminCompanyDocument[],
      vehicles: normalizedVehicles,
    },
  };
}

function validateCompanyDetailResult(
  result: AuthApiResult<unknown>
): AuthApiResult<AdminCompanyDetailData> {
  if (!result.ok) {
    return result;
  }

  const normalized = normalizeAdminCompanyDetailData(result.data);
  if (!normalized.ok) {
    return {
      ok: false,
      status: result.status,
      code: "INVALID_RESPONSE_CONTRACT",
      message: normalized.message,
    };
  }

  return {
    ...result,
    data: normalized.data,
  };
}

export interface RecordVehicleInspectionPayload {
  inspection_date: string;
  condition_status: OfficialVehicleInspectionResult;
  findings?: string;
  recommended_action?: string;
  next_inspection_date?: string;
}

export interface RecordVehicleInspectionResponseData {
  inspection: VehicleInspectionRecord;
  vehicle: VehicleRecord;
  active_trips_count: number;
  operational_status_note: string | null;
}

export function fetchAdminCompanies(
  filters: { status?: string; search?: string } = {},
  signal?: AbortSignal
): Promise<
  AuthApiResult<{
    summary: AdminCompanySummary;
    companies: AdminCompanyListItem[];
  }>
> {
  const params = new URLSearchParams();
  if (filters.status?.trim()) params.set("status", filters.status.trim());
  if (filters.search?.trim()) params.set("search", filters.search.trim());

  const query = params.toString();
  const path = query ? `/api/admin/companies?${query}` : "/api/admin/companies";

  return authFetch<{
    summary: AdminCompanySummary;
    companies: AdminCompanyListItem[];
  }>(path, { method: "GET", signal });
}

export async function fetchAdminCompanyDetail(
  companyId: string,
  signal?: AbortSignal
): Promise<AuthApiResult<AdminCompanyDetailData>> {
  const result = await authFetch<unknown>(`/api/admin/companies/${companyId}`, {
    method: "GET",
    signal,
  });
  return validateCompanyDetailResult(result);
}

export async function verifyCompanyByAdmin(
  companyId: string,
  payload: {
    decision: "verified" | "rejected";
    review_note?: string;
  }
): Promise<AuthApiResult<AdminCompanyDetailData>> {
  const result = await authFetch<unknown>(
    `/api/admin/companies/${companyId}/verification`,
    {
      method: "PATCH",
      body: payload,
    }
  );
  return validateCompanyDetailResult(result);
}

export async function fetchAdminVehicleInspections(
  vehicleId: string,
  signal?: AbortSignal
): Promise<AuthApiResult<AdminVehicleInspectionsData>> {
  const result = await authFetch<unknown>(
    `/api/admin/vehicles/${vehicleId}/inspections`,
    {
      method: "GET",
      signal,
    }
  );

  if (!result.ok) {
    return result;
  }

  if (
    !isPlainRecord(result.data) ||
    !isPlainRecord(result.data.vehicle) ||
    !Array.isArray(result.data.inspections)
  ) {
    return {
      ok: false,
      status: result.status,
      code: "INVALID_RESPONSE_CONTRACT",
      message:
        "Respons riwayat inspeksi kendaraan tidak sesuai kontrak API yang diharapkan.",
    };
  }

  return {
    ...result,
    data: result.data as unknown as AdminVehicleInspectionsData,
  };
}

export function recordAdminVehicleInspection(
  vehicleId: string,
  payload: RecordVehicleInspectionPayload
): Promise<AuthApiResult<RecordVehicleInspectionResponseData>> {
  return authFetch<RecordVehicleInspectionResponseData>(
    `/api/admin/vehicles/${vehicleId}/inspections`,
    {
      method: "POST",
      body: payload,
    }
  );
}

export async function fetchAuthorizedAdminDocumentBlob(
  downloadPath: string,
  signal?: AbortSignal
): Promise<
  | { ok: true; objectUrl: string; contentType: string }
  | { ok: false; message: string }
> {
  const baseUrl = getBackendBaseUrl();
  const normalizedPath = downloadPath.startsWith("/")
    ? downloadPath
    : `/${downloadPath}`;

  try {
    const response = await fetch(`${baseUrl}${normalizedPath}`, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      signal,
    });

    if (!response.ok) {
      let message = `Gagal memuat pratinjau dokumen (HTTP ${response.status}).`;
      try {
        const body = (await response.json()) as { message?: string };
        if (body?.message) message = body.message;
      } catch {
        // Ignore non-JSON body
      }
      return { ok: false, message };
    }

    const contentType = response.headers.get("content-type") || "application/octet-stream";
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    return { ok: true, objectUrl, contentType };
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, message: "Permintaan pratinjau dokumen dibatalkan." };
    }
    return {
      ok: false,
      message: "Tidak dapat terhubung ke server saat memuat pratinjau dokumen.",
    };
  }
}
