"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AuthTransitionLink,
  AuthTransitionProvider,
  type AuthMode,
} from "@/components/AuthTransitionContext";

/**
 * Local photographic assets stored in frontend/public/images/:
 * - Login (/images/nexus-login-truck.jpg):
 *   "Isuzu Forward (Giga Indonesia) FVM 285 6x2 rigid.jpg" by MDACES,
 *   licensed under CC BY-SA 4.0 (Wikimedia Commons).
 *   https://commons.wikimedia.org/wiki/File:Isuzu_Forward_(Giga_Indonesia)_FVM_285_6x2_rigid.jpg
 *
 * - Register (/images/nexus-register-logistics.jpg):
 *   "Felixstowe South Freightliner Terminal and Landguard Quay.jpg" by Geof Sheppard,
 *   licensed under CC BY-SA 4.0 (Wikimedia Commons).
 *   https://commons.wikimedia.org/wiki/File:Felixstowe_South_Freightliner_Terminal_and_Landguard_Quay.jpg
 */
const AUTH_SCENES: Record<
  AuthMode,
  {
    imageSrc: string;
    imageAlt: string;
    eyebrow: string;
    brandHeadline: string;
    brandDescription: string;
    footnote: string;
    formTitle: string;
    formSubtitle: string;
  }
> = {
  login: {
    imageSrc: "/images/nexus-login-truck.jpg",
    imageAlt:
      "Truk logistik pengangkut barang Isuzu Giga aktif beroperasi di jalur distribusi",
    eyebrow: "Platform Logistik B2B",
    brandHeadline:
      "Koordinasi armada dan muatan balik dalam satu ruang kerja.",
    brandDescription:
      "Kelola kendaraan, pengemudi, perjalanan aktif, serta peluang muatan balik dari akun perusahaan Anda.",
    footnote:
      "Mendukung autentikasi sesi untuk akun Perusahaan, Pengemudi, dan Super Admin.",
    formTitle: "Masuk ke Nexus Load",
    formSubtitle:
      "Gunakan username atau email beserta password akun Anda untuk melanjutkan ke ruang kerja.",
  },
  register: {
    imageSrc: "/images/nexus-register-logistics.jpg",
    imageAlt:
      "Terminal kontainer, derek angkut, dan pusat logistik kargo komersial",
    eyebrow: "Registrasi Perusahaan",
    brandHeadline: "Bangun jaringan logistik perusahaan Anda.",
    brandDescription:
      "Daftarkan perusahaan untuk mulai mengelola armada, perjalanan, dan peluang kerja sama muatan.",
    footnote:
      "Setelah akun terdaftar dan berhasil masuk, Anda akan melengkapi profil perusahaan sebelum verifikasi.",
    formTitle: "Daftar Akun Perusahaan",
    formSubtitle:
      "Buat akun Company untuk mulai mengelola profil perusahaan, armada kendaraan, dan pengiriman.",
  },
};

interface AuthShellProps {
  children: ReactNode;
}

interface PendingNavigationState {
  fromPathname: string;
  targetMode: AuthMode;
}

function resolveAuthMode(pathname: string | null): AuthMode {
  return pathname?.startsWith("/register") ? "register" : "login";
}

function resolveModeFromHref(href: string): AuthMode {
  return href.startsWith("/register") ? "register" : "login";
}

