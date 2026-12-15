import crypto from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export const MAX_DOCUMENT_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const REQUIRED_S3_ENV_VARS = [
  "S3_BUCKET_NAME",
  "AWS_ENDPOINT_URL_S3",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_REGION",
];

const ALLOWED_FILE_SPECS = [
  {
    ext: ".pdf",
    mimeTypes: ["application/pdf"],
    matchesMagic: (buf) =>
      buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-",
  },
  {
    ext: ".jpg",
    mimeTypes: ["image/jpeg", "image/jpg"],
    matchesMagic: (buf) =>
      buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  {
    ext: ".png",
    mimeTypes: ["image/png"],
    matchesMagic: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a,
  },
];

const MIME_BY_EXT = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
};

export class StorageConfigError extends Error {
  constructor(message, { statusCode = 500, code = "STORAGE_CONFIG_ERROR" } = {}) {
    super(message);
    this.name = "StorageConfigError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class StorageOperationError extends Error {
  constructor(message, { statusCode = 502, code = "STORAGE_OPERATION_FAILED" } = {}) {
    super(message);
    this.name = "StorageOperationError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

let cachedS3Client = null;
let cachedS3ConfigFingerprint = null;
let testS3ClientFactory = null;

/**
 * Mengatur factory S3Client khusus untuk pengujian unit terisolasi (mock S3).
 */
export function setS3ClientFactoryForTests(factory) {
  testS3ClientFactory = typeof factory === "function" ? factory : null;
  cachedS3Client = null;
  cachedS3ConfigFingerprint = null;
}

export function resetStorageClientForTests() {
  testS3ClientFactory = null;
  cachedS3Client = null;
  cachedS3ConfigFingerprint = null;
}

function readS3EnvironmentValues() {
  const values = {
    bucket: process.env.S3_BUCKET_NAME?.trim() || "",
    endpoint: process.env.AWS_ENDPOINT_URL_S3?.trim() || "",
    accessKeyId: process.env.AWS_ACCESS_KEY_ID?.trim() || "",
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY?.trim() || "",
    region: process.env.AWS_REGION?.trim() || "",
  };

  const envMap = [
    ["S3_BUCKET_NAME", values.bucket],
    ["AWS_ENDPOINT_URL_S3", values.endpoint],
    ["AWS_ACCESS_KEY_ID", values.accessKeyId],
    ["AWS_SECRET_ACCESS_KEY", values.secretAccessKey],
    ["AWS_REGION", values.region],
  ];

  const presentVars = envMap.filter(([, val]) => Boolean(val)).map(([key]) => key);
  const missingVars = envMap.filter(([, val]) => !val).map(([key]) => key);

  return { values, presentVars, missingVars };
}

/**
 * Menentukan mode penyimpanan backend ('local' atau 's3').
 * - NODE_ENV=production wajib memiliki seluruh konfigurasi S3 lengkap (dilarang fallback lokal).
 * - Konfigurasi S3 parsial di environment mana pun ditolak secara eksplisit.
 */
export function resolveStorageConfig() {
  const isProduction = process.env.NODE_ENV === "production";
  const { values, presentVars, missingVars } = readS3EnvironmentValues();

  if (isProduction) {
    if (missingVars.length > 0) {
      throw new StorageConfigError(
        `Object storage configuration is incomplete for production (missing: ${missingVars.join(", ")})`
      );
    }
  } else {
    if (presentVars.length === 0) {
      return { mode: "local" };
    }
    if (missingVars.length > 0) {
      throw new StorageConfigError(
        `Partial S3 object storage configuration detected (missing: ${missingVars.join(", ")})`
      );
    }
  }

  let parsedEndpoint;
  try {
    parsedEndpoint = new URL(values.endpoint);
  } catch {
    throw new StorageConfigError("Invalid AWS_ENDPOINT_URL_S3 URL format");
  }

  if (
    (parsedEndpoint.protocol !== "https:" && parsedEndpoint.protocol !== "http:") ||
    parsedEndpoint.username ||
    parsedEndpoint.password
  ) {
    throw new StorageConfigError(
      "Invalid AWS_ENDPOINT_URL_S3 configuration (must be http/https without embedded credentials)"
    );
  }

  return {
    mode: "s3",
    bucket: values.bucket,
    endpoint: values.endpoint.replace(/\/+$/, ""),
    region: values.region,
    accessKeyId: values.accessKeyId,
    secretAccessKey: values.secretAccessKey,
    forcePathStyle: true,
  };
}

export function getS3Client(storageConfig = resolveStorageConfig()) {
  if (storageConfig.mode !== "s3") {
    throw new StorageConfigError("S3 client requested while storage mode is local");
  }

  const fingerprint = crypto
    .createHash("sha256")
    .update(
      JSON.stringify([
        storageConfig.bucket,
        storageConfig.endpoint,
        storageConfig.region,
        storageConfig.accessKeyId,
        storageConfig.secretAccessKey,
        Boolean(testS3ClientFactory),
      ])
    )
    .digest("hex");

  if (!cachedS3Client || cachedS3ConfigFingerprint !== fingerprint) {
    if (testS3ClientFactory) {
      cachedS3Client = testS3ClientFactory(storageConfig);
    } else {
      cachedS3Client = new S3Client({
        endpoint: storageConfig.endpoint,
        region: storageConfig.region,
        credentials: {
          accessKeyId: storageConfig.accessKeyId,
          secretAccessKey: storageConfig.secretAccessKey,
        },
        forcePathStyle: true,
      });
    }
    cachedS3ConfigFingerprint = fingerprint;
  }

  return cachedS3Client;
}

/**
 * Mengambil root folder penyimpanan file upload lokal (development).
 */
export function getUploadRootDir() {
  const configuredDir = process.env.UPLOAD_STORAGE_DIR?.trim();
  return configuredDir
    ? path.resolve(configuredDir)
    : path.resolve(process.cwd(), "uploads");
}

/**
 * Memvalidasi format file berdasarkan ekstensi, MIME type, dan signature byte (magic bytes).
 */
export function detectAndValidateFileFormat(file) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    return null;
  }

  const originalExt = path.extname(file.originalname || "").toLowerCase();
  const mime = (file.mimetype || "").toLowerCase();

  for (const spec of ALLOWED_FILE_SPECS) {
    const extAllowed =
      spec.ext === ".jpg"
        ? originalExt === ".jpg" || originalExt === ".jpeg"
        : originalExt === spec.ext;

    const mimeAllowed = spec.mimeTypes.includes(mime);

    if (extAllowed && mimeAllowed && spec.matchesMagic(file.buffer)) {
      return {
        extension: originalExt === ".jpeg" ? ".jpeg" : spec.ext,
        contentType: MIME_BY_EXT[originalExt] || spec.mimeTypes[0],
      };
    }
  }

  return null;
}

/**
 * Memvalidasi format gambar saja (JPG, JPEG, PNG) untuk foto bukti laporan perjalanan.
 */
export function detectAndValidateImageFormat(file) {
  const detected = detectAndValidateFileFormat(file);
  if (!detected) return null;

  if (detected.extension === ".pdf") {
    return null;
  }

  return detected;
}

/**
 * Menormalkan relative storage key dan menolak pola traversal berbahaya.
 */
export function normalizeRelativeStorageKey(storageKey) {
  if (typeof storageKey !== "string") return null;
  const normalized = storageKey.replace(/\\/g, "/").trim();
  if (
    !normalized ||
    normalized.includes("\0") ||
    normalized.startsWith("/") ||
    path.posix.isAbsolute(normalized)
  ) {
    return null;
  }

  const segments = normalized.split("/");
  if (segments.some((seg) => seg === "" || seg === "." || seg === "..")) {
    return null;
  }

  return normalized;
}

async function saveBufferToStorage(storageKey, buffer, contentType) {
  const config = resolveStorageConfig();

  if (config.mode === "s3") {
    const client = getS3Client(config);
    const resolvedContentType =
      contentType || getContentTypeFromStorageKey(storageKey);

    try {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: storageKey,
          Body: buffer,
          ContentType: resolvedContentType,
        })
      );
    } catch (error) {
      throw new StorageOperationError(
        `Failed to upload object to S3 storage (${error?.name || "S3Error"})`,
        { statusCode: 502, code: "STORAGE_WRITE_FAILED" }
      );
    }
    return storageKey;
  }

  const targetPath = resolveSafeUploadPath(storageKey);
  if (!targetPath) {
    throw new StorageOperationError("Invalid upload storage key", {
      statusCode: 400,
      code: "INVALID_STORAGE_KEY",
    });
  }

  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, buffer);
  return storageKey;
}

