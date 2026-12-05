import pg from "pg";

const { Pool } = pg;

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

/**
 * Membaca dan memvalidasi konfigurasi PostgreSQL dari environment variables.
 * Tidak menyimpan atau mencetak password ke log.
 */
function getDatabaseConfig() {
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

  return {
    host,
    port,
    database,
    user,
    password,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 3000,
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

  try {
    const result = await activePool.query("SELECT 1 AS ok");
    return {
      status: "connected",
      name: process.env.DB_NAME?.trim() || "unknown",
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
