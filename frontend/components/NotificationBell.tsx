"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck, RefreshCw } from "lucide-react";
import {
  fetchNotifications,
  formatNotificationTime,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationRecord,
} from "@/lib/api/notifications";

const POLL_INTERVAL_MS = 30_000;
const NOTIFICATION_FETCH_LIMIT = 15;

function resolveNotificationTarget(notification: NotificationRecord): string | null {
  const metadata = notification.metadata ?? {};
  const type = notification.notification_type;

  if (
    type === "ai_backhaul_interest" &&
    typeof metadata.shipment_request_id === "string" &&
    metadata.shipment_request_id.trim().length > 0
  ) {
    return `/dashboard/shipments?shipmentId=${encodeURIComponent(
      metadata.shipment_request_id
    )}`;
  }

  if (
    typeof metadata.booking_id === "string" &&
    metadata.booking_id.trim().length > 0
  ) {
    const encodedBookingId = encodeURIComponent(metadata.booking_id);
    if (type === "booking_requested") {
      return `/dashboard/bookings?bookingId=${encodedBookingId}&tab=incoming`;
    }
    if (
      type === "booking_accepted" ||
      type === "booking_confirmed" ||
      type === "booking_rejected" ||
      type === "booking_auto_cancelled"
    ) {
      return `/dashboard/bookings?bookingId=${encodedBookingId}&tab=outgoing`;
    }
    // Untuk booking_cancelled atau tipe umum lain, biarkan BookingsContent menentukan tab berdasarkan kepemilikan booking dari backend
    return `/dashboard/bookings?bookingId=${encodedBookingId}`;
  }

  if (
    typeof metadata.shipment_request_id === "string" &&
    metadata.shipment_request_id.trim().length > 0
  ) {
    return `/dashboard/shipments?shipmentId=${encodeURIComponent(
      metadata.shipment_request_id
    )}`;
  }

  if (
    (type === "trip_departure" ||
      type === "trip_incident" ||
      type === "trip_arrival" ||
      type === "trip_report" ||
      type === "trip_update") &&
    typeof metadata.trip_id === "string" &&
    metadata.trip_id.trim().length > 0
  ) {
    return "/dashboard/trips";
  }

  return null;
}

