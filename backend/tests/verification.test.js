import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import { createApp } from "../src/app.js";
import { closeDatabasePool, getDatabasePool } from "../src/config/database.js";

dotenv.config({ quiet: true });

if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
}

const runId = crypto.randomUUID().slice(0, 8);
const testUploadRoot = path.resolve(process.cwd(), "uploads", `test-${runId}`);
process.env.UPLOAD_STORAGE_DIR = testUploadRoot;

const createdUserIds = [];
const createdCompanyIds = [];
const createdVehicleIds = [];

let server;
let baseUrl;
let companyACookie = "";
let companyAId = "";
let companyBCookie = "";
let companyBId = "";
let superAdminCookie = "";
let superAdminId = "";
let docAId = "";

function extractCookie(response) {
  const setCookies = response.headers.getSetCookie?.() || [];
  assert.ok(setCookies.length > 0, "Expected Set-Cookie header");
  return setCookies[0].split(";")[0];
}

async function registerLoginAndOnboard(suffix, companyName) {
  const username = `ver_${suffix}_${runId}`;
  const email = `ver_${suffix}_${runId}@example.com`;
  const password = "StrongPassword123!";

  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, email, password }),
  });
  const regBody = await regRes.json();
  assert.equal(regRes.status, 201);
  createdUserIds.push(regBody.data.user.id);

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: email, password }),
  });
  assert.equal(loginRes.status, 200);
  const cookie = extractCookie(loginRes);

  const onboardRes = await fetch(`${baseUrl}/api/company/profile`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
    },
    body: JSON.stringify({
      name: companyName,
      industry_category: "Logistik & Transportasi",
      address: `Jl. Verifikasi ${suffix} No. 12, Jakarta`,
    }),
  });
  const onboardBody = await onboardRes.json();
  assert.equal(onboardRes.status, 201);
  createdCompanyIds.push(onboardBody.data.company.id);

  return { cookie, companyId: onboardBody.data.company.id };
}

