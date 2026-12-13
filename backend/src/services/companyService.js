import { getDatabasePool } from "../config/database.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9+\-\s()]{6,30}$/;

/**
 * Custom error untuk proses manajemen profil perusahaan.
 */
export class CompanyError extends Error {
  constructor(message, { statusCode = 400, code = "COMPANY_ERROR", details = null } = {}) {
    super(message);
    this.name = "CompanyError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * Mengambil data keanggotaan dan profil perusahaan berdasarkan user_id yang sedang login.
 */
export async function getCompanyProfileByUserId(userId) {
  const pool = getDatabasePool();

  const result = await pool.query(
    `SELECT
       cm.id AS membership_id,
       cm.membership_type,
       cm.created_at AS joined_at,
       c.id AS company_id,
       c.name AS company_name,
       c.description,
       c.industry_category,
       c.contact_email,
       c.contact_phone,
       c.address,
       c.verification_status,
       c.created_at AS company_created_at,
       c.updated_at AS company_updated_at
     FROM company_members cm
     INNER JOIN companies c ON c.id = cm.company_id
     WHERE cm.user_id = $1
     LIMIT 1`,
    [userId]
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  return {
    company: {
      id: row.company_id,
      name: row.company_name,
      description: row.description,
      industry_category: row.industry_category,
      contact_email: row.contact_email,
      contact_phone: row.contact_phone,
      address: row.address,
      verification_status: row.verification_status,
      created_at: row.company_created_at,
      updated_at: row.company_updated_at,
    },
    membership: {
      id: row.membership_id,
      company_id: row.company_id,
      user_id: userId,
      membership_type: row.membership_type,
      created_at: row.joined_at,
    },
  };
}

/**
 * Validasi dan normalisasi input pembuatan profil perusahaan.
 */
function validateCompanyProfileInput(payload = {}) {
  const {
    name,
    description,
    industry_category: industryCategory,
    contact_email: contactEmail,
    contact_phone: contactPhone,
    address,
  } = payload;

  if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 200) {
    throw new CompanyError("Company name must be between 2 and 200 characters", {
      statusCode: 400,
      code: "INVALID_COMPANY_NAME",
    });
  }

  if (
    typeof industryCategory !== "string" ||
    industryCategory.trim().length < 2 ||
    industryCategory.trim().length > 100
  ) {
    throw new CompanyError("Industry category must be between 2 and 100 characters", {
      statusCode: 400,
      code: "INVALID_INDUSTRY_CATEGORY",
    });
  }

  if (typeof address !== "string" || address.trim().length < 5) {
    throw new CompanyError("Company address must be at least 5 characters", {
      statusCode: 400,
      code: "INVALID_COMPANY_ADDRESS",
    });
  }

  let normalizedDescription = null;
  if (description !== undefined && description !== null) {
    if (typeof description !== "string") {
      throw new CompanyError("Description must be a valid text", {
        statusCode: 400,
        code: "INVALID_DESCRIPTION",
      });
    }
    const trimmedDesc = description.trim();
    if (trimmedDesc.length > 2000) {
      throw new CompanyError("Description cannot exceed 2000 characters", {
        statusCode: 400,
        code: "INVALID_DESCRIPTION",
      });
    }
    normalizedDescription = trimmedDesc.length > 0 ? trimmedDesc : null;
  }

  let normalizedEmail = null;
  if (contactEmail !== undefined && contactEmail !== null) {
    if (typeof contactEmail !== "string") {
      throw new CompanyError("Contact email must be a valid string", {
        statusCode: 400,
        code: "INVALID_CONTACT_EMAIL",
      });
    }
    const trimmedEmail = contactEmail.trim().toLowerCase();
    if (trimmedEmail.length > 0) {
      if (!EMAIL_REGEX.test(trimmedEmail) || trimmedEmail.length > 255) {
        throw new CompanyError("Please provide a valid company contact email", {
          statusCode: 400,
          code: "INVALID_CONTACT_EMAIL",
        });
      }
      normalizedEmail = trimmedEmail;
    }
  }

  let normalizedPhone = null;
  if (contactPhone !== undefined && contactPhone !== null) {
    if (typeof contactPhone !== "string") {
      throw new CompanyError("Contact phone must be a valid string", {
        statusCode: 400,
        code: "INVALID_CONTACT_PHONE",
      });
    }
    const trimmedPhone = contactPhone.trim();
    if (trimmedPhone.length > 0) {
      const digitCount = trimmedPhone.replace(/\D/g, "").length;
      if (!PHONE_REGEX.test(trimmedPhone) || digitCount < 6) {
        throw new CompanyError("Please provide a valid company phone number", {
          statusCode: 400,
          code: "INVALID_CONTACT_PHONE",
        });
      }
      normalizedPhone = trimmedPhone;
    }
  }

  return {
    name: name.trim(),
    description: normalizedDescription,
    industry_category: industryCategory.trim(),
    contact_email: normalizedEmail,
    contact_phone: normalizedPhone,
    address: address.trim(),
  };
}

/**
 * Membuat profil perusahaan baru beserta membership 'owner' dalam satu transaksi PostgreSQL.
 * Kepemilikan ditentukan sepenuhnya dari userId hasil autentikasi backend.
 */
export async function createCompanyProfile(userId, payload) {
  if (payload?.verification_status !== undefined) {
    throw new CompanyError(
      "verification_status cannot be set directly by company accounts",
      {
        statusCode: 403,
        code: "VERIFICATION_STATUS_RESTRICTED",
      }
    );
  }

  const input = validateCompanyProfileInput(payload);
  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Kunci baris user agar request paralel dari user yang sama berjalan berurutan
    await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [userId]);

    const existingMembership = await client.query(
      "SELECT id FROM company_members WHERE user_id = $1 LIMIT 1",
      [userId]
    );

    if (existingMembership.rows.length > 0) {
      throw new CompanyError("This account already has an associated company profile", {
        statusCode: 409,
        code: "COMPANY_ALREADY_EXISTS",
      });
    }

    const companyResult = await client.query(
      `INSERT INTO companies (
         name,
         description,
         industry_category,
         contact_email,
         contact_phone,
         address,
         verification_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'pending')
       RETURNING id, name, description, industry_category, contact_email, contact_phone, address, verification_status, created_at, updated_at`,
      [
        input.name,
        input.description,
        input.industry_category,
        input.contact_email,
        input.contact_phone,
        input.address,
      ]
    );

    const company = companyResult.rows[0];

    const membershipResult = await client.query(
      `INSERT INTO company_members (company_id, user_id, membership_type)
       VALUES ($1, $2, 'owner')
       RETURNING id, company_id, user_id, membership_type, created_at`,
      [company.id, userId]
    );

    const membership = membershipResult.rows[0];

    await client.query("COMMIT");

    return {
      company,
      membership,
    };
  } catch (error) {
    await client.query("ROLLBACK");

    if (error instanceof CompanyError) {
      throw error;
    }

    if (error?.code === "23505") {
      throw new CompanyError("This account already has an associated company profile", {
        statusCode: 409,
        code: "COMPANY_ALREADY_EXISTS",
      });
    }

    if (error?.code === "23514") {
      throw new CompanyError("Only company accounts can create a company profile", {
        statusCode: 403,
        code: "ACCOUNT_TYPE_NOT_ALLOWED",
      });
    }

    throw error;
  } finally {
    client.release();
  }
}

