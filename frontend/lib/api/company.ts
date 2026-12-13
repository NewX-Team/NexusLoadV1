import { authFetch, type AuthApiResult } from "@/lib/api/auth";
import { getBackendBaseUrl } from "@/lib/api/health";

export interface CompanyRecord {
  id: string;
  name: string;
  description: string | null;
  industry_category: string;
  contact_email: string | null;
  contact_phone: string | null;
  address: string;
  verification_status: string;
  created_at: string;
  updated_at: string;
}

export interface CompanyMembershipRecord {
  id: string;
  company_id: string;
  user_id: string;
  membership_type: "owner" | "member";
  created_at: string;
}

export interface CompanyProfileData {
  company: CompanyRecord | null;
  membership: CompanyMembershipRecord | null;
  profile_completed: boolean;
  profile_status: string;
  profile_message?: string;
}

export interface CreateCompanyProfilePayload {
  name: string;
  description?: string;
  industry_category: string;
  contact_email?: string;
  contact_phone?: string;
  address: string;
}

export type UpdateCompanyProfilePayload = CreateCompanyProfilePayload;

export interface UpdateCompanyProfileData extends CompanyProfileData {
  requires_reverification: boolean;
  previous_verification_status: string;
}

export interface CompanyDocumentRecord {
  id: string;
  company_id: string;
  document_type: string;
  review_status: "pending" | "approved" | "rejected";
  uploaded_by: string;
  reviewed_by: string | null;
  review_note: string | null;
  uploaded_at: string;
  reviewed_at: string | null;
  download_url: string;
}

export interface CompanyDocumentsListData {
  company: {
    id: string;
    name: string;
    verification_status: string;
  };
  documents: CompanyDocumentRecord[];
}

export interface UploadCompanyDocumentData {
  document: CompanyDocumentRecord;
  verification_status: string;
}

export function fetchCompanyProfile(
  signal?: AbortSignal
): Promise<AuthApiResult<CompanyProfileData>> {
  return authFetch<CompanyProfileData>("/api/company/profile", {
    method: "GET",
    signal,
  });
}

export function createCompanyProfile(
  payload: CreateCompanyProfilePayload
): Promise<AuthApiResult<CompanyProfileData>> {
  return authFetch<CompanyProfileData>("/api/company/profile", {
    method: "POST",
    body: payload,
  });
}

export function updateCompanyProfile(
  payload: UpdateCompanyProfilePayload
): Promise<AuthApiResult<UpdateCompanyProfileData>> {
  return authFetch<UpdateCompanyProfileData>("/api/company/profile", {
    method: "PATCH",
    body: payload,
  });
}

export function fetchCompanyDocuments(
  signal?: AbortSignal
): Promise<AuthApiResult<CompanyDocumentsListData>> {
  return authFetch<CompanyDocumentsListData>("/api/company/documents", {
    method: "GET",
    signal,
  });
}

export async function uploadCompanyDocument(
  documentType: string,
  file: File
): Promise<AuthApiResult<UploadCompanyDocumentData>> {
  const baseUrl = getBackendBaseUrl();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const formData = new FormData();
    formData.append("document_type", documentType);
    formData.append("file", file);

    const response = await fetch(`${baseUrl}/api/company/documents`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      body: formData,
      signal: controller.signal,
    });

    let parsed: {
      success?: boolean;
      message?: string;
      data?: UploadCompanyDocumentData;
      error?: { code?: string };
    } | null = null;

    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }

    if (!response.ok || !parsed || parsed.success === false) {
      return {
        ok: false,
        status: response.status,
        code: parsed?.error?.code ?? `HTTP_${response.status}`,
        message:
          parsed?.message ||
          `Gagal mengunggah dokumen (HTTP ${response.status}).`,
      };
    }

    return {
      ok: true,
      status: response.status,
      message: parsed.message || "Dokumen berhasil diunggah",
      data: parsed.data as UploadCompanyDocumentData,
    };
  } catch (error: unknown) {
    const isAbort = error instanceof DOMException && error.name === "AbortError";
    return {
      ok: false,
      status: null,
      code: isAbort ? "REQUEST_TIMEOUT" : "NETWORK_ERROR",
      message: isAbort
        ? "Upload melebihi batas waktu."
        : "Tidak dapat menghubungi server backend saat mengunggah dokumen.",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function openAuthorizedDocument(
  downloadPath: string,
  { download = false, filename = "document" }: { download?: boolean; filename?: string } = {}
): Promise<{ ok: true } | { ok: false; message: string }> {
  const baseUrl = getBackendBaseUrl();
  const normalizedPath = downloadPath.startsWith("/")
    ? downloadPath
    : `/${downloadPath}`;
  const targetUrl = download
    ? `${baseUrl}${normalizedPath}?download=1`
    : `${baseUrl}${normalizedPath}`;

  try {
    const response = await fetch(targetUrl, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
    });

    if (!response.ok) {
      let message = `Gagal membuka dokumen (HTTP ${response.status}).`;
      try {
        const body = (await response.json()) as { message?: string };
        if (body?.message) message = body.message;
      } catch {
        // Abaikan jika body bukan JSON
      }
      return { ok: false, message };
    }

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);

    if (download) {
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } else {
      window.open(objectUrl, "_blank", "noopener,noreferrer");
    }

    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    return { ok: true };
  } catch {
    return {
      ok: false,
      message: "Terjadi kesalahan jaringan saat mengakses file dokumen.",
    };
  }
}
