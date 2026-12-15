import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import {
  closeDatabasePool,
  getDatabaseConfig,
  getDatabasePool,
} from "../src/config/database.js";
import {
  StorageConfigError,
  getContentTypeFromStorageKey,
  getS3Client,
  normalizeRelativeStorageKey,
  resolveStorageConfig,
} from "../src/config/storage.js";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT_DIR = path.resolve(SCRIPT_DIR, "..");
const DEFAULT_BACKEND_ENV_PATH = path.join(BACKEND_ROOT_DIR, ".env");
const DEFAULT_BACKEND_UPLOADS_DIR = path.join(BACKEND_ROOT_DIR, "uploads");

function computeSha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function isS3NotFound(error) {
  const code = error?.name || error?.Code || error?.code;
  const httpStatus = error?.$metadata?.httpStatusCode;
  return code === "NoSuchKey" || code === "NotFound" || httpStatus === 404;
}

function isLocalDbHost(hostname) {
  const normalized = String(hostname || "")
    .trim()
    .toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "[::1]" ||
    normalized.endsWith(".local")
  );
}

/**
 * Mengurai target database aktif secara aman tanpa pernah membuka atau mengembalikan
 * username, password, query secret, ataupun connection string penuh.
 * Prioritas mengikuti `getDatabaseConfig()`: `DATABASE_URL` mengalahkan `DB_*`.
 */
export function inspectDatabaseTarget() {
  const config = getDatabaseConfig();
  const databaseUrl = process.env.DATABASE_URL?.trim();

  if (databaseUrl) {
    const parsedUrl = new URL(databaseUrl);
    const host = parsedUrl.hostname?.trim() || "";
    const port = parsedUrl.port ? Number(parsedUrl.port) : 5432;
    const database = parsedUrl.pathname.replace(/^\/+/, "").trim();
    const isClearTarget =
      Boolean(host) && Number.isInteger(port) && port >= 1 && Boolean(database);
    const scope = isLocalDbHost(host) ? "local" : "remote";

    return {
      source: "DATABASE_URL",
      host: host || "unknown",
      port: Number.isInteger(port) ? port : null,
      database: database || "unknown",
      scope,
      ssl: Boolean(config.ssl),
      isClearTarget,
      masked: `postgresql://***@${host || "unknown"}:${Number.isInteger(port) ? port : "?"}/${database || "<missing-db>"} (${scope}, ssl=${Boolean(config.ssl)})`,
    };
  }

  const host = String(config.host || "").trim();
  const port = Number(config.port);
  const database = String(config.database || "").trim();
  const isClearTarget =
    Boolean(host) && Number.isInteger(port) && port >= 1 && Boolean(database);
  const scope = isLocalDbHost(host) ? "local" : "remote";

  return {
    source: "DB_ENV",
    host: host || "unknown",
    port: Number.isInteger(port) ? port : null,
    database: database || "unknown",
    scope,
    ssl: Boolean(config.ssl),
    isClearTarget,
    masked: `postgresql://***@${host || "unknown"}:${Number.isInteger(port) ? port : "?"}/${database || "<missing-db>"} (${scope}, ssl=${Boolean(config.ssl)})`,
  };
}

/**
 * Guard eksekusi migrasi:
 * - Menolak `--execute` jika konfigurasi target database tidak lengkap/tidak jelas.
 * - Mencegah `--execute` mengunggah ke bucket sambil membaca database lokal secara tidak sengaja,
 *   kecuali `allowLocalDb` diaktifkan secara eksplisit.
 */
export function assertSafeDatabaseTargetForExecute(
  databaseTarget,
  { allowLocalDb = false } = {}
) {
  if (!databaseTarget || !databaseTarget.isClearTarget) {
    throw new Error(
      "Refusing --execute: target database configuration is incomplete or unclear (missing hostname, port, or database name)."
    );
  }

  if (databaseTarget.scope === "local" && !allowLocalDb) {
    throw new Error(
      `Refusing --execute against local database target (${databaseTarget.masked}). Set DATABASE_URL in your shell to target Neon remote PostgreSQL, or pass --allow-local-db only for explicit local testing.`
    );
  }
}

/**
 * Menentukan root folder upload lokal secara aman.
 * Menggunakan `UPLOAD_STORAGE_DIR` bila diisi, atau `backend/uploads/` terlepas dari working directory.
 */
export function resolveMigrationUploadRootDir() {
  const configuredDir = process.env.UPLOAD_STORAGE_DIR?.trim();
  return configuredDir
    ? path.resolve(configuredDir)
    : DEFAULT_BACKEND_UPLOADS_DIR;
}