/**
 * Menyimpan file dokumen perusahaan ke storage aktif dan mengembalikan relative storage key.
 */
export async function saveCompanyDocumentFile(
  companyId,
  file,
  extension,
  contentType
) {
  const fileName = `${crypto.randomUUID()}${extension}`;
  const storageKey = path.posix.join("company-documents", companyId, fileName);
  const safeKey = normalizeRelativeStorageKey(storageKey);
  if (!safeKey) {
    throw new StorageOperationError("Invalid company document storage key", {
      statusCode: 400,
      code: "INVALID_STORAGE_KEY",
    });
  }
  return saveBufferToStorage(safeKey, file.buffer, contentType);
}

/**
 * Menyimpan foto laporan perjalanan ke storage aktif dan mengembalikan relative storage key.
 */
export async function saveTripReportPhoto(
  tripId,
  file,
  extension,
  contentType
) {
  const fileName = `${crypto.randomUUID()}${extension}`;
  const storageKey = path.posix.join("trip-reports", tripId, fileName);
  const safeKey = normalizeRelativeStorageKey(storageKey);
  if (!safeKey) {
    throw new StorageOperationError("Invalid trip report photo storage key", {
      statusCode: 400,
      code: "INVALID_STORAGE_KEY",
    });
  }
  return saveBufferToStorage(safeKey, file.buffer, contentType);
}

