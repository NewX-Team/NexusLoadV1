import { getBackendBaseUrl } from "@/lib/api/health";

export type AccountType = "company" | "driver" | "super_admin";

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  account_type: AccountType;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CompanyMembership {
  membership_id: string;
  membership_type: "owner" | "member";
  joined_at: string;
  company_id: string;
  company_name: string;
  description?: string | null;
  industry_category: string;
  contact_email?: string | null;
  contact_phone?: string | null;
  address?: string;
  verification_status: string;
}

export interface DriverProfileInfo {
  driver_profile_id: string;
  company_id: string;
  company_name: string;
  full_name: string;
  phone_number: string;
  license_number?: string;
  license_type: string;
  license_expires_at: string;
}

export interface AuthMeData {
  user: AuthUser;
  company_membership?: CompanyMembership | null;
  driver_profile?: DriverProfileInfo | null;
  profile_completed: boolean;
  profile_status: string;
  profile_message?: string;
}

export interface RegisterPayload {
  username: string;
  email: string;
  password: string;
}

export interface LoginPayload {
  identifier: string;
  password: string;
}

export type AuthApiResult<T> =
  | {
      ok: true;
      status: number;
      message: string;
      data: T;
    }
  | {
      ok: false;
      status: number | null;
      code: string;
      message: string;
    };

interface RawBackendEnvelope<T> {
  success?: boolean;
  message?: string;
  data?: T;
  error?:
    | string
    | {
        code?: string;
      };
}

const AUTH_REQUEST_TIMEOUT_MS = 8000;

export async function authFetch<T>(
  path: string,
  options: {
    method: "GET" | "POST" | "PATCH";
    body?: unknown;
    signal?: AbortSignal;
    timeoutMs?: number;
  }
): Promise<AuthApiResult<T>> {
  const baseUrl = getBackendBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${baseUrl}${normalizedPath}`;
  const resolvedTimeoutMs =
    typeof options.timeoutMs === "number" &&
    Number.isFinite(options.timeoutMs) &&
    options.timeoutMs > 0
      ? options.timeoutMs
      : AUTH_REQUEST_TIMEOUT_MS;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), resolvedTimeoutMs);

  const onExternalAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
    };

    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const response = await fetch(url, {
      method: options.method,
      headers,
      credentials: "include",
      cache: "no-store",
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    let parsed: RawBackendEnvelope<T> | null = null;
    try {
      parsed = (await response.json()) as RawBackendEnvelope<T>;
    } catch {
      parsed = null;
    }

    if (!response.ok || !parsed || parsed.success === false) {
      const errorCode =
        typeof parsed?.error === "string"
          ? parsed.error
          : parsed?.error?.code;
      return {
        ok: false,
        status: response.status,
        code: errorCode ?? `HTTP_${response.status}`,
        message:
          parsed?.message ||
          `Permintaan gagal dengan status HTTP ${response.status}.`,
      };
    }

    return {
      ok: true,
      status: response.status,
      message: parsed.message || "Berhasil",
      data: (parsed.data !== undefined ? parsed.data : parsed) as T,
    };
  } catch (error: unknown) {
    const isAbort = error instanceof DOMException && error.name === "AbortError";

    return {
      ok: false,
      status: null,
      code: isAbort ? "REQUEST_TIMEOUT" : "NETWORK_ERROR",
      message: isAbort
        ? "Permintaan melebihi batas waktu. Periksa apakah backend Express.js berjalan."
        : "Tidak dapat terhubung ke server backend. Pastikan Express.js aktif di port 5000.",
    };
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener("abort", onExternalAbort);
  }
}

export function registerCompany(
  payload: RegisterPayload
): Promise<AuthApiResult<{ user: AuthUser }>> {
  return authFetch<{ user: AuthUser }>("/api/auth/register", {
    method: "POST",
    body: payload,
  });
}

export function loginUser(
  payload: LoginPayload
): Promise<AuthApiResult<{ user: AuthUser }>> {
  return authFetch<{ user: AuthUser }>("/api/auth/login", {
    method: "POST",
    body: payload,
  });
}

export function fetchCurrentUser(
  signal?: AbortSignal
): Promise<AuthApiResult<AuthMeData>> {
  return authFetch<AuthMeData>("/api/auth/me", {
    method: "GET",
    signal,
  });
}

export function logoutUser(): Promise<AuthApiResult<null>> {
  return authFetch<null>("/api/auth/logout", {
    method: "POST",
  });
}

export interface UpdateAccountPayload {
  username?: string;
  email?: string;
  current_password: string;
}

export function updateAccountCredentials(
  payload: UpdateAccountPayload
): Promise<AuthApiResult<{ user: AuthUser }>> {
  return authFetch<{ user: AuthUser }>("/api/auth/account", {
    method: "PATCH",
    body: payload,
  });
}

export interface ChangePasswordPayload {
  current_password: string;
  new_password: string;
  confirm_password: string;
}

export function changeAccountPassword(
  payload: ChangePasswordPayload
): Promise<AuthApiResult<{ user: AuthUser }>> {
  return authFetch<{ user: AuthUser }>("/api/auth/password", {
    method: "PATCH",
    body: payload,
  });
}
