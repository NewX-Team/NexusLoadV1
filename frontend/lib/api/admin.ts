import { authFetch, type AuthApiResult } from "@/lib/api/auth";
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

export function fetchAdminCompanyDetail(
  companyId: string,
  signal?: AbortSignal
): Promise<AuthApiResult<AdminCompanyDetailData>> {
  return authFetch<AdminCompanyDetailData>(`/api/admin/companies/${companyId}`, {
    method: "GET",
    signal,
  });
}

export function verifyCompanyByAdmin(
  companyId: string,
  payload: {
    decision: "verified" | "rejected";
    review_note?: string;
  }
): Promise<AuthApiResult<AdminCompanyDetailData>> {
  return authFetch<AdminCompanyDetailData>(
    `/api/admin/companies/${companyId}/verification`,
    {
      method: "PATCH",
      body: payload,
    }
  );
}

export function fetchAdminVehicleInspections(
  vehicleId: string,
  signal?: AbortSignal
): Promise<AuthApiResult<AdminVehicleInspectionsData>> {
  return authFetch<AdminVehicleInspectionsData>(
    `/api/admin/vehicles/${vehicleId}/inspections`,
    {
      method: "GET",
      signal,
    }
  );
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
