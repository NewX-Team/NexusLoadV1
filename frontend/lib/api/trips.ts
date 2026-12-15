import { authFetch, type AuthApiResult } from "@/lib/api/auth";
import { getBackendBaseUrl } from "@/lib/api/health";
import type {
  VehicleInspectionStatus,
  VehicleOperationalStatus,
} from "@/lib/api/vehicles";
import type { LicenseType } from "@/lib/api/drivers";

export type TripStatus =
  | "draft"
  | "scheduled"
  | "in_transit"
  | "completed"
  | "cancelled";

export type TripReportType =
  | "departure"
  | "checkpoint"
  | "arrival"
  | "incident";

export interface TripVehicleInfo {
  id: string;
  plate_number: string;
  vehicle_type: string;
  max_weight_kg: number;
  max_volume_m3: number;
  status: VehicleOperationalStatus;
  inspection_status: VehicleInspectionStatus;
}

export interface TripDriverInfo {
  user_id: string;
  full_name: string;
  email?: string;
  phone_number: string;
  license_number: string;
  license_type: LicenseType;
  is_active: boolean;
}

export interface TripReportRecord {
  id: string;
  trip_id: string;
  driver_user_id: string;
  driver_name?: string;
  report_type: TripReportType;
  reported_location: string;
  description: string | null;
  has_photo: boolean;
  photo_download_url: string | null;
  reported_at: string;
}

export interface TripRecord {
  id: string;
  company_id: string;
  company_name?: string;
  vehicle_id: string;
  driver_user_id: string | null;
  origin_location: string;
  destination_location: string;
  origin_address: string | null;
  destination_address: string | null;
  planned_departure_at: string;
  planned_arrival_at: string;
  actual_departure_at: string | null;
  actual_arrival_at: string | null;
  offered_weight_kg: number;
  offered_volume_m3: number;
  status: TripStatus;
  created_at: string;
  updated_at: string;
  vehicle?: TripVehicleInfo;
  driver?: TripDriverInfo | null;
  reports_count?: number;
  reports?: TripReportRecord[];
}

export interface TripSummary {
  total: number;
  draft: number;
  scheduled: number;
  in_transit: number;
  completed: number;
  cancelled: number;
}

export interface TripsListData {
  company: {
    id: string;
    name: string;
    verification_status: string;
  };
  summary: TripSummary;
  pagination: {
    page: number;
    limit: number;
    total_items: number;
    total_pages: number;
  };
  trips: TripRecord[];
}

export interface CreateTripPayload {
  vehicle_id: string;
  driver_user_id?: string | null;
  origin_location: string;
  destination_location: string;
  origin_address?: string | null;
  destination_address?: string | null;
  planned_departure_at: string;
  planned_arrival_at: string;
  offered_weight_kg: number;
  offered_volume_m3: number;
}

export type UpdateTripPayload = Partial<CreateTripPayload>;

export function fetchCompanyTrips(
  filters: { status?: string; search?: string; page?: number; limit?: number } = {},
  signal?: AbortSignal
): Promise<AuthApiResult<TripsListData>> {
  const params = new URLSearchParams();
  if (filters.status?.trim()) params.set("status", filters.status.trim());
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.page) params.set("page", String(filters.page));
  if (filters.limit) params.set("limit", String(filters.limit));

  const query = params.toString();
  const path = query ? `/api/trips?${query}` : "/api/trips";

  return authFetch<TripsListData>(path, { method: "GET", signal });
}

export function fetchCompanyTripDetail(
  tripId: string,
  signal?: AbortSignal
): Promise<
  AuthApiResult<{ trip: TripRecord; reports: TripReportRecord[] }>
> {
  return authFetch<{ trip: TripRecord; reports: TripReportRecord[] }>(
    `/api/trips/${tripId}`,
    { method: "GET", signal }
  );
}

export function createCompanyTrip(
  payload: CreateTripPayload
): Promise<AuthApiResult<{ trip: TripRecord }>> {
  return authFetch<{ trip: TripRecord }>("/api/trips", {
    method: "POST",
    body: payload,
  });
}