function NexusLoadBrandMark() {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="1"
        y="1"
        width="30"
        height="30"
        rx="6"
        fill="#102336"
        stroke="#F4F1E8"
        strokeOpacity="0.34"
        strokeWidth="1.25"
      />
      <path
        d="M7 11.5H23.5"
        stroke="#F4F1E8"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M20 8L23.75 11.5L20 15"
        stroke="#F4F1E8"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M25 20.5H8.5"
        stroke="#C8754D"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M12 17L8.25 20.5L12 24"
        stroke="#C8754D"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AuthShell({ children }: AuthShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const routeMode = resolveAuthMode(pathname);
  const [pendingNav, setPendingNav] = useState<PendingNavigationState | null>(
    null
  );

  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousPathnameRef = useRef<string | null>(pathname);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const isExiting =
    pendingNav !== null && pendingNav.fromPathname === pathname;
  const visualMode = isExiting ? pendingNav.targetMode : routeMode;
  const activeScene = AUTH_SCENES[routeMode];
  const visualScene = AUTH_SCENES[visualMode];

  // Move focus cleanly to incoming heading when route finishes switching
  useEffect(() => {
    if (previousPathnameRef.current !== pathname) {
      previousPathnameRef.current = pathname;
      const frameId = requestAnimationFrame(() => {
        headingRef.current?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(frameId);
    }
  }, [pathname]);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
      }
    };
  }, []);

  const navigateAuth = useCallback(
    (href: string) => {
      const currentPath = pathname ?? "/login";
      const normalizedTarget = href.split("?")[0];

      if (navTimerRef.current) {
        clearTimeout(navTimerRef.current);
        navTimerRef.current = null;
      }

      // If user clicks back to the already-active route mid-exit, cancel exit immediately
      if (normalizedTarget === currentPath && !href.includes("?")) {
        setPendingNav(null);
        return;
      }

      const prefersReducedMotion =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const targetMode = resolveModeFromHref(normalizedTarget);
      setPendingNav({
        fromPathname: currentPath,
        targetMode,
      });

      const exitDelayMs = prefersReducedMotion ? 90 : 160;
      navTimerRef.current = setTimeout(() => {
        navTimerRef.current = null;
        router.push(href);
      }, exitDelayMs);
    },
    [pathname, router]
  );

  const contextValue = useMemo(
    () => ({
      activeMode: visualMode,
      isTransitioning: isExiting,
      navigateAuth,
    }),
    [visualMode, isExiting, navigateAuth]
  );

  const isRegisterScene = visualMode === "register";

  return (
    <AuthTransitionProvider value={contextValue}>
      <div className="flex min-h-screen flex-1 flex-col bg-[#F4F1E8] font-sans text-[#18324B] lg:grid lg:grid-cols-12">
        {/* Persistent branding & dual-scene photographic panel */}
        <aside
          aria-label="Informasi dan identitas Nexus Load"
          className="relative flex h-[144px] shrink-0 flex-col justify-between overflow-hidden border-b border-[#102336] bg-[#18324B] text-[#F4F1E8] sm:h-[168px] lg:sticky lg:top-0 lg:col-span-5 lg:h-screen lg:border-b-0 lg:border-r lg:border-[#102336]"
        >
          {/* Dual mounted image layers inside one persistent container for seamless bidirectional transitions */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {/* Layer 1: Login logistics cargo truck (exits leftward on Login -> Register, enters from left on Register -> Login) */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={AUTH_SCENES.login.imageSrc}
              alt={AUTH_SCENES.login.imageAlt}
              loading="eager"
              decoding="async"
              fetchPriority={isRegisterScene ? "low" : "high"}
              aria-hidden={isRegisterScene}
              data-auth-scene="login"
              className={`absolute inset-y-0 left-[-32px] h-full w-[calc(100%+64px)] max-w-none object-cover object-center transition-[transform,opacity] duration-[550ms] ease-in-out motion-reduce:transform-none motion-reduce:duration-150 ${
                isRegisterScene
                  ? "z-10 -translate-x-[28px] opacity-0"
                  : "z-20 translate-x-0 opacity-100"
              }`}
            />

            {/* Layer 2: Register logistics hub / container terminal (enters from right on Login -> Register, exits rightward on Register -> Login) */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={AUTH_SCENES.register.imageSrc}
              alt={AUTH_SCENES.register.imageAlt}
              loading="eager"
              decoding="async"
              fetchPriority={isRegisterScene ? "high" : "low"}
              aria-hidden={!isRegisterScene}
              data-auth-scene="register"
              className={`absolute inset-y-0 left-[-32px] h-full w-[calc(100%+64px)] max-w-none object-cover object-center transition-[transform,opacity] duration-[550ms] ease-in-out motion-reduce:transform-none motion-reduce:duration-150 ${
                isRegisterScene
                  ? "z-20 translate-x-0 opacity-100"
                  : "z-10 translate-x-[28px] opacity-0"
              }`}
            />

            {/* Single unified solid Deep Navy overlay — no gradients, no hard horizontal divider bands */}
            <div
              aria-hidden="true"
              className="absolute inset-0 z-30 bg-[#18324B]/68 lg:bg-[#18324B]/68"
            />
          </div>

          {/* Unified foreground branding layer floating directly over the solid-tinted photography */}
          <div className="relative z-40 flex h-full flex-col justify-between px-5 py-4 sm:px-8 sm:py-5 lg:px-10 lg:py-10 xl:px-14 xl:py-12">
            {/* Top brand wordmark (mobile + desktop) */}
            <div className="flex h-full items-center justify-between gap-4 lg:h-auto">
              <Link
                href="/"
                className="inline-flex items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
              >
                <NexusLoadBrandMark />
                <div className="flex flex-col">
                  <span className="text-base font-semibold tracking-tight text-[#F4F1E8]">
                    Nexus Load
                  </span>
                  <span className="hidden text-[11px] font-medium uppercase tracking-[0.14em] text-[#F4F1E8]/78 lg:block">
                    Logistics Network
                  </span>
                </div>
              </Link>

              <span className="border-l border-[#F4F1E8]/32 pl-3 text-xs font-medium tracking-wide text-[#F4F1E8]/92 lg:hidden">
                {visualScene.eyebrow}
              </span>
            </div>

            {/* Desktop branding copy — smooth synchronized fade/translate without hard border bands */}
            <div className="hidden lg:block">
              <div
                key={routeMode}
                className={`auth-copy-enter transition-[opacity,transform] duration-150 ease-in motion-reduce:transform-none ${
                  isExiting
                    ? "-translate-y-1 opacity-0"
                    : "translate-y-0 opacity-100"
                }`}
              >
                <div className="inline-flex items-center gap-2 border-l-2 border-[#C8754D] pl-3 text-xs font-semibold uppercase tracking-[0.12em] text-[#F4F1E8]/90">
                  {activeScene.eyebrow}
                </div>

                <h2 className="mt-3.5 max-w-md text-2xl font-semibold leading-snug tracking-tight text-[#F4F1E8] xl:text-[26px]">
                  {activeScene.brandHeadline}
                </h2>

                <p className="mt-3 max-w-md text-sm leading-relaxed text-[#F4F1E8]/88">
                  {activeScene.brandDescription}
                </p>

                <p className="mt-6 max-w-md border-t border-[#F4F1E8]/20 pt-4 text-xs leading-relaxed text-[#F4F1E8]/76">
                  {activeScene.footnote}
                </p>
              </div>
            </div>
          </div>
        </aside>

        {/* Right workspace panel (Warm Ivory) */}
        <div className="flex flex-1 flex-col bg-[#F4F1E8] lg:col-span-7">
          {/* Persistent top utility bar */}
          <div className="mx-auto flex w-full max-w-[540px] items-center justify-between gap-4 px-5 pt-5 sm:px-8 sm:pt-7 lg:max-w-[580px] lg:px-12 lg:pt-9">
            <Link
              href="/"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-[#18324B]/75 transition-colors hover:text-[#18324B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D]"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M10 3.5L5.5 8L10 12.5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Status Sistem</span>
            </Link>

            <nav
              aria-label="Navigasi autentikasi"
              className="flex items-center gap-1.5"
            >
              <AuthTransitionLink
                href="/login"
                aria-current={visualMode === "login" ? "page" : undefined}
                className={`inline-flex min-h-10 items-center rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D] ${
                  visualMode === "login"
                    ? "bg-[#18324B] text-[#F4F1E8]"
                    : "text-[#18324B]/80 hover:bg-[#18324B]/8 hover:text-[#18324B]"
                }`}
              >
                Masuk
              </AuthTransitionLink>
              <AuthTransitionLink
                href="/register"
                aria-current={visualMode === "register" ? "page" : undefined}
                className={`inline-flex min-h-10 items-center rounded-md px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C8754D] ${
                  visualMode === "register"
                    ? "bg-[#18324B] text-[#F4F1E8]"
                    : "text-[#18324B]/80 hover:bg-[#18324B]/8 hover:text-[#18324B]"
                }`}
              >
                Daftar Perusahaan
              </AuthTransitionLink>
            </nav>
          </div>

          <main className="mx-auto flex w-full max-w-[540px] flex-1 flex-col justify-center px-5 py-7 sm:px-8 sm:py-10 lg:max-w-[580px] lg:px-12">
            {/* Keyed on pathname so incoming form animates in cleanly while outgoing form fades out before push */}
            <div
              key={pathname}
              className={`auth-panel-enter w-full transition-[opacity,transform] duration-150 ease-in motion-reduce:transform-none ${
                isExiting
                  ? "pointer-events-none -translate-y-1.5 opacity-0"
                  : "translate-y-0 opacity-100"
              }`}
            >
              <div className="mb-7 border-b border-[#18324B]/14 pb-5">
                <div
                  className="mb-2.5 h-0.5 w-10 bg-[#C8754D]"
                  aria-hidden="true"
                />
                <h1
                  ref={headingRef}
                  tabIndex={-1}
                  className="text-2xl font-bold tracking-tight text-[#18324B] outline-none sm:text-[26px]"
                >
                  {activeScene.formTitle}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-[#18324B]/75">
                  {activeScene.formSubtitle}
                </p>
              </div>

              {children}
            </div>
          </main>
        </div>
      </div>
    </AuthTransitionProvider>
  );
}