describe("Nexus Load Company Verification & Super Admin Management", () => {
  before(async () => {
    const app = createApp();

    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const a = await registerLoginAndOnboard("a", `PT Verifikasi A ${runId}`);
    companyACookie = a.cookie;
    companyAId = a.companyId;

    const b = await registerLoginAndOnboard("b", `PT Verifikasi B ${runId}`);
    companyBCookie = b.cookie;
    companyBId = b.companyId;

    // Buat kendaraan pada Company A untuk memastikan verifikasi perusahaan tidak mengubah inspection_status kendaraan
    const vehRes = await fetch(`${baseUrl}/api/vehicles`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        plate_number: `B ${runId.slice(0, 4).toUpperCase()} VR`,
        vehicle_type: "CDD Box",
        max_weight_kg: 4000,
        max_volume_m3: 16,
        allowed_cargo_types: ["General Cargo"],
      }),
    });
    const vehBody = await vehRes.json();
    assert.equal(vehRes.status, 201);
    createdVehicleIds.push(vehBody.data.vehicle.id);

    // Siapkan akun super_admin untuk pengujian login & verifikasi
    const pool = getDatabasePool();
    const adminPasswordHash = await bcrypt.hash("SuperAdminPass123!", 10);
    const adminRes = await pool.query(
      `INSERT INTO users (username, email, password_hash, account_type)
       VALUES ($1, $2, $3, 'super_admin')
       RETURNING id`,
      [`sa_${runId}`, `sa_${runId}@nexusload.local`, adminPasswordHash]
    );
    superAdminId = adminRes.rows[0].id;
    createdUserIds.push(superAdminId);
  });

  after(async () => {
    const pool = getDatabasePool();

    if (createdCompanyIds.length > 0) {
      await pool.query(
        "DELETE FROM company_documents WHERE company_id = ANY($1::uuid[])",
        [createdCompanyIds]
      );
    }

    if (createdVehicleIds.length > 0) {
      await pool.query("DELETE FROM vehicles WHERE id = ANY($1::uuid[])", [
        createdVehicleIds,
      ]);
    }

    if (createdCompanyIds.length > 0) {
      await pool.query("DELETE FROM companies WHERE id = ANY($1::uuid[])", [
        createdCompanyIds,
      ]);
    }

    if (createdUserIds.length > 0) {
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
        createdUserIds,
      ]);
    }

    await fs.rm(testUploadRoot, { recursive: true, force: true });

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }

    await closeDatabasePool();
  });

  it("2. Super Admin dapat login dan teridentifikasi pada GET /api/auth/me", async () => {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: `sa_${runId}@nexusload.local`,
        password: "SuperAdminPass123!",
      }),
    });
    assert.equal(loginRes.status, 200);
    superAdminCookie = extractCookie(loginRes);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: superAdminCookie },
    });
    const meBody = await meRes.json();
    assert.equal(meRes.status, 200);
    assert.equal(meBody.data.user.account_type, "super_admin");
  });

  it("3. Company dapat mengunggah dokumen PDF valid (status berubah ke under_review) dan format palsu ditolak", async () => {
    // Tolak file non-PDF/gambar (signature palsu)
    const fakeForm = new FormData();
    fakeForm.append("document_type", "NIB");
    fakeForm.append(
      "file",
      new Blob(["NOT_A_REAL_PDF"], { type: "application/pdf" }),
      "fake.pdf"
    );

    const badRes = await fetch(`${baseUrl}/api/company/documents`, {
      method: "POST",
      headers: { Cookie: companyACookie },
      body: fakeForm,
    });
    const badBody = await badRes.json();
    assert.equal(badRes.status, 400);
    assert.equal(badBody.error.code, "INVALID_FILE_FORMAT");

    // Unggah PDF valid
    const pdfBytes = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "ascii");
    const validForm = new FormData();
    validForm.append("document_type", "NIB");
    validForm.append(
      "file",
      new Blob([pdfBytes], { type: "application/pdf" }),
      "nib.pdf"
    );

    const okRes = await fetch(`${baseUrl}/api/company/documents`, {
      method: "POST",
      headers: { Cookie: companyACookie },
      body: validForm,
    });
    const okBody = await okRes.json();
    assert.equal(okRes.status, 201);
    assert.equal(okBody.data.document.document_type, "NIB");
    assert.equal(okBody.data.document.review_status, "pending");
    assert.equal(okBody.data.verification_status, "under_review");

    docAId = okBody.data.document.id;
  });

  it("4. Company tidak dapat melihat atau mengunduh dokumen perusahaan lain", async () => {
    const listBRes = await fetch(`${baseUrl}/api/company/documents`, {
      headers: { Cookie: companyBCookie },
    });
    const listBBody = await listBRes.json();
    assert.equal(listBRes.status, 200);
    assert.equal(listBBody.data.documents.length, 0);

    const downloadOtherRes = await fetch(
      `${baseUrl}/api/company/documents/${docAId}/file`,
      { headers: { Cookie: companyBCookie } }
    );
    assert.equal(downloadOtherRes.status, 404);
  });

  it("8 & 10. Company tidak dapat mengubah status verifikasi sendiri dan endpoint Super Admin ditolak untuk Company", async () => {
    const onboardWithStatusRes = await fetch(`${baseUrl}/api/company/profile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: companyACookie,
      },
      body: JSON.stringify({
        name: "Bypass Test",
        industry_category: "Logistik",
        address: "Jl. Bypass No. 1",
        verification_status: "verified",
      }),
    });
    assert.equal(onboardWithStatusRes.status, 403);

    const adminListByComp = await fetch(`${baseUrl}/api/admin/companies`, {
      headers: { Cookie: companyACookie },
    });
    assert.equal(adminListByComp.status, 403);

    const adminVerifyByComp = await fetch(
      `${baseUrl}/api/admin/companies/${companyAId}/verification`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: companyACookie,
        },
        body: JSON.stringify({ decision: "verified" }),
      }
    );
    assert.equal(adminVerifyByComp.status, 403);
  });

  it("5. Super Admin dapat melihat daftar perusahaan, detail perusahaan, dan mengunduh dokumen", async () => {
    const listRes = await fetch(
      `${baseUrl}/api/admin/companies?status=under_review&search=${encodeURIComponent(runId)}`,
      { headers: { Cookie: superAdminCookie } }
    );
    const listBody = await listRes.json();
    assert.equal(listRes.status, 200);
    assert.ok(listBody.data.summary.total >= 2);
    assert.equal(listBody.data.companies.length, 1);
    assert.equal(listBody.data.companies[0].id, companyAId);

    const detailRes = await fetch(
      `${baseUrl}/api/admin/companies/${companyAId}`,
      { headers: { Cookie: superAdminCookie } }
    );
    const detailBody = await detailRes.json();
    assert.equal(detailRes.status, 200);
    assert.equal(detailBody.data.documents.length, 1);

    const fileRes = await fetch(
      `${baseUrl}/api/admin/documents/${docAId}/file`,
      { headers: { Cookie: superAdminCookie } }
    );
    assert.equal(fileRes.status, 200);
    assert.equal(fileRes.headers.get("content-type"), "application/pdf");
  });

  it("7 & 9. Super Admin dapat menolak verifikasi dengan catatan, status berubah di dashboard Company, dan Company dapat mengajukan ulang", async () => {
    const rejectRes = await fetch(
      `${baseUrl}/api/admin/companies/${companyAId}/verification`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: superAdminCookie,
        },
        body: JSON.stringify({
          decision: "rejected",
          review_note: "Scan NIB kurang jelas, harap unggah ulang.",
        }),
      }
    );
    const rejectBody = await rejectRes.json();
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectBody.data.company.verification_status, "rejected");
    assert.equal(rejectBody.data.documents[0].review_status, "rejected");
    assert.equal(rejectBody.data.documents[0].reviewed_by, superAdminId);
    assert.ok(rejectBody.data.documents[0].reviewed_at);

    // Cek perubahan status langsung di /api/auth/me (dashboard Company)
    const meRejectedRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: companyACookie },
    });
    const meRejectedBody = await meRejectedRes.json();
    assert.equal(
      meRejectedBody.data.company_membership.verification_status,
      "rejected"
    );

    // Company mengunggah dokumen perbaikan -> kembali under_review
    const pdfBytes = Buffer.from("%PDF-1.4\n%%EOF\n", "ascii");
    const retryForm = new FormData();
    retryForm.append("document_type", "NIB Perbaikan");
    retryForm.append(
      "file",
      new Blob([pdfBytes], { type: "application/pdf" }),
      "nib-revisi.pdf"
    );

    const retryUploadRes = await fetch(`${baseUrl}/api/company/documents`, {
      method: "POST",
      headers: { Cookie: companyACookie },
      body: retryForm,
    });
    const retryUploadBody = await retryUploadRes.json();
    assert.equal(retryUploadRes.status, 201);
    assert.equal(retryUploadBody.data.verification_status, "under_review");
  });

  it("6 & 9. Super Admin dapat menyetujui verifikasi, status berubah di dashboard Company, dan inspection_status kendaraan tetap unknown", async () => {
    const approveRes = await fetch(
      `${baseUrl}/api/admin/companies/${companyAId}/verification`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: superAdminCookie,
        },
        body: JSON.stringify({
          decision: "verified",
          review_note: "Dokumen legalitas lengkap dan valid.",
        }),
      }
    );
    const approveBody = await approveRes.json();
    assert.equal(approveRes.status, 200);
    assert.equal(approveBody.data.company.verification_status, "verified");

    const meVerifiedRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: companyACookie },
    });
    const meVerifiedBody = await meVerifiedRes.json();
    assert.equal(
      meVerifiedBody.data.company_membership.verification_status,
      "verified"
    );

    // Pastikan status verifikasi perusahaan tidak otomatis mengubah inspection_status kendaraan
    const pool = getDatabasePool();
    const vehCheck = await pool.query(
      "SELECT inspection_status FROM vehicles WHERE id = $1",
      [createdVehicleIds[0]]
    );
    assert.equal(vehCheck.rows[0].inspection_status, "unknown");
  });
});