export function updateCompanyTrip(
  tripId: string,
  payload: UpdateTripPayload
): Promise<AuthApiResult<{ trip: TripRecord }>> {
  return authFetch<{ trip: TripRecord }>(`/api/trips/${tripId}`, {
    method: "PATCH",
    body: payload,
  });
}

export function publishCompanyTrip(
  tripId: string
): Promise<
  AuthApiResult<{ trip: TripRecord; inspection_warning: string | null }>
> {
  return authFetch<{ trip: TripRecord; inspection_warning: string | null }>(
    `/api/trips/${tripId}/publish`,
    { method: "POST" }
  );
}

export function cancelCompanyTrip(
  tripId: string
): Promise<AuthApiResult<{ trip: TripRecord }>> {
  return authFetch<{ trip: TripRecord }>(`/api/trips/${tripId}/cancel`, {
    method: "PATCH",
  });
}

export function fetchDriverTrips(
  signal?: AbortSignal
): Promise<AuthApiResult<{ trips: TripRecord[] }>> {
  return authFetch<{ trips: TripRecord[] }>("/api/driver/trips", {
    method: "GET",
    signal,
  });
}

export function fetchDriverTripDetail(
  tripId: string,
  signal?: AbortSignal
): Promise<
  AuthApiResult<{ trip: TripRecord; reports: TripReportRecord[] }>
> {
  return authFetch<{ trip: TripRecord; reports: TripReportRecord[] }>(
    `/api/driver/trips/${tripId}`,
    { method: "GET", signal }
  );
}

export async function submitDriverTripReport(
  tripId: string,
  payload: {
    report_type: TripReportType;
    reported_location: string;
    description?: string;
    photo?: File | null;
  }
): Promise<
  AuthApiResult<{
    report: TripReportRecord;
    trip: TripRecord;
    reports: TripReportRecord[];
  }>
> {
  const baseUrl = getBackendBaseUrl();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const formData = new FormData();
    formData.append("report_type", payload.report_type);
    formData.append("reported_location", payload.reported_location);
    if (payload.description?.trim()) {
      formData.append("description", payload.description.trim());
    }
    if (payload.photo) {
      formData.append("photo", payload.photo);
    }

    const response = await fetch(
      `${baseUrl}/api/driver/trips/${tripId}/reports`,
      {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        body: formData,
        signal: controller.signal,
      }
    );

    let parsed: {
      success?: boolean;
      message?: string;
      data?: {
        report: TripReportRecord;
        trip: TripRecord;
        reports: TripReportRecord[];
      };
      error?: { code?: string };
    } | null = null;

    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }

    if (!response.ok || !parsed || parsed.success === false) {
      return {
        ok: false,
        status: response.status,
        code: parsed?.error?.code ?? `HTTP_${response.status}`,
        message:
          parsed?.message ||
          `Gagal mengirim laporan perjalanan (HTTP ${response.status}).`,
      };
    }

    return {
      ok: true,
      status: response.status,
      message: parsed.message || "Laporan berhasil dikirim",
      data: parsed.data!,
    };
  } catch (error: unknown) {
    const isAbort = error instanceof DOMException && error.name === "AbortError";
    return {
      ok: false,
      status: null,
      code: isAbort ? "REQUEST_TIMEOUT" : "NETWORK_ERROR",
      message: isAbort
        ? "Pengiriman laporan melebihi batas waktu."
        : "Tidak dapat terhubung ke server backend.",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export function formatTripDateTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export async function fetchAuthorizedTripReportPhotoBlob(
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
      let message = `Gagal memuat foto bukti laporan (HTTP ${response.status}).`;
      try {
        const body = (await response.json()) as { message?: string };
        if (body?.message) message = body.message;
      } catch {
        // Ignore non-JSON body
      }
      return { ok: false, message };
    }

    const contentType = response.headers.get("content-type") || "image/jpeg";
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    return { ok: true, objectUrl, contentType };
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, message: "Permintaan foto dibatalkan." };
    }
    return {
      ok: false,
      message: "Tidak dapat terhubung ke server saat memuat foto bukti.",
    };
  }
}