function resolveSafeLocalFilePath(uploadRootDir, relativeStorageKey) {
  const safeKey = normalizeRelativeStorageKey(relativeStorageKey);
  if (!safeKey) {
    return null;
  }

  const resolved = path.resolve(uploadRootDir, safeKey);
  const normalizedRoot = uploadRootDir.endsWith(path.sep)
    ? uploadRootDir
    : `${uploadRootDir}${path.sep}`;

  if (resolved !== uploadRootDir && !resolved.startsWith(normalizedRoot)) {
    return null;
  }

  return resolved;
}

async function streamBodyToBuffer(body) {
  if (!body) {
    throw new Error("S3 GetObject returned empty Body");
  }
  if (Buffer.isBuffer(body)) {
    return body;
  }
  if (body instanceof Uint8Array) {
    return Buffer.from(body);
  }
  if (typeof body.transformToByteArray === "function") {
    const bytes = await body.transformToByteArray();
    return Buffer.from(bytes);
  }
  if (typeof body[Symbol.asyncIterator] === "function") {
    const chunks = [];
    for await (const chunk of body) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }
  throw new Error("Unsupported S3 GetObject response Body stream");
}

/**
 * Mengunduh kembali objek menggunakan `GetObjectCommand` dan memverifikasi
 * ukuran byte aktual serta SHA-256 body hasil unduhan (tanpa mengandalkan ETag/metadata).
 */
async function verifyRemoteObjectContent(
  s3Client,
  bucket,
  key,
  expectedSizeBytes,
  expectedSha256
) {
  const getRes = await s3Client.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
    })
  );

  const downloadedBuffer = await streamBodyToBuffer(getRes?.Body);
  const actualSizeBytes = downloadedBuffer.length;
  const headerContentLength =
    getRes?.ContentLength !== undefined && getRes?.ContentLength !== null
      ? Number(getRes.ContentLength)
      : null;

  if (headerContentLength !== null && headerContentLength !== actualSizeBytes) {
    return {
      matches: false,
      actualSizeBytes,
      headerContentLength,
      actualSha256: computeSha256Hex(downloadedBuffer),
      reason: `S3 ContentLength header (${headerContentLength}) does not match downloaded body size (${actualSizeBytes})`,
    };
  }

  const actualSha256 = computeSha256Hex(downloadedBuffer);
  const sizeMatches =
    actualSizeBytes === expectedSizeBytes &&
    (headerContentLength === null || headerContentLength === expectedSizeBytes);
  const hashMatches = actualSha256 === expectedSha256;

  if (!sizeMatches || !hashMatches) {
    const diffs = [];
    if (!sizeMatches) {
      diffs.push(
        `size mismatch (expected ${expectedSizeBytes}, got ${actualSizeBytes}${
          headerContentLength !== null ? `, ContentLength=${headerContentLength}` : ""
        })`
      );
    }
    if (!hashMatches) {
      diffs.push(
        `SHA-256 mismatch (expected ${expectedSha256}, got ${actualSha256})`
      );
    }
    return {
      matches: false,
      actualSizeBytes,
      headerContentLength,
      actualSha256,
      reason: diffs.join("; "),
    };
  }

  return {
    matches: true,
    actualSizeBytes,
    headerContentLength,
    actualSha256,
    reason: null,
  };
}

/**
 * Mengambil seluruh record database yang memiliki storage key upload.
 * Tidak membaca/mengubah file yatim di luar record DB dan tidak melakukan write ke DB.
 */
async function fetchUploadRecordsFromDb(pool) {
  const [docsRes, reportsRes] = await Promise.all([
    pool.query(
      `SELECT id, company_id, document_type, file_url
       FROM company_documents
       ORDER BY uploaded_at ASC`
    ),
    pool.query(
      `SELECT id, trip_id, report_type, photo_url
       FROM trip_reports
       WHERE photo_url IS NOT NULL AND length(btrim(photo_url)) > 0
       ORDER BY reported_at ASC`
    ),
  ]);

  const entries = [];
  for (const row of docsRes.rows) {
    entries.push({
      table: "company_documents",
      recordId: row.id,
      parentId: row.company_id,
      label: row.document_type,
      storageKey: row.file_url,
    });
  }
  for (const row of reportsRes.rows) {
    entries.push({
      table: "trip_reports",
      recordId: row.id,
      parentId: row.trip_id,
      label: row.report_type,
      storageKey: row.photo_url,
    });
  }

  return entries;
}

