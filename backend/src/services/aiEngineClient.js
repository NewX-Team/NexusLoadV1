const DEFAULT_AI_ENGINE_URL = "http://127.0.0.1:8000";
const DEFAULT_TIMEOUT_MS = 5000;
export const DEFAULT_AI_ENGINE_MODEL_VERSION = "v1";
export const ALLOWED_AI_ENGINE_MODEL_VERSIONS = ["v1", "v2", "v3"];
export const MAX_OPPORTUNITY_SCORE_BATCH_SIZE = 100;

/**
 * Custom error untuk merepresentasikan kegagalan komunikasi ke AI Engine.
 */
export class AiEngineError extends Error {
  constructor(
    message,
    { statusCode = 502, code = "AI_ENGINE_ERROR", details = null } = {}
  ) {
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
 * Menentukan dan memvalidasi versi selector model AI Engine ('v1', 'v2', atau 'v3').
 * Jika tidak diatur, default tetap 'v1'. Nilai di luar 'v1'/'v2'/'v3' ditolak secara eksplisit.
 *
 * @param {string | undefined | null} [explicitVersion]
 * @returns {"v1" | "v2" | "v3"}
 */
export function getAiEngineModelVersion(explicitVersion) {
  const rawValue =
    explicitVersion !== undefined && explicitVersion !== null
      ? explicitVersion
      : process.env.AI_ENGINE_MODEL_VERSION;

  if (rawValue === undefined || rawValue === null) {
    return DEFAULT_AI_ENGINE_MODEL_VERSION;
  }

  if (typeof rawValue !== "string") {
    throw new AiEngineError(
      `Invalid AI_ENGINE_MODEL_VERSION configuration. Allowed values: ${ALLOWED_AI_ENGINE_MODEL_VERSIONS.join(", ")}`,
      {
        statusCode: 500,
        code: "AI_ENGINE_INVALID_MODEL_VERSION",
        details: {
          configuredVersion: rawValue,
          allowedVersions: ALLOWED_AI_ENGINE_MODEL_VERSIONS,
        },
      }
    );
  }

  const trimmed = rawValue.trim();
  if (trimmed === "") {
    return DEFAULT_AI_ENGINE_MODEL_VERSION;
  }

  const normalized = trimmed.toLowerCase();
  if (!ALLOWED_AI_ENGINE_MODEL_VERSIONS.includes(normalized)) {
    throw new AiEngineError(
      `Invalid AI_ENGINE_MODEL_VERSION '${trimmed}'. Allowed values: ${ALLOWED_AI_ENGINE_MODEL_VERSIONS.join(", ")}`,
      {
        statusCode: 500,
        code: "AI_ENGINE_INVALID_MODEL_VERSION",
        details: {
          configuredVersion: trimmed,
          allowedVersions: ALLOWED_AI_ENGINE_MODEL_VERSIONS,
        },
      }
    );
  }

  return normalized;
}

/**
 * Mengembalikan path endpoint scoring FastAPI sesuai selector versi model ('v1', 'v2', atau 'v3').
 *
 * @param {"v1" | "v2" | "v3"} [modelVersion]
 * @returns {string}
 */
export function getAiEngineScorePath(modelVersion) {
  const resolved = getAiEngineModelVersion(modelVersion);
  if (resolved === "v3") {
    return "/api/opportunities/score?version=v3";
  }
  if (resolved === "v2") {
    return "/api/opportunities/score?version=v2";
  }
  return "/api/opportunities/score";
}

/**
 * Mengirim permintaan HTTP (GET/POST JSON) ke endpoint internal AI Engine dengan timeout dan error handling.
 * @param {string} path - Path endpoint pada AI Engine (contoh: "/api/health").
 * @param {{ method?: "GET" | "POST", body?: unknown, baseUrl?: string }} [options]
 * @returns {Promise<{ statusCode: number, data: unknown }>}
 */
export async function requestAiEngine(path, options = {}) {
  const baseUrl = (options.baseUrl || getAiEngineBaseUrl()).replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const targetUrl = `${baseUrl}${normalizedPath}`;
  const timeoutMs = getTimeoutMs();
  const method = options.method || "GET";

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const headers = {
    Accept: "application/json",
  };

  let bodyString;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    bodyString = JSON.stringify(options.body);
  }

  try {
    const response = await fetch(targetUrl, {
      method,
      headers,
      body: bodyString,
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
          statusCode: response.status === 503 ? 503 : 502,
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

function validateScoreResponsePayload(data, sentIdsSet) {
  if (
    !data ||
    typeof data !== "object" ||
    data.success !== true ||
    typeof data.model_version !== "string" ||
    !data.model_version.trim() ||
    !Array.isArray(data.candidates)
  ) {
    throw new AiEngineError(
      "AI Engine opportunity score response has invalid contract structure",
      {
        statusCode: 502,
        code: "AI_ENGINE_INVALID_CONTRACT",
      }
    );
  }

  const seenReturned = new Set();
  for (const item of data.candidates) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.candidate_id !== "string" ||
      !sentIdsSet.has(item.candidate_id) ||
      seenReturned.has(item.candidate_id) ||
      typeof item.opportunity_suitability_score !== "number" ||
      !Number.isFinite(item.opportunity_suitability_score) ||
      item.opportunity_suitability_score < 0 ||
      item.opportunity_suitability_score > 1
    ) {
      throw new AiEngineError(
        "AI Engine returned invalid candidate score payload",
        {
          statusCode: 502,
          code: "AI_ENGINE_INVALID_CONTRACT",
        }
      );
    }
    seenReturned.add(item.candidate_id);
  }

  if (seenReturned.size !== sentIdsSet.size) {
    throw new AiEngineError(
      "AI Engine did not return scores for all submitted candidates",
      {
        statusCode: 502,
        code: "AI_ENGINE_INCOMPLETE_RESPONSE",
      }
    );
  }
}

/**
 * Mengirim kandidat backhaul ke FastAPI scoring endpoint sesuai AI_ENGINE_MODEL_VERSION ('v1' default atau 'v2').
 * Melakukan chunking otomatis maksimal 100 kandidat per request, menggabungkan hasil,
 * dan mengurutkan ulang peringkat global secara deterministik (score desc, candidate_id asc).
 * Tidak pernah diam-diam fallback ke v1 apabila v2 dipilih dan gagal.
 *
 * @param {Array<Record<string, unknown>>} candidates
 * @param {{ baseUrl?: string, modelVersion?: string }} [options]
 */
export async function scoreBackhaulOpportunities(candidates, options = {}) {
  const selectedSelector = getAiEngineModelVersion(options.modelVersion);
  const scorePath = getAiEngineScorePath(selectedSelector);

  if (!Array.isArray(candidates) || candidates.length === 0) {
    return {
      requested_version_selector: selectedSelector,
      model_version: null,
      model_type: null,
      dataset_type: "synthetic",
      scoring_semantics: "opportunity_suitability_score",
      warnings: [],
      candidates: [],
    };
  }

  const mergedCandidates = [];
  const mergedWarnings = [];
  let modelVersion = null;
  let modelType = null;
  let datasetType = "synthetic";
  let scoringSemantics = "opportunity_suitability_score";

  for (let i = 0; i < candidates.length; i += MAX_OPPORTUNITY_SCORE_BATCH_SIZE) {
    const batch = candidates.slice(i, i + MAX_OPPORTUNITY_SCORE_BATCH_SIZE);
    const sentIds = new Set(batch.map((c) => c.candidate_id));

    const { data } = await requestAiEngine(scorePath, {
      method: "POST",
      body: { candidates: batch },
      baseUrl: options.baseUrl,
    });

    validateScoreResponsePayload(data, sentIds);

    modelVersion = data.model_version.trim();
    modelType =
      typeof data.model_type === "string" && data.model_type.trim()
        ? data.model_type.trim()
        : null;
    datasetType = data.dataset_type || "synthetic";
    scoringSemantics = data.scoring_semantics || "opportunity_suitability_score";

    if (Array.isArray(data.warnings)) {
      mergedWarnings.push(...data.warnings);
    }

    for (const scored of data.candidates) {
      mergedCandidates.push({
        candidate_id: scored.candidate_id,
        opportunity_suitability_score: scored.opportunity_suitability_score,
        warnings: Array.isArray(scored.warnings) ? scored.warnings : [],
      });
    }
  }

  // Urutkan ulang secara deterministik di antara seluruh batch
  mergedCandidates.sort((a, b) => {
    if (b.opportunity_suitability_score !== a.opportunity_suitability_score) {
      return b.opportunity_suitability_score - a.opportunity_suitability_score;
    }
    return a.candidate_id.localeCompare(b.candidate_id);
  });

  const rankedCandidates = mergedCandidates.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));

  return {
    requested_version_selector: selectedSelector,
    model_version: modelVersion,
    model_type: modelType,
    dataset_type: datasetType,
    scoring_semantics: scoringSemantics,
    warnings: mergedWarnings,
    candidates: rankedCandidates,
  };
}
