import { authFetch, type AuthApiResult } from "@/lib/api/auth";

export type LicenseType =
  | "A"
  | "B1"
  | "B1_UMUM"
  | "B2"
  | "B2_UMUM"
  | "OTHER";

export const LICENSE_TYPE_OPTIONS: { value: LicenseType; label: string }[] = [
  { value: "A", label: "SIM A — Kendaraan Penumpang / Niaga Ringan" },
  { value: "B1", label: "SIM B1 — Truk / Bus Pribadi (> 3.500 kg)" },
  { value: "B1_UMUM", label: "SIM B1 Umum — Angkutan Barang Umum (> 3.500 kg)" },
  { value: "B2", label: "SIM B2 — Truk Gandeng / Kontainer Pribadi" },
  { value: "B2_UMUM", label: "SIM B2 Umum — Angkutan Gandeng / Kontainer Umum" },
  { value: "OTHER", label: "Lainnya (OTHER)" },
];

export function formatLicenseTypeLabel(licenseType: string): string {
  return (
    LICENSE_TYPE_OPTIONS.find((opt) => opt.value === licenseType)?.label ??
    licenseType
  );
}

export interface DriverRecord {
  id: string;
  user_id: string;
  company_id: string;
  username: string;
  email: string;
  is_active: boolean;
  full_name: string;
  phone_number: string;
  license_number: string;
  license_type: LicenseType;
  license_expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface DriverSummary {
  total: number;
  active: number;
  inactive: number;
}

export interface DriversListData {
  company: {
    id: string;
    name: string;
    verification_status: string;
  };
  summary: DriverSummary;
  drivers: DriverRecord[];
}

export interface CreateDriverPayload {
  username: string;
  email: string;
  initial_password: string;
  full_name: string;
  phone_number: string;
  license_number: string;
  license_type: LicenseType;
  license_expires_at: string;
}

export interface UpdateDriverPayload {
  full_name?: string;
  phone_number?: string;
  license_number?: string;
  license_type?: LicenseType;
  license_expires_at?: string;
}

export function fetchDrivers(
  filters: { search?: string; status?: string } = {},
  signal?: AbortSignal
): Promise<AuthApiResult<DriversListData>> {
  const params = new URLSearchParams();
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.status?.trim()) params.set("status", filters.status.trim());

  const query = params.toString();
  const path = query ? `/api/drivers?${query}` : "/api/drivers";

  return authFetch<DriversListData>(path, {
    method: "GET",
    signal,
  });
}

export function fetchDriverById(
  id: string,
  signal?: AbortSignal
): Promise<AuthApiResult<{ driver: DriverRecord }>> {
  return authFetch<{ driver: DriverRecord }>(`/api/drivers/${id}`, {
    method: "GET",
    signal,
  });
}

export function createDriver(
  payload: CreateDriverPayload
): Promise<AuthApiResult<{ driver: DriverRecord }>> {
  return authFetch<{ driver: DriverRecord }>("/api/drivers", {
    method: "POST",
    body: payload,
  });
}

export function updateDriver(
  id: string,
  payload: UpdateDriverPayload
): Promise<AuthApiResult<{ driver: DriverRecord }>> {
  return authFetch<{ driver: DriverRecord }>(`/api/drivers/${id}`, {
    method: "PATCH",
    body: payload,
  });
}

export function updateDriverStatus(
  id: string,
  status: "active" | "inactive"
): Promise<AuthApiResult<{ driver: DriverRecord }>> {
  return authFetch<{ driver: DriverRecord }>(`/api/drivers/${id}/status`, {
    method: "PATCH",
    body: { status },
  });
}