function assertCompleteS3ConfigForExecute() {
  const config = resolveStorageConfig();
  if (config.mode !== "s3") {
    throw new StorageConfigError(
      "Execute mode requires complete S3 configuration (S3_BUCKET_NAME, AWS_ENDPOINT_URL_S3, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION)"
    );
  }
  return config;
}

/**
 * Menjalankan migrasi satu kali file upload lokal ke bucket Neon S3-compatible.
 * Default berjalan dalam mode dry-run tanpa upload maupun modifikasi apa pun.
 *
 * @param {{
 *   execute?: boolean,
 *   overwrite?: boolean,
 *   allowLocalDb?: boolean,
 *   enforceDatabaseGuard?: boolean,
 *   pool?: import("pg").Pool,
 *   databaseTarget?: ReturnType<typeof inspectDatabaseTarget>,
 *   uploadRootDir?: string,
 *   s3Client?: import("@aws-sdk/client-s3").S3Client,
 *   s3Config?: { mode: "s3", bucket: string, endpoint?: string, region?: string },
 *   onBeforeExecute?: (info: { databaseTarget: ReturnType<typeof inspectDatabaseTarget>, bucket: string }) => void
 * }} [options]
 */
export async function runLocalUploadsMigration(options = {}) {
  const execute = Boolean(options.execute);
  const overwrite = Boolean(options.overwrite);
  const allowLocalDb = Boolean(options.allowLocalDb);

  let databaseTarget = options.databaseTarget || null;
  if (!databaseTarget) {
    if (!options.pool || options.enforceDatabaseGuard) {
      databaseTarget = inspectDatabaseTarget();
    } else {
      databaseTarget = {
        source: "injected_pool",
        host: "injected-test-pool",
        port: null,
        database: "test_pool",
        scope: "remote",
        ssl: false,
        isClearTarget: true,
        masked: "postgresql://***@injected-test-pool/test_pool (remote, ssl=false)",
      };
    }
  }

  if (execute) {
    assertSafeDatabaseTargetForExecute(databaseTarget, { allowLocalDb });
  }

  let s3Config = null;
  let s3Client = null;
  if (execute) {
    s3Config = options.s3Config || assertCompleteS3ConfigForExecute();
    s3Client = options.s3Client || getS3Client(s3Config);
    if (typeof options.onBeforeExecute === "function") {
      options.onBeforeExecute({
        databaseTarget,
        bucket: s3Config.bucket,
      });
    }
  }

  const pool = options.pool || getDatabasePool();
  const uploadRootDir = options.uploadRootDir || resolveMigrationUploadRootDir();

  const dbRecords = await fetchUploadRecordsFromDb(pool);
  const items = [];
  const summary = {
    mode: execute ? "execute" : "dry-run",
    overwrite,
    database_target: databaseTarget,
    upload_root_dir: uploadRootDir,
    total_db_records: dbRecords.length,
    total_bytes: 0,
    ready_or_uploaded: 0,
    skipped_existing: 0,
    conflicts: 0,
    missing_local_file: 0,
    failed: 0,
  };

  for (const rec of dbRecords) {
    const safeKey = normalizeRelativeStorageKey(rec.storageKey);
    const localPath = safeKey
      ? resolveSafeLocalFilePath(uploadRootDir, safeKey)
      : null;
    const contentType = safeKey
      ? getContentTypeFromStorageKey(safeKey)
      : "application/octet-stream";

    if (!safeKey || !localPath) {
      summary.failed += 1;
      items.push({
        table: rec.table,
        recordId: rec.recordId,
        storageKey: rec.storageKey,
        status: "INVALID_KEY",
        sizeBytes: null,
        contentType,
        sha256: null,
      });
      continue;
    }

    let buffer;
    try {
      buffer = await fs.readFile(localPath);
    } catch {
      summary.missing_local_file += 1;
      items.push({
        table: rec.table,
        recordId: rec.recordId,
        storageKey: safeKey,
        status: "MISSING_LOCAL_FILE",
        sizeBytes: null,
        contentType,
        sha256: null,
      });
      continue;
    }

    const sizeBytes = buffer.length;
    const sha256 = computeSha256Hex(buffer);
    summary.total_bytes += sizeBytes;

    if (!execute) {
      summary.ready_or_uploaded += 1;
      items.push({
        table: rec.table,
        recordId: rec.recordId,
        storageKey: safeKey,
        status: "DRY_RUN_READY",
        sizeBytes,
        contentType,
        sha256,
      });
      continue;
    }

    try {
      let existingHead = null;
      try {
        existingHead = await s3Client.send(
          new HeadObjectCommand({
            Bucket: s3Config.bucket,
            Key: safeKey,
          })
        );
      } catch (headErr) {
        if (!isS3NotFound(headErr)) {
          throw headErr;
        }
      }

      if (existingHead && !overwrite) {
        const headLength =
          existingHead?.ContentLength !== undefined &&
          existingHead?.ContentLength !== null
            ? Number(existingHead.ContentLength)
            : null;

        const existingVerify = await verifyRemoteObjectContent(
          s3Client,
          s3Config.bucket,
          safeKey,
          sizeBytes,
          sha256
        );

        const headSizeMatches =
          headLength === null || headLength === sizeBytes;

        if (!headSizeMatches || !existingVerify.matches) {
          summary.conflicts += 1;
          summary.failed += 1;
          items.push({
            table: rec.table,
            recordId: rec.recordId,
            storageKey: safeKey,
            status: "CONFLICT_EXISTING_MISMATCH",
            sizeBytes,
            remoteSizeBytes: existingVerify.actualSizeBytes,
            contentType,
            sha256,
            remoteSha256: existingVerify.actualSha256,
            integrityVerified: false,
            error: !headSizeMatches
              ? `Existing S3 HeadObject ContentLength (${headLength}) does not match local file (${sizeBytes}); refusing automatic overwrite`
              : `Existing S3 object integrity mismatch (${existingVerify.reason}); refusing automatic overwrite`,
          });
          continue;
        }

        summary.skipped_existing += 1;
        items.push({
          table: rec.table,
          recordId: rec.recordId,
          storageKey: safeKey,
          status: "SKIPPED_EXISTING_VERIFIED",
          sizeBytes,
          remoteSizeBytes: existingVerify.actualSizeBytes,
          contentType,
          sha256,
          remoteSha256: existingVerify.actualSha256,
          integrityVerified: true,
        });
        continue;
      }

      await s3Client.send(
        new PutObjectCommand({
          Bucket: s3Config.bucket,
          Key: safeKey,
          Body: buffer,
          ContentType: contentType,
          Metadata: {
            "source-sha256": sha256,
          },
        })
      );

      const postUploadVerify = await verifyRemoteObjectContent(
        s3Client,
        s3Config.bucket,
        safeKey,
        sizeBytes,
        sha256
      );

      if (!postUploadVerify.matches) {
        throw new Error(
          `Post-upload read-back integrity verification failed: ${postUploadVerify.reason}`
        );
      }

      summary.ready_or_uploaded += 1;
      items.push({
        table: rec.table,
        recordId: rec.recordId,
        storageKey: safeKey,
        status: "UPLOADED_VERIFIED",
        sizeBytes,
        remoteSizeBytes: postUploadVerify.actualSizeBytes,
        contentType,
        sha256,
        remoteSha256: postUploadVerify.actualSha256,
        integrityVerified: true,
      });
    } catch (error) {
      summary.failed += 1;
      items.push({
        table: rec.table,
        recordId: rec.recordId,
        storageKey: safeKey,
        status: "FAILED",
        sizeBytes,
        contentType,
        sha256,
        integrityVerified: false,
        error: error?.message || "Unknown S3 migration error",
      });
    }
  }

  return { summary, items };
}