/**
 * Mengubah storage key menjadi path absolut yang aman di dalam uploadRoot (anti path-traversal).
 */
export function resolveSafeUploadPath(storageKey) {
  const normalizedKey = normalizeRelativeStorageKey(storageKey);
  if (!normalizedKey) {
    return null;
  }

  const uploadRoot = getUploadRootDir();
  const resolvedPath = path.resolve(uploadRoot, normalizedKey);

  if (
    resolvedPath !== uploadRoot &&
    !resolvedPath.startsWith(`${uploadRoot}${path.sep}`)
  ) {
    return null;
  }

  return resolvedPath;
}

export function getContentTypeFromStorageKey(storageKey) {
  const ext = path.extname(storageKey || "").toLowerCase();
  return MIME_BY_EXT[ext] || "application/octet-stream";
}

function isS3NotFoundError(error) {
  const code = error?.name || error?.Code || error?.code;
  const httpStatus = error?.$metadata?.httpStatusCode;
  return code === "NoSuchKey" || code === "NotFound" || httpStatus === 404;
}

function toNodeReadableStream(body) {
  if (!body) {
    return null;
  }
  if (body instanceof Readable || typeof body.pipe === "function") {
    return body;
  }
  if (typeof body.transformToWebStream === "function") {
    return Readable.fromWeb(body.transformToWebStream());
  }
  if (typeof body[Symbol.asyncIterator] === "function") {
    return Readable.from(body);
  }
  return null;
}

/**
 * Membaca file tersimpan (local atau S3) secara netral dan mengembalikan stream + contentType,
 * atau null apabila file tidak ditemukan.
 */
