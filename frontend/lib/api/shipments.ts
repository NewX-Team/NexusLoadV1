import { authFetch, type AuthApiResult } from "@/lib/api/auth";

export type ShipmentStatus =
  | "draft"
  | "open"
  | "matched"
  | "in_transit"
  | "completed"
  | "cancelled";

export const STANDARD_CARGO_CATEGORIES = [
  "General Cargo",
  "Food & Beverage",
  "Frozen Goods",
  "Electronics",
  "Construction Materials",
  "Industrial Goods",
] as const;

export const ALL_CARGO_CATEGORY_OPTIONS = [
  ...STANDARD_CARGO_CATEGORIES,
  "Others",
] as const;

export interface MatchingReturnTripRecord {
  id: string;
  origin_location: string;
  destination_location: string;
  planned_departure_at: string;
  planned_arrival_at: string;
  status: string;
  offered_weight_kg: number;
  offered_volume_m3: number;
  remaining_weight_kg: number;
  remaining_volume_m3: number;
  vehicle: {
    id: string;
    plate_number: string;
    vehicle_type: string;
  };
}

export interface InterestedOfferRecord {
  recommendation_id: string;
  provider_company: {
    id: string;
    name: string;
    verification_status: string;
  };
  first_trip: {
    id: string;
    origin_location: string;
    destination_location: string;
    status: string;
    planned_departure_at: string;
    planned_arrival_at: string;
  };
  offer_status: string;
  matching_return_trips: MatchingReturnTripRecord[];
}

export interface ShipmentRecord {
  id: string;
  requester_company_id: string;
  origin_location: string;
  destination_location: string;
  pickup_scheduled_at: string;
  delivery_deadline_at: string;
  cargo_type: string;
  weight_kg: number;
  volume_m3: number;
  required_vehicle_type: string | null;
  status: ShipmentStatus;
  notes: string | null;
  has_active_booking?: boolean;
  approved_booking_id?: string | null;
  interested_providers_count?: number;
  interested_offers?: InterestedOfferRecord[];
  created_at: string;
  updated_at: string;
}

export interface ShipmentSummary {
  total: number;
  draft: number;
  open: number;
  matched: number;
  in_transit: number;
  completed: number;
  cancelled: number;
}

export interface ShipmentsListData {
  company: {
    id: string;
    name: string;
    verification_status: string;
  };
  summary: ShipmentSummary;
  pagination: {
    page: number;
    limit: number;
    total_items: number;
    total_pages: number;
  };
  shipments: ShipmentRecord[];
}

export interface CreateShipmentPayload {
  origin_location: string;
  destination_location: string;
  pickup_scheduled_at: string;
  delivery_deadline_at: string;
  cargo_type: string;
  weight_kg: number;
  volume_m3: number;
  required_vehicle_type?: string | null;
  notes?: string | null;
}

export type UpdateShipmentPayload = Partial<CreateShipmentPayload>;

export function fetchCompanyShipments(
  filters: { status?: string; search?: string; page?: number; limit?: number } = {},
  signal?: AbortSignal
): Promise<AuthApiResult<ShipmentsListData>> {
  const params = new URLSearchParams();
  if (filters.status?.trim()) params.set("status", filters.status.trim());
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.page) params.set("page", String(filters.page));
  if (filters.limit) params.set("limit", String(filters.limit));

  const query = params.toString();
  const path = query ? `/api/shipments?${query}` : "/api/shipments";

  return authFetch<ShipmentsListData>(path, { method: "GET", signal });
}

export function fetchCompanyShipmentDetail(
  shipmentId: string,
  signal?: AbortSignal
): Promise<AuthApiResult<{ shipment: ShipmentRecord }>> {
  return authFetch<{ shipment: ShipmentRecord }>(`/api/shipments/${shipmentId}`, {
    method: "GET",
    signal,
  });
}

export function createCompanyShipment(
  payload: CreateShipmentPayload
): Promise<AuthApiResult<{ shipment: ShipmentRecord }>> {
  return authFetch<{ shipment: ShipmentRecord }>("/api/shipments", {
    method: "POST",
    body: payload,
  });
}

export function updateCompanyShipment(
  shipmentId: string,
  payload: UpdateShipmentPayload
): Promise<AuthApiResult<{ shipment: ShipmentRecord }>> {
  return authFetch<{ shipment: ShipmentRecord }>(`/api/shipments/${shipmentId}`, {
    method: "PATCH",
    body: payload,
  });
}

export function cancelCompanyShipment(
  shipmentId: string
): Promise<AuthApiResult<{ shipment: ShipmentRecord }>> {
  return authFetch<{ shipment: ShipmentRecord }>(
    `/api/shipments/${shipmentId}/cancel`,
    { method: "PATCH" }
  );
}

export function formatShipmentDateTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
