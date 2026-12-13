"use client";

import { useState, type ChangeEvent } from "react";

interface AuthPasswordInputProps {
  id: string;
  name: string;
  label: string;
  autoComplete: "current-password" | "new-password";
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
  onBlur?: () => void;
  placeholder: string;
  disabled: boolean;
  error?: string | null;
  hint?: string;
}

export function getAuthInputClassName(
  hasError: boolean,
  paddingClasses = "px-3.5 py-2.5"
): string {
  return `min-h-11 w-full rounded-lg border bg-[#FBF9F4] ${paddingClasses} text-sm text-[#18324B] placeholder:text-[#18324B]/42 transition-colors focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
    hasError
      ? "border-[#9E3E1F] focus:border-[#9E3E1F] focus:ring-[#C8754D]/25"
      : "border-[#18324B]/22 hover:border-[#18324B]/38 focus:border-[#18324B] focus:ring-[#C8754D]/35"
  }`;
}

function EyeIcon({ visible }: { visible: boolean }) {
  if (visible) {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </svg>
    );
  }

  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function AuthPasswordInput({
  id,
  name,
  label,
  autoComplete,
  value,
  onChange,
  onBlur,
  placeholder,
  disabled,
  error,
  hint,
}: AuthPasswordInputProps) {
  const [showPassword, setShowPassword] = useState(false);

  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-[#18324B]">
        {label}
      </label>

      <div className="relative mt-1.5">
        <input
          id={id}
          name={name}
          type={showPassword ? "text" : "password"}
          autoComplete={autoComplete}
          required
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
          className={getAuthInputClassName(Boolean(error), "py-2.5 pl-3.5 pr-12")}
        />

        <button
          type="button"
          onClick={() => setShowPassword((prev) => !prev)}
          disabled={disabled}
          aria-label={
            showPassword
              ? `Sembunyikan ${label.toLowerCase()}`
              : `Tampilkan ${label.toLowerCase()}`
          }
          aria-pressed={showPassword}
          className="absolute inset-y-0 right-0 flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-r-lg text-[#18324B]/65 transition-colors hover:text-[#18324B] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#C8754D] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <EyeIcon visible={showPassword} />
        </button>
      </div>

      {error ? (
        <p id={errorId} className="mt-1.5 text-xs font-medium text-[#8C3318]">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="mt-1.5 text-xs text-[#18324B]/60">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
