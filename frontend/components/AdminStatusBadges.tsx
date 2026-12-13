"use client";

import {
  formatCompanyVerificationHuman,
  formatDocumentReviewHuman,
} from "@/lib/admin/humanize";

const COMPANY_STATUS_CLASS: Record<string, string> = {
  verified: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
  under_review: "border-[#C8754D]/60 bg-[#C8754D]/15 text-[#8C3F19]",
  pending: "border-[#18324B]/24 bg-[#ECE7DA] text-[#18324B]",
  rejected: "border-[#8C3318]/48 bg-[#8C3318]/12 text-[#7C2D12]",
  suspended: "border-[#7C2D12] bg-[#7C2D12] text-[#F4F1E8]",
};

const DOCUMENT_STATUS_CLASS: Record<string, string> = {
  approved: "border-[#18324B] bg-[#18324B] text-[#F4F1E8]",
  pending: "border-[#C8754D]/60 bg-[#C8754D]/15 text-[#8C3F19]",
  rejected: "border-[#8C3318]/48 bg-[#8C3318]/12 text-[#7C2D12]",
};

export function CompanyVerificationBadge({
  status,
}: {
  status?: string | null;
}) {
  const normalized = (status || "pending").toLowerCase();
  const className =
    COMPANY_STATUS_CLASS[normalized] ??
    "border-[#18324B]/24 bg-[#ECE7DA] text-[#18324B]";
  const { label } = formatCompanyVerificationHuman(normalized);

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold tracking-tight ${className}`}
    >
      {label}
    </span>
  );
}

export function DocumentReviewBadge({
  status,
}: {
  status?: string | null;
}) {
  const normalized = (status || "pending").toLowerCase();
  const className =
    DOCUMENT_STATUS_CLASS[normalized] ??
    "border-[#18324B]/24 bg-[#ECE7DA] text-[#18324B]";
  const { label } = formatDocumentReviewHuman(normalized);

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-[4px] border px-2 py-0.5 text-[11px] font-semibold tracking-tight ${className}`}
    >
      {label}
    </span>
  );
}
