export interface BackendHealthPayload {
  success: boolean;
  message: string;
}

export interface AiEngineDetails {
  status: string;
  service: string;
  version: string;
  timestamp: string;
}

export interface AiEngineHealthPayload {
  success: boolean;
  message: string;
  aiEngine?: AiEngineDetails;
  error?: {
    code?: string;
    details?: Record<string, unknown> | null;
  };
}

export type ConnectionState = "loading" | "healthy" | "error";

export interface ServiceCheckResult<T> {
  state: ConnectionState;
  httpStatus: number | null;
  endpointUrl: string;
  message: string;
  data: T | null;
  errorCode: string | null;
  checkedAt: string | null;
}

const DEFAULT_BACKEND_URL = "http://localhost:5000";
const REQUEST_TIMEOUT_MS = 65000;

export function getBackendBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_API_PROXY_ACTIVE === "true") {
    return "";
  }

  const raw = process.env.NEXT_PUBLIC_BACKEND_URL?.trim();
  if (raw) {
    return raw.replace(/\/+$/, "");
  }

  if (process.env.NODE_ENV === "production") {
    return "";
  }

  return DEFAULT_BACKEND_URL;
}

async function fetchJsonWithTimeout<T extends { success?: boolean; message?: string; error?: { code?: string } }>(
  path: string,
  signal?: AbortSignal
): Promise<ServiceCheckResult<T>> {
  const baseUrl = getBackendBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const endpointUrl = `${baseUrl}${normalizedPath}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const response = await fetch(endpointUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      cache: "no-store",
      signal: controller.signal,
    });

    const checkedAt = new Date().toISOString();
    let parsed: T | null = null;

    try {
      parsed = (await response.json()) as T;
    } catch {
      parsed = null;
    }

    if (!response.ok || !parsed || parsed.success === false) {
      return {
        state: "error",
        httpStatus: response.status,
        endpointUrl,
        message:
          parsed?.message ||
          `Server merespons dengan status HTTP ${response.status}`,
        data: parsed,
        errorCode: parsed?.error?.code ?? `HTTP_${response.status}`,
        checkedAt,
      };
    }

    return {
      state: "healthy",
      httpStatus: response.status,
      endpointUrl,
      message: parsed.message || "Koneksi berhasil",
      data: parsed,
      errorCode: null,
      checkedAt,
    };
  } catch (error: unknown) {
    const checkedAt = new Date().toISOString();
    const isAbort = error instanceof DOMException && error.name === "AbortError";

    return {
      state: "error",
      httpStatus: null,
      endpointUrl,
      message: isAbort
        ? `Permintaan timeout setelah ${REQUEST_TIMEOUT_MS / 1000} detik. Pastikan server backend aktif.`
        : "Tidak dapat menghubungi server backend. Pastikan Express.js berjalan pada port yang benar.",
      data: null,
      errorCode: isAbort ? "REQUEST_TIMEOUT" : "NETWORK_ERROR",
      checkedAt,
    };
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener("abort", onExternalAbort);
  }
}

export function checkBackendHealth(
  signal?: AbortSignal
): Promise<ServiceCheckResult<BackendHealthPayload>> {
  return fetchJsonWithTimeout<BackendHealthPayload>("/api/health", signal);
}

export function checkAiEngineHealth(
  signal?: AbortSignal
): Promise<ServiceCheckResult<AiEngineHealthPayload>> {
  return fetchJsonWithTimeout<AiEngineHealthPayload>("/api/ai/health", signal);
}
