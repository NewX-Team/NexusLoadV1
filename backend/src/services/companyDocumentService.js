import path from "node:path";
import { getDatabasePool } from "../config/database.js";
import {
  StorageConfigError,
  StorageOperationError,
  deleteStoredFile,
  detectAndValidateFileFormat,
  readStoredFile,
  saveCompanyDocumentFile,
} from "../config/storage.js";
import { CompanyError, getCompanyProfileByUserId } from "./companyService.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function serializeDocument(row, downloadBasePath = "/api/company/documents") {
  return {
    id: row.id,
    company_id: row.company_id,
    document_type: row.document_type,
    review_status: row.review_status,
    uploaded_by: row.uploaded_by,
    reviewed_by: row.reviewed_by,
    review_note: row.review_note,
    uploaded_at: row.uploaded_at,
    reviewed_at: row.reviewed_at,
    download_url: `${downloadBasePath}/${row.id}/file`,
  };
}

/**
 * Mengambil seluruh dokumen legalitas milik perusahaan yang sedang login.
 */
export async function listCompanyDocuments(userId) {
  const profile = await getCompanyProfileByUserId(userId);
  if (!profile) {
    throw new CompanyError(
      "Company profile must be completed before managing documents",
      {
        statusCode: 403,
        code: "COMPANY_PROFILE_REQUIRED",
      }
    );
  }

  const pool = getDatabasePool();
  const result = await pool.query(
    `SELECT
       id, company_id, document_type, file_url, review_status,
       uploaded_by, reviewed_by, review_note, uploaded_at, reviewed_at
     FROM company_documents
     WHERE company_id = $1
     ORDER BY uploaded_at DESC`,
    [profile.company.id]
  );

  return {
    company: {
      id: profile.company.id,
      name: profile.company.name,
      verification_status: profile.company.verification_status,
    },
    documents: result.rows.map((row) =>
      serializeDocument(row, "/api/company/documents")
    ),
  };
}

/**
 * Mengunggah dokumen legalitas perusahaan dan mengubah status perusahaan ke under_review
 * apabila sebelumnya pending atau rejected.
 */
