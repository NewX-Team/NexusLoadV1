import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export const MAX_DOCUMENT_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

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

/**
 * Mengambil root folder penyimpanan file upload lokal (development).
 * Pada deployment production, direktori ini perlu diarahkan ke persistent volume atau object storage.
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
 * Menyimpan file dokumen perusahaan ke penyimpanan lokal dan mengembalikan storage key relatif.
 */
export async function saveCompanyDocumentFile(companyId, file, extension) {
  const uploadRoot = getUploadRootDir();
  const relativeDir = path.join("company-documents", companyId);
  const fileName = `${crypto.randomUUID()}${extension}`;
  const storageKey = path.posix.join("company-documents", companyId, fileName);

  const targetDir = path.join(uploadRoot, relativeDir);
  const targetPath = path.join(targetDir, fileName);

  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(targetPath, file.buffer);

  return storageKey;
}

/**
 * Menyimpan foto laporan perjalanan ke penyimpanan lokal dan mengembalikan storage key relatif.
 */
export async function saveTripReportPhoto(tripId, file, extension) {
  const uploadRoot = getUploadRootDir();
  const relativeDir = path.join("trip-reports", tripId);
  const fileName = `${crypto.randomUUID()}${extension}`;
  const storageKey = path.posix.join("trip-reports", tripId, fileName);

  const targetDir = path.join(uploadRoot, relativeDir);
  const targetPath = path.join(targetDir, fileName);

  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(targetPath, file.buffer);

  return storageKey;
}

/**
 * Mengubah storage key menjadi path absolut yang aman di dalam uploadRoot (anti path-traversal).
 */
export function resolveSafeUploadPath(storageKey) {
  const uploadRoot = getUploadRootDir();
  const normalizedKey = String(storageKey || "").replace(/\\/g, "/");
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

export async function deleteStoredFile(storageKey) {
  const targetPath = resolveSafeUploadPath(storageKey);
  if (!targetPath) return;

  try {
    await fs.unlink(targetPath);
  } catch {
    // Abaikan jika file sudah terhapus atau belum terbentuk
  }
}
