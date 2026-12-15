"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  checkAiEngineHealth,
  checkBackendHealth,
  getBackendBaseUrl,
  type AiEngineHealthPayload,
  type BackendHealthPayload,
  type ServiceCheckResult,
} from "@/lib/api/health";
import { ServiceStatusCard } from "@/components/ServiceStatusCard";

function createInitialResult<T>(path: string): ServiceCheckResult<T> {
  return {
    state: "loading",
    httpStatus: null,
    endpointUrl: `${getBackendBaseUrl()}${path}`,
    message: "",
    data: null,
    errorCode: null,
    checkedAt: null,
  };
}

function formatCheckedTime(isoString: string | null): string {
  if (!isoString) return "-";
  return new Date(isoString).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function IntegrationStatusPanel() {
  const [backendResult, setBackendResult] = useState<
    ServiceCheckResult<BackendHealthPayload>
  >(() => createInitialResult<BackendHealthPayload>("/api/health"));

  const [aiResult, setAiResult] = useState<
    ServiceCheckResult<AiEngineHealthPayload>
  >(() => createInitialResult<AiEngineHealthPayload>("/api/ai/health"));

  const [isChecking, setIsChecking] = useState<boolean>(true);
  const abortControllerRef = useRef<AbortController | null>(null);

  const runHealthChecks = useCallback(async (showLoadingState: boolean) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (showLoadingState) {
      setIsChecking(true);
      setBackendResult(createInitialResult<BackendHealthPayload>("/api/health"));
      setAiResult(createInitialResult<AiEngineHealthPayload>("/api/ai/health"));
    }

    const [backendRes, aiRes] = await Promise.all([
      checkBackendHealth(controller.signal),
      checkAiEngineHealth(controller.signal),
    ]);

    if (controller.signal.aborted) {
      return;
    }

    setBackendResult(backendRes);
    setAiResult(aiRes);
    setIsChecking(false);
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    Promise.all([
      checkBackendHealth(controller.signal),
      checkAiEngineHealth(controller.signal),
    ]).then(([backendRes, aiRes]) => {
      if (!active || controller.signal.aborted) return;
      setBackendResult(backendRes);
      setAiResult(aiRes);
      setIsChecking(false);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  const backendBaseUrl = getBackendBaseUrl();
  const backendDisplayTarget =
    backendBaseUrl || "Same-Origin API Proxy (/api/*)";
  const aiDetails = aiResult.data?.aiEngine;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between dark:border-zinc-800 dark:bg-zinc-900">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            <span>Target Backend API:</span>
            <code className="rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
              {backendDisplayTarget}
            </code>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Pemeriksaan terakhir:{" "}
            <span className="font-medium text-zinc-700 dark:text-zinc-300">
              {isChecking
                ? "Sedang memeriksa..."
                : formatCheckedTime(backendResult.checkedAt || aiResult.checkedAt)}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => runHealthChecks(true)}
          disabled={isChecking}
          className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          <svg
            className={`h-4 w-4 ${isChecking ? "animate-spin" : ""}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
            <path d="M21 3v5h-5" />
          </svg>
          {isChecking ? "Memeriksa Koneksi..." : "Ulangi Pemeriksaan"}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <ServiceStatusCard
          title="Backend Express.js"
          subtitle="Koneksi langsung dari Next.js ke Express.js API"
          methodAndPath="GET /api/health"
          state={backendResult.state}
          httpStatus={backendResult.httpStatus}
          endpointUrl={backendResult.endpointUrl}
          message={backendResult.message}
          errorCode={backendResult.errorCode}
        />

        <ServiceStatusCard
          title="AI Engine (FastAPI)"
          subtitle="Koneksi berantai dari Next.js → Express.js → Python FastAPI"
          methodAndPath="GET /api/ai/health"
          state={aiResult.state}
          httpStatus={aiResult.httpStatus}
          endpointUrl={aiResult.endpointUrl}
          message={aiResult.message}
          errorCode={aiResult.errorCode}
          extraContent={
            aiResult.state === "healthy" && aiDetails ? (
              <dl className="grid grid-cols-2 gap-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-3.5 text-xs dark:border-emerald-900/50 dark:bg-emerald-950/30">
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">Service</dt>
                  <dd className="mt-0.5 font-medium text-zinc-900 dark:text-zinc-100">
                    {aiDetails.service}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500 dark:text-zinc-400">Status AI</dt>
                  <dd className="mt-0.5 font-medium text-emerald-700 dark:text-emerald-300">
                    {aiDetails.status} (v{aiDetails.version})
                  </dd>
                </div>
              </dl>
            ) : null
          }
        />
      </div>
    </div>
  );
}
