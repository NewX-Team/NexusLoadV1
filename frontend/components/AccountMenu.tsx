"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronRight,
  LogOut,
  User,
  type LucideIcon,
} from "lucide-react";

export interface AccountMenuNavItem {
  id: string;
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
}

export interface AccountMenuStatusBadge {
  label: string;
  tone: "navy" | "terracotta" | "danger" | "neutral";
}

export interface AccountMenuIdentity {
  monogram: string;
  primaryName: string;
  roleLabel: string;
  secondaryLine?: string;
  organizationName?: string;
  statusBadge?: AccountMenuStatusBadge;
}

export interface AccountMenuProps {
  triggerAriaLabel: string;
  panelAriaLabel: string;
  identity: AccountMenuIdentity;
  navSectionLabel: string;
  items: AccountMenuNavItem[];
  activeItemId?: string | null;
  onLogout: () => Promise<void> | void;
  isLoggingOut: boolean;
}

const STATUS_BADGE_STYLE: Record<AccountMenuStatusBadge["tone"], string> = {
  navy: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
  terracotta: "border-[#C8754D]/65 bg-[#C8754D]/15 text-[#8C3F19]",
  danger: "border-[#8C3318]/50 bg-[#8C3318]/12 text-[#7C2D12]",
  neutral: "border-[#18324B]/24 bg-[#ECE7DA] text-[#18324B]",
};

export function buildAccountMonogram(
  source?: string | null,
  fallback = "NL"
): string {
  const words = (source || "")
    .trim()
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) return fallback;
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  // Lewati prefiks bentuk badan usaha umum agar inisial lebih informatif
  const skipPrefixes = new Set(["PT", "CV", "UD", "PD"]);
  const meaningful =
    words.length > 2 && skipPrefixes.has(words[0].toUpperCase())
      ? words.slice(1)
      : words;
  return `${meaningful[0][0] ?? ""}${meaningful[1]?.[0] ?? ""}`.toUpperCase();
}

