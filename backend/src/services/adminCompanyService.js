import { getDatabasePool } from "../config/database.js";
import { CompanyError } from "./companyService.js";
import { listCompanyVehiclesWithLatestInspectionForAdmin } from "./vehicleInspectionService.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ALLOWED_COMPANY_STATUS_FILTERS = [
  "pending",
  "under_review",
  "verified",
  "rejected",
  "suspended",
];

const ALLOWED_DECISIONS = ["verified", "rejected"];

/**
 * Mengambil daftar seluruh perusahaan beserta ringkasan status untuk panel Super Admin.
 */
export async function listCompaniesForAdmin(filters = {}) {
  const pool = getDatabasePool();

  const conditions = [];
  const params = [];

  if (typeof filters.status === "string" && filters.status.trim().length > 0) {
    const statusFilter = filters.status.trim();
    if (!ALLOWED_COMPANY_STATUS_FILTERS.includes(statusFilter)) {
      throw new CompanyError("Invalid company verification_status filter", {
        statusCode: 400,
        code: "INVALID_STATUS_FILTER",
      });
    }
    params.push(statusFilter);
    conditions.push(`c.verification_status = $${params.length}`);
  }

  if (typeof filters.search === "string" && filters.search.trim().length > 0) {
    params.push(`%${filters.search.trim()}%`);
    conditions.push(`c.name ILIKE $${params.length}`);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const [companiesRes, summaryRes] = await Promise.all([
    pool.query(
      `SELECT
         c.id,
         c.name,
         c.description,
         c.industry_category,
         c.contact_email,
         c.contact_phone,
         c.address,
         c.verification_status,
         c.created_at,
         c.updated_at,
         u.username AS owner_username,
         u.email AS owner_email,
         COUNT(cd.id)::int AS documents_count,
         COUNT(cd.id) FILTER (WHERE cd.review_status = 'pending')::int AS pending_documents_count
       FROM companies c
       LEFT JOIN company_members cm
         ON cm.company_id = c.id AND cm.membership_type = 'owner'
       LEFT JOIN users u ON u.id = cm.user_id
       LEFT JOIN company_documents cd ON cd.company_id = c.id
       ${whereClause}
       GROUP BY c.id, u.username, u.email
       ORDER BY
         CASE c.verification_status
           WHEN 'under_review' THEN 1
           WHEN 'pending' THEN 2
           WHEN 'rejected' THEN 3
           WHEN 'verified' THEN 4
           ELSE 5
         END,
         c.created_at DESC`,
      params
    ),
    pool.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE verification_status = 'pending')::int AS pending,
         COUNT(*) FILTER (WHERE verification_status = 'under_review')::int AS under_review,
         COUNT(*) FILTER (WHERE verification_status = 'verified')::int AS verified,
         COUNT(*) FILTER (WHERE verification_status = 'rejected')::int AS rejected,
         COUNT(*) FILTER (WHERE verification_status = 'suspended')::int AS suspended
       FROM companies`
    ),
  ]);

  return {
    summary: summaryRes.rows[0],
    companies: companiesRes.rows,
  };
}

/**
 * Mengambil detail perusahaan dan daftar dokumen legalitasnya untuk diperiksa Super Admin.
 */
export async function getCompanyDetailForAdmin(companyId) {
  if (typeof companyId !== "string" || !UUID_REGEX.test(companyId)) {
    throw new CompanyError("Invalid company ID format", {
      statusCode: 400,
      code: "INVALID_COMPANY_ID",
    });
  }

  const pool = getDatabasePool();

  const [companyRes, docsRes, vehicles] = await Promise.all([
    pool.query(
      `SELECT
         c.id,
         c.name,
         c.description,
         c.industry_category,
         c.contact_email,
         c.contact_phone,
         c.address,
         c.verification_status,
         c.created_at,
         c.updated_at,
         u.id AS owner_user_id,
         u.username AS owner_username,
         u.email AS owner_email
       FROM companies c
       LEFT JOIN company_members cm
         ON cm.company_id = c.id AND cm.membership_type = 'owner'
       LEFT JOIN users u ON u.id = cm.user_id
       WHERE c.id = $1
       LIMIT 1`,
      [companyId]
    ),
    pool.query(
      `SELECT
         cd.id,
         cd.company_id,
         cd.document_type,
         cd.review_status,
         cd.uploaded_by,
         up.username AS uploaded_by_username,
         cd.reviewed_by,
         rv.username AS reviewed_by_username,
         cd.review_note,
         cd.uploaded_at,
         cd.reviewed_at
       FROM company_documents cd
       LEFT JOIN users up ON up.id = cd.uploaded_by
       LEFT JOIN users rv ON rv.id = cd.reviewed_by
       WHERE cd.company_id = $1
       ORDER BY cd.uploaded_at DESC`,
      [companyId]
    ),
    listCompanyVehiclesWithLatestInspectionForAdmin(companyId),
  ]);

  const company = companyRes.rows[0];
  if (!company) {
    throw new CompanyError("Company not found", {
      statusCode: 404,
      code: "COMPANY_NOT_FOUND",
    });
  }

  return {
    company,
    documents: Array.isArray(docsRes.rows)
      ? docsRes.rows.map((doc) => ({
          ...doc,
          download_url: `/api/admin/documents/${doc.id}/file`,
        }))
      : [],
    vehicles: Array.isArray(vehicles) ? vehicles : [],
  };
}

/**
 * Memproses keputusan verifikasi perusahaan (verified / rejected) oleh Super Admin
 * dalam satu transaksi PostgreSQL yang juga memperbarui dokumen & mengirim notifikasi.
 */
export async function verifyCompanyByAdmin(adminUserId, companyId, payload = {}) {
  if (typeof companyId !== "string" || !UUID_REGEX.test(companyId)) {
    throw new CompanyError("Invalid company ID format", {
      statusCode: 400,
      code: "INVALID_COMPANY_ID",
    });
  }

  const decision =
    typeof payload.decision === "string" ? payload.decision.trim() : "";

  if (!ALLOWED_DECISIONS.includes(decision)) {
    throw new CompanyError("Decision must be either 'verified' or 'rejected'", {
      statusCode: 400,
      code: "INVALID_VERIFICATION_DECISION",
    });
  }

  const rawNote =
    typeof payload.review_note === "string" ? payload.review_note.trim() : "";

  if (decision === "rejected" && rawNote.length < 3) {
    throw new CompanyError(
      "Rejection reason (review_note) of at least 3 characters is required",
      {
        statusCode: 400,
        code: "REVIEW_NOTE_REQUIRED",
      }
    );
  }

  if (rawNote.length > 1000) {
    throw new CompanyError("review_note cannot exceed 1000 characters", {
      statusCode: 400,
      code: "INVALID_REVIEW_NOTE",
    });
  }

  const reviewNote = rawNote.length > 0 ? rawNote : null;
  const docReviewStatus = decision === "verified" ? "approved" : "rejected";

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const companyRes = await client.query(
      `SELECT id, name, verification_status
       FROM companies
       WHERE id = $1
       FOR UPDATE`,
      [companyId]
    );

    const company = companyRes.rows[0];
    if (!company) {
      throw new CompanyError("Company not found", {
        statusCode: 404,
        code: "COMPANY_NOT_FOUND",
      });
    }

    const docsCountRes = await client.query(
      `SELECT COUNT(*)::int AS total
       FROM company_documents
       WHERE company_id = $1`,
      [companyId]
    );

    if (decision === "verified" && docsCountRes.rows[0].total === 0) {
      throw new CompanyError(
        "Cannot verify a company before at least one legal document is uploaded",
        {
          statusCode: 400,
          code: "NO_DOCUMENTS_TO_VERIFY",
        }
      );
    }

    // Perbarui dokumen yang masih pending (atau jika seluruh dokumen belum direview)
    await client.query(
      `UPDATE company_documents
       SET
         review_status = $1,
         reviewed_by = $2,
         reviewed_at = NOW(),
         review_note = $3
       WHERE company_id = $4
         AND review_status = 'pending'`,
      [docReviewStatus, adminUserId, reviewNote, companyId]
    );

    await client.query(
      `UPDATE companies
       SET verification_status = $1
       WHERE id = $2`,
      [decision, companyId]
    );

    // Catat notifikasi untuk anggota perusahaan terkait keputusan verifikasi
    await client.query(
      `INSERT INTO notifications (user_id, notification_type, title, message, metadata)
       SELECT
         cm.user_id,
         'company_verification',
         $1,
         $2,
         $3::jsonb
       FROM company_members cm
       WHERE cm.company_id = $4`,
      [
        decision === "verified"
          ? "Perusahaan Terverifikasi"
          : "Verifikasi Perusahaan Ditolak",
        decision === "verified"
          ? `Perusahaan ${company.name} telah diverifikasi oleh Super Admin.`
          : `Pengajuan verifikasi ${company.name} ditolak: ${reviewNote}`,
        JSON.stringify({
          company_id: companyId,
          decision,
          review_note: reviewNote,
        }),
        companyId,
      ]
    );

    await client.query("COMMIT");

    return getCompanyDetailForAdmin(companyId);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
