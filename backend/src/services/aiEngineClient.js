const DEFAULT_AI_ENGINE_URL = "http://127.0.0.1:8000";
const DEFAULT_TIMEOUT_MS = 5000;

/**
 * Custom error untuk merepresentasikan kegagalan komunikasi ke AI Engine.
 */
export class AiEngineError extends Error {
  constructor(message, { statusCode = 502, code = "AI_ENGINE_ERROR", details = null } = {}) {
    super(message);
    this.name = "AiEngineError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * Mengambil base URL AI Engine dari environment variable dengan fallback default.
 * Dibaca secara dinamis agar selalu mengikuti konfigurasi dotenv yang sudah dimuat.
 */
export function getAiEngineBaseUrl() {
  const configuredUrl = process.env.AI_ENGINE_URL?.trim();
  const baseUrl = configuredUrl || DEFAULT_AI_ENGINE_URL;
  return baseUrl.replace(/\/+$/, "");
}

/**
 * Mengambil batas waktu request (ms) dari environment variable atau menggunakan default 5000 ms.
 */
function getTimeoutMs() {
  const parsed = Number(process.env.AI_ENGINE_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
}

/**
 * Mengirim permintaan GET ke endpoint internal AI Engine dengan timeout dan error handling.
 * @param {string} path - Path endpoint pada AI Engine (contoh: "/api/health").
 * @returns {Promise<{ statusCode: number, data: unknown }>}
 */
export async function requestAiEngine(path) {
  const baseUrl = getAiEngineBaseUrl();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const targetUrl = `${baseUrl}${normalizedPath}`;
  const timeoutMs = getTimeoutMs();

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(targetUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsedBody = null;

    if (rawText) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        parsedBody = rawText;
      }
    }

    if (!response.ok) {
      throw new AiEngineError(
        `AI Engine responded with HTTP ${response.status}`,
        {
          statusCode: 502,
          code: "AI_ENGINE_BAD_RESPONSE",
          details: {
            upstreamStatus: response.status,
            upstreamBody: parsedBody,
          },
        }
      );
    }

    if (parsedBody === null || typeof parsedBody !== "object") {
      throw new AiEngineError(
        "AI Engine returned an invalid JSON response",
        {
          statusCode: 502,
          code: "AI_ENGINE_INVALID_JSON",
        }
      );
    }

    return {
      statusCode: response.status,
      data: parsedBody,
    };
  } catch (error) {
    if (error instanceof AiEngineError) {
      throw error;
    }

    if (error?.name === "AbortError") {
      throw new AiEngineError(
        `Request to AI Engine timed out after ${timeoutMs}ms`,
        {
          statusCode: 504,
          code: "AI_ENGINE_TIMEOUT",
          details: { targetUrl, timeoutMs },
        }
      );
    }

    const causeCode = error?.cause?.code || error?.code || null;
    throw new AiEngineError(
      "AI Engine is unreachable or not running",
      {
        statusCode: 503,
        code: "AI_ENGINE_UNAVAILABLE",
        details: {
          targetUrl,
          reason: causeCode || error?.message || "Connection failed",
        },
      }
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Memeriksa status kesehatan AI Engine melalui GET /api/health.
 */
export async function checkAiEngineHealth() {
  return requestAiEngine("/api/health");
}