export async function readStoredFile(storageKey) {
  const safeKey = normalizeRelativeStorageKey(storageKey);
  if (!safeKey) {
    return null;
  }

  const config = resolveStorageConfig();
  const contentType = getContentTypeFromStorageKey(safeKey);

  if (config.mode === "s3") {
    const client = getS3Client(config);
    let response;
    try {
      response = await client.send(
        new GetObjectCommand({
          Bucket: config.bucket,
          Key: safeKey,
        })
      );
    } catch (error) {
      if (isS3NotFoundError(error)) {
        return null;
      }
      throw new StorageOperationError(
        `Failed to read object from S3 storage (${error?.name || "S3Error"})`,
        { statusCode: 502, code: "STORAGE_READ_FAILED" }
      );
    }

    const stream = toNodeReadableStream(response?.Body);
    if (!stream) {
      throw new StorageOperationError(
        "S3 storage returned an unreadable object body",
        { statusCode: 502, code: "STORAGE_READ_FAILED" }
      );
    }

    return {
      mode: "s3",
      storageKey: safeKey,
      contentType,
      stream,
    };
  }

  const targetPath = resolveSafeUploadPath(safeKey);
  if (!targetPath) {
    return null;
  }

  try {
    await fs.access(targetPath);
  } catch {
    return null;
  }

  return {
    mode: "local",
    storageKey: safeKey,
    contentType,
    stream: fsSync.createReadStream(targetPath),
  };
}

/**
 * Memeriksa metadata objek di S3 melalui HeadObjectCommand. Mengembalikan null bila tidak ditemukan.
 */
export async function headS3Object(storageKey, storageConfig = resolveStorageConfig()) {
  const safeKey = normalizeRelativeStorageKey(storageKey);
  if (!safeKey) return null;
  const client = getS3Client(storageConfig);

  try {
    const head = await client.send(
      new HeadObjectCommand({
        Bucket: storageConfig.bucket,
        Key: safeKey,
      })
    );
    return head;
  } catch (error) {
    if (isS3NotFoundError(error)) {
      return null;
    }
    throw error;
  }
}

/**
 * Mengalirkan Readable stream ke Express response secara aman tanpa mengirim JSON ganda setelah header terkirim.
 */
export function pipeStoredFileToResponse(
  res,
  { stream, contentType, disposition, downloadFilename },
  onPreHeaderError
) {
  res.setHeader("Content-Type", contentType);
  res.setHeader(
    "Content-Disposition",
    `${disposition}; filename="${downloadFilename}"`
  );
  res.setHeader("X-Content-Type-Options", "nosniff");

  let settled = false;

  const cleanupListeners = () => {
    stream.removeListener("error", handleStreamError);
    res.removeListener("close", handleResponseClose);
    res.removeListener("finish", handleFinish);
  };

  function handleStreamError(streamError) {
    if (settled) return;
    settled = true;
    cleanupListeners();

    if (!res.headersSent) {
      onPreHeaderError(streamError);
      return;
    }

    if (!res.writableEnded) {
      res.destroy(streamError);
    }
  }

  function handleResponseClose() {
    if (settled) return;
    settled = true;
    cleanupListeners();
    if (!stream.destroyed && typeof stream.destroy === "function") {
      stream.destroy();
    }
  }

  function handleFinish() {
    if (settled) return;
    settled = true;
    cleanupListeners();
  }

  stream.once("error", handleStreamError);
  res.once("close", handleResponseClose);
  res.once("finish", handleFinish);

  stream.pipe(res);
}

export async function deleteStoredFile(storageKey) {
  const safeKey = normalizeRelativeStorageKey(storageKey);
  if (!safeKey) return;

  let config;
  try {
    config = resolveStorageConfig();
  } catch {
    return;
  }

  if (config.mode === "s3") {
    try {
      const client = getS3Client(config);
      await client.send(
        new DeleteObjectCommand({
          Bucket: config.bucket,
          Key: safeKey,
        })
      );
    } catch {
      // Abaikan kegagalan cleanup S3 agar error transaksi utama tetap terlihat jelas
    }
    return;
  }

  const targetPath = resolveSafeUploadPath(safeKey);
  if (!targetPath) return;

  try {
    await fs.unlink(targetPath);
  } catch {
    // Abaikan jika file sudah terhapus atau belum terbentuk
  }
}

export { REQUIRED_S3_ENV_VARS };