/**
 * Memperbarui profil perusahaan milik akun Company dengan otorisasi Owner.
 * Jika perusahaan berstatus 'verified' mengubah identitas legal inti
 * (name, industry_category, atau address), verification_status otomatis kembali ke 'under_review'.
 * Perubahan informasi kontak/deskripsi mempertahankan status 'verified'.
 */
export async function updateCompanyProfile(userId, payload = {}) {
  if (payload?.verification_status !== undefined) {
    throw new CompanyError(
      "verification_status cannot be set directly by company accounts",
      {
        statusCode: 403,
        code: "VERIFICATION_STATUS_RESTRICTED",
      }
    );
  }

  const input = validateCompanyProfileInput(payload);
  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const membershipRes = await client.query(
      `SELECT
         cm.id AS membership_id,
         cm.company_id,
         cm.user_id,
         cm.membership_type,
         cm.created_at AS membership_created_at,
         c.id,
         c.name,
         c.description,
         c.industry_category,
         c.contact_email,
         c.contact_phone,
         c.address,
         c.verification_status,
         c.created_at,
         c.updated_at
       FROM company_members cm
       INNER JOIN companies c ON c.id = cm.company_id
       WHERE cm.user_id = $1
       FOR UPDATE OF c`,
      [userId]
    );

    const current = membershipRes.rows[0];
    if (!current) {
      throw new CompanyError(
        "Company profile must be completed before updating profile",
        {
          statusCode: 403,
          code: "COMPANY_PROFILE_REQUIRED",
        }
      );
    }

    if (current.membership_type !== "owner") {
      throw new CompanyError(
        "Only company owner can update company profile",
        {
          statusCode: 403,
          code: "COMPANY_OWNER_REQUIRED",
        }
      );
    }

    if (current.verification_status === "suspended") {
      throw new CompanyError(
        "Suspended companies cannot update profile details",
        {
          statusCode: 403,
          code: "COMPANY_SUSPENDED",
        }
      );
    }

    const previousVerificationStatus = current.verification_status;
    const isCoreIdentityChanged =
      input.name !== current.name ||
      input.industry_category !== current.industry_category ||
      input.address !== current.address;

    const requiresReverification =
      previousVerificationStatus === "verified" && isCoreIdentityChanged;

    const nextVerificationStatus = requiresReverification
      ? "under_review"
      : previousVerificationStatus;

    const updatedRes = await client.query(
      `UPDATE companies
       SET name = $1,
           description = $2,
           industry_category = $3,
           contact_email = $4,
           contact_phone = $5,
           address = $6,
           verification_status = $7
       WHERE id = $8
       RETURNING id, name, description, industry_category, contact_email, contact_phone, address, verification_status, created_at, updated_at`,
      [
        input.name,
        input.description,
        input.industry_category,
        input.contact_email,
        input.contact_phone,
        input.address,
        nextVerificationStatus,
        current.company_id,
      ]
    );

    await client.query("COMMIT");

    return {
      company: updatedRes.rows[0],
      membership: {
        id: current.membership_id,
        company_id: current.company_id,
        user_id: userId,
        membership_type: current.membership_type,
        created_at: current.membership_created_at,
      },
      requires_reverification: requiresReverification,
      previous_verification_status: previousVerificationStatus,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    if (error instanceof CompanyError) {
      throw error;
    }
    throw error;
  } finally {
    client.release();
  }
}
