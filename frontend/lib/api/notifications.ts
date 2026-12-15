import { authFetch, type AuthApiResult } from "@/lib/api/auth";

export interface NotificationMetadata {
  recommendation_id?: string;
  shipment_request_id?: string;
  trip_id?: string;
  provider_company_id?: string;
  booking_id?: string;
  [key: string]: unknown;
}

export interface NotificationRecord {
  id: string;
  user_id: string;
  notification_type: string;
  title: string;
  message: string;
  metadata: NotificationMetadata;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface NotificationsListData {
  notifications: NotificationRecord[];
  unread_count: number;
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

export interface MarkNotificationReadData {
  notification: NotificationRecord;
  unread_count: number;
}

export interface MarkAllNotificationsReadData {
  updated_count: number;
  unread_count: number;
}

export function fetchNotifications(
  options: { page?: number; limit?: number; unreadOnly?: boolean } = {},
  signal?: AbortSignal
): Promise<AuthApiResult<NotificationsListData>> {
  const params = new URLSearchParams();
  if (options.page) params.set("page", String(options.page));
  if (options.limit) params.set("limit", String(options.limit));
  if (options.unreadOnly) params.set("unread_only", "true");

  const query = params.toString();
  const path = query ? `/api/notifications?${query}` : "/api/notifications";

  return authFetch<NotificationsListData>(path, { method: "GET", signal });
}

export function markNotificationRead(
  notificationId: string
): Promise<AuthApiResult<MarkNotificationReadData>> {
  return authFetch<MarkNotificationReadData>(
    `/api/notifications/${notificationId}/read`,
    { method: "PATCH" }
  );
}

export function markAllNotificationsRead(): Promise<
  AuthApiResult<MarkAllNotificationsReadData>
> {
  return authFetch<MarkAllNotificationsReadData>("/api/notifications/read-all", {
    method: "PATCH",
  });
}

export function formatNotificationTime(value?: string | null): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