export async function uploadCompanyDocument(userId, { documentType, file }) {
  const profile = await getCompanyProfileByUserId(userId);
  if (!profile) {
    throw new CompanyError(
      "Company profile must be completed before uploading documents",
      {
        statusCode: 403,
        code: "COMPANY_PROFILE_REQUIRED",
      }
    );
  }

  if (typeof documentType !== "string") {
    throw new CompanyError("document_type is required", {
      statusCode: 400,
      code: "INVALID_DOCUMENT_TYPE",
    });
  }

  const normalizedType = documentType.trim();
  if (normalizedType.length < 2 || normalizedType.length > 50) {
    throw new CompanyError("document_type must be between 2 and 50 characters", {
      statusCode: 400,
      code: "INVALID_DOCUMENT_TYPE",
    });
  }

  if (!file) {
    throw new CompanyError("Document file is required", {
      statusCode: 400,
      code: "FILE_REQUIRED",
    });
  }

  const detectedFormat = detectAndValidateFileFormat(file);
  if (!detectedFormat) {
    throw new CompanyError(
      "Invalid file format. Allowed formats: PDF, JPG, JPEG, or PNG",
      {
        statusCode: 400,
        code: "INVALID_FILE_FORMAT",
      }
    );
  }

  const companyId = profile.company.id;
  let storageKey;

  try {
    storageKey = await saveCompanyDocumentFile(
      companyId,
      file,
      detectedFormat.extension,
      detectedFormat.contentType
    );
  } catch (error) {
    if (error instanceof StorageConfigError) {
      throw new CompanyError(error.message, {
        statusCode: 500,
        code: error.code,
      });
    }
    throw new CompanyError("Failed to store uploaded document file", {
      statusCode: error instanceof StorageOperationError ? error.statusCode : 500,
      code: "STORAGE_WRITE_FAILED",
    });
  }

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const companyRes = await client.query(
      `SELECT id, verification_status
       FROM companies
       WHERE id = $1
       FOR UPDATE`,
      [companyId]
    );
    const companyRow = companyRes.rows[0];

    if (!companyRow) {
      throw new CompanyError("Company not found", {
        statusCode: 404,
        code: "COMPANY_NOT_FOUND",
      });
    }

    if (companyRow.verification_status === "suspended") {
      throw new CompanyError(
        "Suspended companies cannot submit verification documents",
        {
          statusCode: 403,
          code: "COMPANY_SUSPENDED",
        }
      );
    }

    const docInsertRes = await client.query(
      `INSERT INTO company_documents (
         company_id, document_type, file_url, review_status, uploaded_by
       )
       VALUES ($1, $2, $3, 'pending', $4)
       RETURNING
         id, company_id, document_type, file_url, review_status,
         uploaded_by, reviewed_by, review_note, uploaded_at, reviewed_at`,
      [companyId, normalizedType, storageKey, userId]
    );

    let nextVerificationStatus = companyRow.verification_status;
    if (
      companyRow.verification_status === "pending" ||
      companyRow.verification_status === "rejected"
    ) {
      const updatedCompanyRes = await client.query(
        `UPDATE companies
         SET verification_status = 'under_review'
         WHERE id = $1
         RETURNING verification_status`,
        [companyId]
      );
      nextVerificationStatus = updatedCompanyRes.rows[0].verification_status;
    }

    await client.query("COMMIT");

    return {
      document: serializeDocument(docInsertRes.rows[0], "/api/company/documents"),
      verification_status: nextVerificationStatus,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    await deleteStoredFile(storageKey);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Mengambil path fisik dokumen yang sudah diverifikasi hak aksesnya:
 * hanya dapat diakses oleh anggota perusahaan pemilik dokumen atau Super Admin.
 */
export async function getAuthorizedCompanyDocumentFile(user, documentId) {
  if (typeof documentId !== "string" || !UUID_REGEX.test(documentId)) {
    throw new CompanyError("Invalid document ID format", {
      statusCode: 400,
      code: "INVALID_DOCUMENT_ID",
    });
  }

  const pool = getDatabasePool();
  const result = await pool.query(
    `SELECT id, company_id, document_type, file_url
     FROM company_documents
     WHERE id = $1
     LIMIT 1`,
    [documentId]
  );

  const doc = result.rows[0];
  if (!doc) {
    throw new CompanyError("Document not found", {
      statusCode: 404,
      code: "DOCUMENT_NOT_FOUND",
    });
  }

  if (user.account_type === "company") {
    const profile = await getCompanyProfileByUserId(user.id);
    if (!profile || profile.company.id !== doc.company_id) {
      throw new CompanyError("Document not found", {
        statusCode: 404,
        code: "DOCUMENT_NOT_FOUND",
      });
    }
  } else if (user.account_type !== "super_admin") {
    throw new CompanyError("You do not have permission to access this document", {
      statusCode: 403,
      code: "FORBIDDEN",
    });
  }

  let storedFile;
  try {
    storedFile = await readStoredFile(doc.file_url);
  } catch (error) {
    if (error instanceof StorageConfigError) {
      throw new CompanyError(error.message, {
        statusCode: 500,
        code: error.code,
      });
    }
    throw new CompanyError("Failed to read document file from storage", {
      statusCode: error instanceof StorageOperationError ? error.statusCode : 502,
      code: error?.code || "STORAGE_READ_FAILED",
    });
  }

  if (!storedFile) {
    throw new CompanyError("Document file not found in storage", {
      statusCode: 404,
      code: "DOCUMENT_FILE_MISSING",
    });
  }

  const ext = path.posix.extname(storedFile.storageKey).toLowerCase();
  const safeBaseName = doc.document_type
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_");

  return {
    stream: storedFile.stream,
    contentType: storedFile.contentType,
    downloadFilename: `${safeBaseName || "document"}${ext}`,
  };
}