export function NotificationBell() {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const inFlightRef = useRef(false);

  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);

  const panelId = useId();
  const triggerId = useId();

  const loadNotifications = useCallback(async ({ silent = false } = {}) => {
    if (inFlightRef.current && silent) {
      return;
    }

    activeControllerRef.current?.abort();
    const controller = new AbortController();
    activeControllerRef.current = controller;
    const seq = ++requestSeqRef.current;
    inFlightRef.current = true;

    if (!silent) {
      setIsLoading(true);
    }

    const res = await fetchNotifications(
      { page: 1, limit: NOTIFICATION_FETCH_LIMIT },
      controller.signal
    );

    if (controller.signal.aborted || seq !== requestSeqRef.current) {
      return;
    }

    inFlightRef.current = false;
    setIsLoading(false);
    setHasLoadedOnce(true);

    if (!res.ok) {
      if (res.status === 401) {
        return;
      }
      setErrorMessage(res.message);
      return;
    }

    setErrorMessage("");
    setNotifications(
      Array.isArray(res.data?.notifications) ? res.data.notifications : []
    );
    setUnreadCount(
      typeof res.data?.unread_count === "number" ? res.data.unread_count : 0
    );
  }, []);

  useEffect(() => {
    let active = true;
    const initialController = new AbortController();
    const seq = ++requestSeqRef.current;
    inFlightRef.current = true;

    fetchNotifications(
      { page: 1, limit: NOTIFICATION_FETCH_LIMIT },
      initialController.signal
    ).then((res) => {
      if (!active || initialController.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }
      inFlightRef.current = false;
      setIsLoading(false);
      setHasLoadedOnce(true);

      if (!res.ok) {
        if (res.status !== 401) {
          setErrorMessage(res.message);
        }
        return;
      }

      setErrorMessage("");
      setNotifications(
        Array.isArray(res.data?.notifications) ? res.data.notifications : []
      );
      setUnreadCount(
        typeof res.data?.unread_count === "number" ? res.data.unread_count : 0
      );
    });

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadNotifications({ silent: true });
      }
    }, POLL_INTERVAL_MS);

    function handleVisibilityOrFocus() {
      if (document.visibilityState === "visible") {
        void loadNotifications({ silent: true });
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    window.addEventListener("focus", handleVisibilityOrFocus);

    return () => {
      active = false;
      initialController.abort();
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      activeControllerRef.current?.abort();
    };
  }, [loadNotifications]);

  // Tutup panel saat klik di luar area atau tekan Escape
  useEffect(() => {
    if (!isOpen) return;

    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  function handleTogglePanel() {
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        void loadNotifications({ silent: hasLoadedOnce });
      }
      return next;
    });
  }

  async function handleMarkAllRead() {
    if (isMarkingAll || unreadCount === 0) return;
    setIsMarkingAll(true);
    setErrorMessage("");

    const res = await markAllNotificationsRead();
    setIsMarkingAll(false);

    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }

    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((item) =>
        item.is_read
          ? item
          : { ...item, is_read: true, read_at: item.read_at || nowIso }
      )
    );
    setUnreadCount(
      typeof res.data?.unread_count === "number" ? res.data.unread_count : 0
    );
  }

  async function handleNotificationClick(notification: NotificationRecord) {
    if (!notification.is_read) {
      setMarkingId(notification.id);
      const res = await markNotificationRead(notification.id);
      setMarkingId(null);

      if (res.ok) {
        const updated = res.data?.notification;
        setNotifications((prev) =>
          prev.map((item) =>
            item.id === notification.id
              ? updated ?? {
                  ...item,
                  is_read: true,
                  read_at: new Date().toISOString(),
                }
              : item
          )
        );
        if (typeof res.data?.unread_count === "number") {
          setUnreadCount(res.data.unread_count);
        } else {
          setUnreadCount((prev) => Math.max(0, prev - 1));
        }
      }
    }

    const targetHref = resolveNotificationTarget(notification);
    setIsOpen(false);
    if (targetHref) {
      router.push(targetHref);
    }
  }

  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <div className="relative" ref={containerRef}>
      <button
        id={triggerId}
        type="button"
        onClick={handleTogglePanel}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        aria-label={
          unreadCount > 0
            ? `Notifikasi (${unreadCount} belum dibaca)`
            : "Notifikasi"
        }
        className={`relative inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border px-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D] sm:min-h-10 sm:min-w-10 ${
          isOpen
            ? "border-[#18324B] bg-[#ECE7DA] text-[#18324B]"
            : "border-[#18324B]/22 bg-[#FBF9F4] text-[#18324B] hover:border-[#18324B]/42 hover:bg-[#ECE7DA]/80"
        }`}
      >
        <Bell className="h-4 w-4" strokeWidth={1.85} aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-[#FBF9F4] bg-[#C8754D] px-1 font-mono text-[10px] font-bold leading-none text-[#FBF9F4]">
            {badgeText}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          id={panelId}
          role="dialog"
          aria-labelledby={triggerId}
          aria-label="Daftar Notifikasi Perusahaan"
          className="app-dropdown-enter fixed inset-x-3 top-[4.25rem] z-50 flex max-h-[calc(100vh-5.5rem)] flex-col overflow-hidden rounded-[6px] border border-[#18324B]/24 bg-[#FBF9F4] text-[#18324B] shadow-[0_12px_28px_-14px_rgba(24,50,75,0.32)] sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-96"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#18324B]/14 bg-[#F4F1E8] px-4 py-3">
            <div className="min-w-0">
              <h2 className="text-xs font-bold uppercase tracking-[0.06em] text-[#18324B]">
                Notifikasi
              </h2>
              <p className="mt-0.5 text-[11px] text-[#18324B]/65">
                {unreadCount > 0
                  ? `${unreadCount} belum dibaca`
                  : "Semua notifikasi telah dibaca"}
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleMarkAllRead()}
              disabled={unreadCount === 0 || isMarkingAll}
              className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[5px] border border-[#18324B]/20 bg-[#FBF9F4] px-2.5 py-1 text-[11px] font-semibold text-[#18324B] transition-colors hover:bg-[#ECE7DA] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.8} />
              <span>
                {isMarkingAll ? "Menyimpan..." : "Tandai semua dibaca"}
              </span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#18324B]/10">
            {isLoading && !hasLoadedOnce ? (
              <div className="flex items-center justify-center gap-2.5 px-4 py-8 text-xs text-[#18324B]/70">
                <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#18324B] border-t-transparent" />
                <span>Memuat notifikasi...</span>
              </div>
            ) : errorMessage ? (
              <div className="space-y-3 px-4 py-6 text-center">
                <p className="text-xs text-[#7C2D12]">{errorMessage}</p>
                <button
                  type="button"
                  onClick={() => void loadNotifications()}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-[5px] border border-[#18324B]/22 bg-[#FBF9F4] px-3 py-1.5 text-xs font-semibold text-[#18324B] hover:bg-[#ECE7DA]"
                >
                  <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
                  <span>Coba Lagi</span>
                </button>
              </div>
            ) : notifications.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-xs font-semibold text-[#18324B]">
                  Belum ada notifikasi
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#18324B]/65">
                  Pembaruan minat AI Backhaul, permintaan booking, dan status
                  operasional akan muncul di sini.
                </p>
              </div>
            ) : (
              notifications.map((item) => {
                const hasTarget = Boolean(resolveNotificationTarget(item));
                const isBusy = markingId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleNotificationClick(item)}
                    className={`flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors ${
                      item.is_read
                        ? "bg-[#FBF9F4] hover:bg-[#F4F1E8]/70"
                        : "border-l-[3px] border-[#C8754D] bg-[#F4F1E8] pl-[13px] hover:bg-[#ECE7DA]"
                    }`}
                  >
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        item.is_read ? "bg-[#18324B]/20" : "bg-[#C8754D]"
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`text-xs leading-snug ${
                            item.is_read
                              ? "font-medium text-[#18324B]/82"
                              : "font-bold text-[#18324B]"
                          }`}
                        >
                          {item.title}
                        </p>
                        {!item.is_read && (
                          <span className="shrink-0 rounded-[3px] bg-[#C8754D]/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wide text-[#8C3F19]">
                            Baru
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#18324B]/74">
                        {item.message}
                      </p>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-[#18324B]/55">
                        <span className="font-mono">
                          {formatNotificationTime(item.created_at)}
                        </span>
                        {hasTarget && (
                          <span className="font-semibold text-[#18324B]">
                            Lihat Detail →
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
