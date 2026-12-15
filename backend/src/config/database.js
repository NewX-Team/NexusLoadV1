import pg from "pg";

const { Pool } = pg;

const DEFAULT_LOCAL_POOL_MAX = 10;
const DEFAULT_CLOUD_POOL_MAX = 5;
const DEFAULT_IDLE_TIMEOUT_MS = 30000;
const DEFAULT_CONNECTION_TIMEOUT_MS = 10000;

let pool = null;

/**
 * Custom error untuk konfigurasi atau koneksi database yang aman ditampilkan.
 */
export class DatabaseError extends Error {
  constructor(message, { statusCode = 503, code = "DB_UNAVAILABLE" } = {}) {
    super(message);
    this.name = "DatabaseError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function parsePositiveInt(rawValue, fallbackValue, maxAllowed) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === "") {
    return fallbackValue;
  }
  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed) || parsed < 1 || (maxAllowed && parsed > maxAllowed)) {
    return fallbackValue;
  }
  return parsed;
}

function isLocalHostname(hostname) {
  const normalized = String(hostname || "").trim().toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]"
  );
}

function resolveSslConfig({ urlObj = null } = {}) {
  const rawSsl = process.env.DB_SSL?.trim().toLowerCase();

  if (rawSsl === "false" || rawSsl === "0" || rawSsl === "disable") {
    return undefined;
  }

  if (rawSsl === "true" || rawSsl === "1" || rawSsl === "require") {
    return { rejectUnauthorized: false };
  }

  if (urlObj) {
    const sslMode = urlObj.searchParams.get("sslmode")?.trim().toLowerCase();
    if (sslMode === "disable") {
      return undefined;
    }
    if (
      sslMode === "require" ||
      sslMode === "verify-ca" ||
      sslMode === "verify-full" ||
      !isLocalHostname(urlObj.hostname)
    ) {
      return { rejectUnauthorized: false };
    }
  }

  return undefined;
}

function extractDatabaseNameFromUrl(databaseUrl) {
  try {
    const parsed = new URL(databaseUrl);
    const name = parsed.pathname.replace(/^\/+/, "").trim();
    return name || "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * Membaca dan memvalidasi konfigurasi PostgreSQL dari environment variables.
 * Mendukung DATABASE_URL (Neon / cloud PostgreSQL dengan SSL) dan DB_* untuk pengembangan lokal/Docker.
 * Tidak menyimpan atau mencetak connection string maupun password ke log.
 */
export function getDatabaseConfig() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const connectionTimeoutMillis = parsePositiveInt(
    process.env.DB_CONNECTION_TIMEOUT_MS,
    DEFAULT_CONNECTION_TIMEOUT_MS,
    120000
  );

  if (databaseUrl) {
    let parsedUrl;
    try {
      parsedUrl = new URL(databaseUrl);
    } catch {
      throw new DatabaseError("Invalid DATABASE_URL configuration", {
        statusCode: 503,
        code: "DB_CONFIG_INVALID",
      });
    }

    if (
      parsedUrl.protocol !== "postgres:" &&
      parsedUrl.protocol !== "postgresql:"
    ) {
      throw new DatabaseError("Invalid DATABASE_URL protocol", {
        statusCode: 503,
        code: "DB_CONFIG_INVALID",
      });
    }

    const ssl = resolveSslConfig({ urlObj: parsedUrl });
    const max = parsePositiveInt(
      process.env.DB_POOL_MAX,
      DEFAULT_CLOUD_POOL_MAX,
      50
    );

    return {
      connectionString: databaseUrl,
      ...(ssl ? { ssl } : {}),
      max,
      idleTimeoutMillis: DEFAULT_IDLE_TIMEOUT_MS,
      connectionTimeoutMillis,
    };
  }

  const host = process.env.DB_HOST?.trim();
  const portRaw = process.env.DB_PORT?.trim();
  const database = process.env.DB_NAME?.trim();
  const user = process.env.DB_USER?.trim();
  const password = process.env.DB_PASSWORD;

  const missingVars = [];
  if (!host) missingVars.push("DB_HOST");
  if (!portRaw) missingVars.push("DB_PORT");
  if (!database) missingVars.push("DB_NAME");
  if (!user) missingVars.push("DB_USER");
  if (!password) missingVars.push("DB_PASSWORD");

  if (missingVars.length > 0) {
    throw new DatabaseError(
      `Database configuration is incomplete (missing: ${missingVars.join(", ")})`,
      { statusCode: 503, code: "DB_CONFIG_MISSING" }
    );
  }

  const port = Number(portRaw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new DatabaseError("Invalid DB_PORT configuration", {
      statusCode: 503,
      code: "DB_CONFIG_INVALID",
    });
  }

  const ssl = resolveSslConfig();
  const max = parsePositiveInt(
    process.env.DB_POOL_MAX,
    DEFAULT_LOCAL_POOL_MAX,
    50
  );

  return {
    host,
    port,
    database,
    user,
    password,
    ...(ssl ? { ssl } : {}),
    max,
    idleTimeoutMillis: DEFAULT_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis,
  };
}

/**
 * Mengembalikan instance PostgreSQL Pool singleton (lazy initialization).
 */
export function getDatabasePool() {
  if (!pool) {
    const config = getDatabaseConfig();
    pool = new Pool(config);

    pool.on("error", (err) => {
      console.error("Unexpected PostgreSQL pool error:", err?.message || "Unknown error");
    });
  }

  return pool;
}

/**
 * Memeriksa koneksi ke PostgreSQL dengan query sederhana SELECT 1.
 */
export async function checkDatabaseHealth() {
  const activePool = getDatabasePool();
  const databaseUrl = process.env.DATABASE_URL?.trim();

  try {
    const result = await activePool.query("SELECT 1 AS ok");
    return {
      status: "connected",
      name:
        process.env.DB_NAME?.trim() ||
        (databaseUrl ? extractDatabaseNameFromUrl(databaseUrl) : "unknown"),
      checkPassed: result.rows?.[0]?.ok === 1,
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    if (error instanceof DatabaseError) {
      throw error;
    }

    const safeCode =
      error?.code ||
      error?.errors?.[0]?.code ||
      "DB_CONNECTION_ERROR";

    throw new DatabaseError(
      "PostgreSQL database is unreachable or failed to respond",
      {
        statusCode: 503,
        code: safeCode,
      }
    );
  }
}

/**
 * Menutup semua koneksi di dalam PostgreSQL pool secara bersih.
 */
export async function closeDatabasePool() {
  if (pool) {
    const currentPool = pool;
    pool = null;
    await currentPool.end();
  }
}