/**
 * Memuat file `.env` backend tanpa menimpa environment variable dari shell (`override: false`).
 */
export function loadMigrationEnv(envPath = DEFAULT_BACKEND_ENV_PATH) {
  dotenv.config({
    path: envPath,
    override: false,
    quiet: true,
  });
}

async function runCli() {
  loadMigrationEnv();

  const args = new Set(process.argv.slice(2));
  const execute = args.has("--execute");
  const overwrite = args.has("--overwrite");
  const allowLocalDb = args.has("--allow-local-db");

  try {
    const result = await runLocalUploadsMigration({
      execute,
      overwrite,
      allowLocalDb,
      onBeforeExecute: ({ databaseTarget, bucket }) => {
        console.error(
          `[migration] Target database: ${databaseTarget.masked} (source=${databaseTarget.source}) | Target S3 bucket: ${bucket} | overwrite=${overwrite}`
        );
      },
    });
    console.log(
      JSON.stringify(
        {
          mode: result.summary.mode,
          overwrite: result.summary.overwrite,
          database_target: result.summary.database_target,
          summary: result.summary,
          items: result.items,
        },
        null,
        2
      )
    );

    if (
      result.summary.failed > 0 ||
      result.summary.missing_local_file > 0
    ) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(
      `Migration ${execute ? "execute" : "dry-run"} failed: ${error?.message || "Unknown error"}`
    );
    process.exitCode = 1;
  } finally {
    await closeDatabasePool();
  }
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  await runCli();
}
