const DEFAULT_AI_ENGINE_URL = "http://127.0.0.1:8000";
const DEFAULT_TIMEOUT_MS = 120000;
export const DEFAULT_AI_ENGINE_MODEL_VERSION = "v1";
export const ALLOWED_AI_ENGINE_MODEL_VERSIONS = ["v1", "v2", "v3", "v3b"];
export const MAX_OPPORTUNITY_SCORE_BATCH_SIZE = 100;

export const V3B_MODEL_VERSION = "3.1.0";
export const V3B_SCORING_SEMANTICS = "opportunity_suitability_score";
export const V3B_TARGET_SEMANTICS = "simulated_operational_suitability";
export const V3B_RISK_FLAG_VERSION = "1.0.0";
const ALLOWED_V3B_RISK_FLAG_CODES = new Set([
  "INSPECTION_NEEDS_ATTENTION",
  "TIGHT_DEADLINE_RISK",
  "EXTREME_UTILIZATION_95PLUS",
  "LONG_IDLE_TURNAROUND",
  "WEIGHT_VOLUME_IMBALANCE",
]);
const ALLOWED_V3B_RISK_SEVERITIES = new Set(["low", "medium", "high", "critical"]);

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
 * Mengambil batas waktu request (ms) dari environment variable atau menggunakan default 120000 ms
 * agar cold start AI Engine pada instance gratis tetap tertangani.
 */
function getTimeoutMs() {
  const parsed = Number(process.env.AI_ENGINE_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
}

/**
 * Menentukan dan memvalidasi versi selector model AI Engine ('v1', 'v2', 'v3', atau 'v3b').
 * Jika tidak diatur, default tetap 'v1'. Nilai di luar daftar yang diizinkan ditolak secara eksplisit.
 *
 * @param {string | undefined | null} [explicitVersion]
 * @returns {"v1" | "v2" | "v3" | "v3b"}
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
 * Mengembalikan path endpoint scoring FastAPI sesuai selector versi model ('v1', 'v2', 'v3', atau 'v3b').
 *
 * @param {"v1" | "v2" | "v3" | "v3b"} [modelVersion]
 * @returns {string}
 */
export function getAiEngineScorePath(modelVersion) {
  const resolved = getAiEngineModelVersion(modelVersion);
  if (resolved === "v3b") {
    return "/api/opportunities/score?version=v3b";
  }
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

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validateV3bRiskFlag(flag) {
  if (!isPlainObject(flag)) {
    return false;
  }
  if (
    typeof flag.code !== "string" ||
    !ALLOWED_V3B_RISK_FLAG_CODES.has(flag.code)
  ) {
    return false;
  }
  if (
    typeof flag.severity !== "string" ||
    !ALLOWED_V3B_RISK_SEVERITIES.has(flag.severity)
  ) {
    return false;
  }
  if (typeof flag.title !== "string" || !flag.title.trim()) {
    return false;
  }
  if (typeof flag.description !== "string" || !flag.description.trim()) {
    return false;
  }
  if (!isPlainObject(flag.evidence) || !isPlainObject(flag.threshold)) {
    return false;
  }
  if (flag.flag_version !== V3B_RISK_FLAG_VERSION) {
    return false;
  }
  return true;
}

function validateScoreResponsePayload(data, sentIdsSet, selectedSelector = "v1") {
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

  const isV3b = selectedSelector === "v3b";
  if (isV3b) {
    if (
      data.model_version.trim() !== V3B_MODEL_VERSION ||
      data.scoring_semantics !== V3B_SCORING_SEMANTICS ||
      data.target_semantics !== V3B_TARGET_SEMANTICS ||
      data.risk_flag_version !== V3B_RISK_FLAG_VERSION
    ) {
      throw new AiEngineError(
        "AI Engine V3B score response is missing required V3B version or semantics metadata",
        {
          statusCode: 502,
          code: "AI_ENGINE_INVALID_CONTRACT",
        }
      );
    }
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

    if (isV3b) {
      if (
        !Array.isArray(item.risk_flags) ||
        !Number.isInteger(item.risk_flag_count) ||
        item.risk_flag_count < 0 ||
        item.risk_flag_count !== item.risk_flags.length ||
        !item.risk_flags.every(validateV3bRiskFlag)
      ) {
        throw new AiEngineError(
          "AI Engine V3B candidate payload is missing valid risk_flags or risk_flag_count",
          {
            statusCode: 502,
            code: "AI_ENGINE_INVALID_CONTRACT",
          }
        );
      }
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
 * Mengirim kandidat backhaul ke FastAPI scoring endpoint sesuai AI_ENGINE_MODEL_VERSION ('v1' default, 'v2', 'v3', atau 'v3b').
 * Melakukan chunking otomatis maksimal 100 kandidat per request, menggabungkan hasil,
 * dan mengurutkan ulang peringkat global secara deterministik (score desc, candidate_id asc).
 * Tidak pernah diam-diam fallback ke versi lain apabila model terpilih gagal.
 *
 * @param {Array<Record<string, unknown>>} candidates
 * @param {{ baseUrl?: string, modelVersion?: string }} [options]
 */
export async function scoreBackhaulOpportunities(candidates, options = {}) {
  const selectedSelector = getAiEngineModelVersion(options.modelVersion);
  const scorePath = getAiEngineScorePath(selectedSelector);
  const isV3b = selectedSelector === "v3b";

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
  let targetSemantics = null;
  let riskFlagVersion = null;

  for (let i = 0; i < candidates.length; i += MAX_OPPORTUNITY_SCORE_BATCH_SIZE) {
    const batch = candidates.slice(i, i + MAX_OPPORTUNITY_SCORE_BATCH_SIZE);
    const sentIds = new Set(batch.map((c) => c.candidate_id));

    const { data } = await requestAiEngine(scorePath, {
      method: "POST",
      body: { candidates: batch },
      baseUrl: options.baseUrl,
    });

    validateScoreResponsePayload(data, sentIds, selectedSelector);

    modelVersion = data.model_version.trim();
    modelType =
      typeof data.model_type === "string" && data.model_type.trim()
        ? data.model_type.trim()
        : null;
    datasetType = data.dataset_type || "synthetic";
    scoringSemantics = data.scoring_semantics || "opportunity_suitability_score";
    if (isV3b) {
      targetSemantics = data.target_semantics;
      riskFlagVersion = data.risk_flag_version;
    }

    if (Array.isArray(data.warnings)) {
      mergedWarnings.push(...data.warnings);
    }

    for (const scored of data.candidates) {
      const candidateItem = {
        candidate_id: scored.candidate_id,
        opportunity_suitability_score: scored.opportunity_suitability_score,
        warnings: Array.isArray(scored.warnings) ? scored.warnings : [],
      };
      if (isV3b) {
        candidateItem.risk_flags = scored.risk_flags.map((flag) => ({ ...flag }));
        candidateItem.risk_flag_count = scored.risk_flag_count;
      }
      mergedCandidates.push(candidateItem);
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

  const result = {
    requested_version_selector: selectedSelector,
    model_version: modelVersion,
    model_type: modelType,
    dataset_type: datasetType,
    scoring_semantics: scoringSemantics,
    warnings: mergedWarnings,
    candidates: rankedCandidates,
  };
  if (isV3b) {
    result.target_semantics = targetSemantics;
    result.risk_flag_version = riskFlagVersion;
  }
  return result;
}