export function AccountMenu({
  triggerAriaLabel,
  panelAriaLabel,
  identity,
  navSectionLabel,
  items,
  activeItemId = null,
  onLogout,
  isLoggingOut,
}: AccountMenuProps) {
  const [isOpen, setIsOpen] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const pendingFocusIndexRef = useRef<number | null>(null);

  const baseId = useId();
  const triggerId = `${baseId}-trigger`;
  const menuId = `${baseId}-menu`;

  const getMenuItems = useCallback((): HTMLElement[] => {
    if (!menuRef.current) return [];
    return Array.from(
      menuRef.current.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled])'
      )
    );
  }, []);

  const closeMenu = useCallback((returnFocus = false) => {
    setIsOpen(false);
    if (returnFocus) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  // Focus queued item immediately after opening via keyboard
  useEffect(() => {
    if (!isOpen) return;
    const queuedIndex = pendingFocusIndexRef.current;
    if (queuedIndex === null) return;
    pendingFocusIndexRef.current = null;

    requestAnimationFrame(() => {
      const elements = getMenuItems();
      if (elements.length === 0) return;
      const target =
        queuedIndex < 0 ? elements[elements.length - 1] : elements[queuedIndex];
      target?.focus();
    });
  }, [isOpen, getMenuItems]);

  // Close on click outside or Escape anywhere in document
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

    function handleDocumentKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleDocumentKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleDocumentKeyDown);
    };
  }, [isOpen, closeMenu]);

  function handleTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      pendingFocusIndexRef.current = 0;
      setIsOpen(true);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      pendingFocusIndexRef.current = -1;
      setIsOpen(true);
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      if (!isOpen) {
        event.preventDefault();
        pendingFocusIndexRef.current = 0;
        setIsOpen(true);
      }
    }
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const elements = getMenuItems();
    if (elements.length === 0) return;

    const currentIndex = elements.findIndex(
      (el) => el === document.activeElement
    );

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const nextIndex =
        currentIndex < 0 || currentIndex >= elements.length - 1
          ? 0
          : currentIndex + 1;
      elements[nextIndex]?.focus();
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      const prevIndex =
        currentIndex <= 0 ? elements.length - 1 : currentIndex - 1;
      elements[prevIndex]?.focus();
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      elements[0]?.focus();
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      elements[elements.length - 1]?.focus();
      return;
    }

    if (event.key === "Tab") {
      setIsOpen(false);
    }
  }

  return (
    <div className="relative" ref={containerRef}>
      {/* Compact Rectangular Account Trigger */}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        onClick={() => {
          pendingFocusIndexRef.current = null;
          setIsOpen((prev) => !prev);
        }}
        onKeyDown={handleTriggerKeyDown}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-label={triggerAriaLabel}
        className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-[6px] border px-2.5 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D] sm:min-h-10 sm:px-3 ${
          isOpen
            ? "border-[#18324B] bg-[#ECE7DA] text-[#18324B]"
            : "border-[#18324B]/22 bg-[#FBF9F4] text-[#18324B] hover:border-[#18324B]/42 hover:bg-[#ECE7DA]/80"
        }`}
      >
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] border border-[#18324B]/18 bg-[#F4F1E8] text-[#18324B]">
          <User className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
        </span>

        <span className="hidden min-w-0 flex-col items-start sm:flex">
          <span className="max-w-[138px] truncate text-xs font-semibold leading-tight text-[#18324B]">
            {identity.primaryName}
          </span>
          <span className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.06em] leading-none text-[#9A4B28]">
            {identity.roleLabel}
          </span>
        </span>

        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#18324B]/70 transition-transform duration-150 ${
            isOpen ? "rotate-180" : ""
          }`}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </button>

      {/* Structured Enterprise Account Panel */}
      {isOpen && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          aria-label={panelAriaLabel}
          onKeyDown={handleMenuKeyDown}
          className="app-dropdown-enter absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-5.5rem)] overflow-y-auto rounded-[6px] border border-[#18324B]/24 bg-[#FBF9F4] text-[#18324B] shadow-[0_12px_28px_-14px_rgba(24,50,75,0.34)]"
        >
          {/* A. Identity Header */}
          <div className="border-b border-[#18324B]/14 bg-[#F4F1E8] px-4 py-3.5">
            <div className="flex items-start gap-3">
              <div
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[4px] bg-[#18324B] font-mono text-xs font-bold tracking-wider text-[#F4F1E8]"
              >
                {identity.monogram}
              </div>

              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-bold leading-snug text-[#18324B]">
                  {identity.primaryName}
                </p>
                {identity.secondaryLine && (
                  <p className="mt-0.5 truncate font-mono text-[11px] text-[#18324B]/70">
                    {identity.secondaryLine}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#18324B]/12 pt-2.5">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="inline-flex shrink-0 items-center rounded-[4px] border border-[#18324B]/24 bg-[#FBF9F4] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-[#18324B]">
                  {identity.roleLabel}
                </span>
                {identity.organizationName && (
                  <span className="max-w-[165px] truncate text-[11px] font-semibold text-[#18324B]/80">
                    {identity.organizationName}
                  </span>
                )}
              </div>

              {identity.statusBadge && (
                <span
                  className={`inline-flex shrink-0 items-center rounded-[4px] border px-1.5 py-0.5 text-[10px] font-semibold ${
                    STATUS_BADGE_STYLE[identity.statusBadge.tone]
                  }`}
                >
                  {identity.statusBadge.label}
                </span>
              )}
            </div>
          </div>

          {/* B. Navigation Section */}
          <div className="px-2 py-2.5">
            <p className="px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#18324B]/54">
              {navSectionLabel}
            </p>

            <div className="space-y-0.5">
              {items.map((item) => {
                const Icon = item.icon;
                const isActive = activeItemId === item.id;

                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    role="menuitem"
                    onClick={() => closeMenu(false)}
                    className={`group flex min-h-11 items-center gap-3 rounded-[4px] px-2.5 py-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#C8754D] ${
                      isActive
                        ? "border-l-2 border-[#C8754D] bg-[#ECE7DA] pl-2"
                        : "hover:bg-[#ECE7DA]/75 focus-visible:bg-[#ECE7DA]/75"
                    }`}
                  >
                    <span
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
                        isActive
                          ? "border-[#18324B] bg-[#18324B] text-[#F4F1E8]"
                          : "border-[#18324B]/16 bg-[#F4F1E8] text-[#18324B]/80 group-hover:border-[#18324B]/30 group-hover:text-[#18324B]"
                      }`}
                    >
                      <Icon
                        className="h-4 w-4"
                        strokeWidth={1.8}
                        aria-hidden="true"
                      />
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold leading-snug text-[#18324B]">
                        {item.label}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] leading-snug text-[#18324B]/64">
                        {item.description}
                      </span>
                    </span>

                    <ChevronRight
                      className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                        isActive
                          ? "text-[#9A4B28]"
                          : "text-[#18324B]/38 group-hover:translate-x-0.5 group-hover:text-[#18324B]/80"
                      }`}
                      strokeWidth={1.8}
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          </div>

          {/* C. Account Action Section */}
          <div className="border-t border-[#18324B]/14 bg-[#F4F1E8]/60 p-2">
            <button
              type="button"
              role="menuitem"
              disabled={isLoggingOut}
              onClick={() => {
                closeMenu(false);
                void onLogout();
              }}
              className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-[4px] px-2.5 py-2 text-left text-xs font-semibold text-[#8C3318] transition-colors hover:bg-[#8C3318]/10 hover:text-[#7C2D12] focus-visible:bg-[#8C3318]/10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#C8754D] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[4px] border border-[#8C3318]/28 bg-[#FBF9F4] text-[#8C3318]">
                <LogOut
                  className="h-4 w-4"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block leading-snug">
                  {isLoggingOut ? "Keluar dari akun..." : "Keluar dari akun"}
                </span>
                <span className="mt-0.5 block text-[11px] font-normal leading-snug text-[#7C2D12]/75">
                  Akhiri sesi kerja saat ini
                </span>
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
