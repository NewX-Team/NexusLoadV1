import { authFetch, type AuthApiResult } from "@/lib/api/auth";
import type { ShipmentRecord, ShipmentStatus } from "@/lib/api/shipments";
import type { TripReportType, TripStatus } from "@/lib/api/trips";
import type { VehicleInspectionStatus } from "@/lib/api/vehicles";

export type BookingStatus =
  | "pending"
  | "confirmed"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "rejected";

export interface AvailableTripRecord {
  id: string;
  company_id: string;
  origin_location: string;
  destination_location: string;
  origin_address: string | null;
  destination_address: string | null;
  planned_departure_at: string;
  planned_arrival_at: string;
  offered_weight_kg: number;
  offered_volume_m3: number;
  allocated_weight_kg: number;
  allocated_volume_m3: number;
  remaining_weight_kg: number;
  remaining_volume_m3: number;
  status: TripStatus;
  already_requested_pending: boolean;
  provider_company: {
    id: string;
    name: string;
    industry_category: string;
    verification_status: string;
  };
  vehicle: {
    id: string;
    plate_number: string;
    vehicle_type: string;
    max_weight_kg: number;
    max_volume_m3: number;
    inspection_status: VehicleInspectionStatus;
  };
}

export interface AvailableTripsResponse {
  shipment: Pick<
    ShipmentRecord,
    | "id"
    | "origin_location"
    | "destination_location"
    | "pickup_scheduled_at"
    | "delivery_deadline_at"
    | "cargo_type"
    | "weight_kg"
    | "volume_m3"
    | "required_vehicle_type"
    | "status"
  >;
  available_trips: AvailableTripRecord[];
}

export type DriverContactStatus =
  | "pending_approval"
  | "unassigned"
  | "incomplete"
  | "partial"
  | "available"
  | "unavailable";

export interface DriverContactInfo {
  full_name: string;
  email: string | null;
  phone_number: string | null;
  profile_photo_url: string | null;
}

export interface BookingTripReportRecord {
  id: string;
  trip_id: string;
  driver_name: string | null;
  report_type: TripReportType;
  reported_location: string;
  description: string | null;
  has_photo: boolean;
  photo_download_url: string | null;
  reported_at: string;
}

export interface BookingRecord {
  id: string;
  shipment_request_id: string;
  trip_id: string;
  provider_company_id: string;
  requester_company_id: string;
  role_for_current_company: "provider" | "requester";
  allocated_weight_kg: number;
  allocated_volume_m3: number;
  agreed_price_idr: number | null;
  status: BookingStatus;
  agreed_at: string | null;
  created_at: string;
  updated_at: string;
  provider_company?: {
    id: string;
    name: string;
    verification_status: string;
  };
  requester_company?: {
    id: string;
    name: string;
    verification_status: string;
  };
  shipment?: {
    id: string;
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
  };
  trip?: {
    id: string;
    origin_location: string;
    destination_location: string;
    planned_departure_at: string;
    planned_arrival_at: string;
    actual_departure_at: string | null;
    actual_arrival_at: string | null;
    offered_weight_kg: number;
    offered_volume_m3: number;
    status: TripStatus;
    vehicle_type?: string;
    plate_number?: string;
    provider_company_name?: string;
  };
  driver_contact_status?: DriverContactStatus;
  driver_contact?: DriverContactInfo | null;
  trip_reports?: BookingTripReportRecord[];
}

export interface BookingSummary {
  incoming_total: number;
  incoming_pending: number;
  outgoing_total: number;
  outgoing_pending: number;
  confirmed: number;
  in_progress: number;
  completed: number;
}

export interface BookingsListData {
  company: {
    id: string;
    name: string;
    verification_status: string;
  };
  summary: BookingSummary;
  bookings: BookingRecord[];
}

export function fetchAvailableTripsForShipment(
  shipmentRequestId: string,
  signal?: AbortSignal
): Promise<AuthApiResult<AvailableTripsResponse>> {
  const params = new URLSearchParams({ shipmentRequestId });
  return authFetch<AvailableTripsResponse>(
    `/api/bookings/available-trips?${params.toString()}`,
    { method: "GET", signal }
  );
}

export function createBookingRequest(
  shipmentRequestId: string,
  tripId: string
): Promise<AuthApiResult<{ booking: BookingRecord }>> {
  return authFetch<{ booking: BookingRecord }>("/api/bookings", {
    method: "POST",
    body: { shipmentRequestId, tripId },
  });
}

export function fetchCompanyBookings(
  filters: { role?: "all" | "incoming" | "outgoing"; status?: string } = {},
  signal?: AbortSignal
): Promise<AuthApiResult<BookingsListData>> {
  const params = new URLSearchParams();
  if (filters.role && filters.role !== "all") params.set("role", filters.role);
  if (filters.status?.trim()) params.set("status", filters.status.trim());

  const query = params.toString();
  const path = query ? `/api/bookings?${query}` : "/api/bookings";

  return authFetch<BookingsListData>(path, { method: "GET", signal });
}

export function fetchCompanyBookingDetail(
  bookingId: string,
  signal?: AbortSignal
): Promise<AuthApiResult<{ booking: BookingRecord }>> {
  return authFetch<{ booking: BookingRecord }>(`/api/bookings/${bookingId}`, {
    method: "GET",
    signal,
  });
}

export function acceptBookingRequest(
  bookingId: string
): Promise<AuthApiResult<{ booking: BookingRecord }>> {
  return authFetch<{ booking: BookingRecord }>(
    `/api/bookings/${bookingId}/accept`,
    { method: "PATCH" }
  );
}

export function rejectBookingRequest(
  bookingId: string
): Promise<AuthApiResult<{ booking: BookingRecord }>> {
  return authFetch<{ booking: BookingRecord }>(
    `/api/bookings/${bookingId}/reject`,
    { method: "PATCH" }
  );
}

export function cancelBookingRequest(
  bookingId: string
): Promise<AuthApiResult<{ booking: BookingRecord }>> {
  return authFetch<{ booking: BookingRecord }>(
    `/api/bookings/${bookingId}/cancel`,
    { method: "PATCH" }
  );
}

export function formatBookingDateTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
