"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { fetchCurrentUser, type AuthMeData } from "@/lib/api/auth";

interface WorkspaceSessionContextValue {
  session: AuthMeData | null;
  isLoading: boolean;
  errorMessage: string | null;
  refreshSession: () => Promise<AuthMeData | null>;
}

const WorkspaceSessionContext =
  createContext<WorkspaceSessionContextValue | null>(null);

export function WorkspaceSessionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const [session, setSession] = useState<AuthMeData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadSession = useCallback(
    async (signal?: AbortSignal): Promise<AuthMeData | null> => {
      const res = await fetchCurrentUser(signal);
      if (signal?.aborted) return null;

      if (!res.ok) {
        setIsLoading(false);
        if (res.status === 401 || res.status === 403) {
          setSession(null);
          router.replace("/login");
          return null;
        }
        setErrorMessage(res.message);
        return null;
      }

      setSession(res.data);
      setErrorMessage(null);
      setIsLoading(false);
      return res.data;
    },
    [router]
  );

  useEffect(() => {
    const controller = new AbortController();

    async function loadInitial() {
      const res = await fetchCurrentUser(controller.signal);
      if (controller.signal.aborted) return;

      if (!res.ok) {
        setIsLoading(false);
        if (res.status === 401 || res.status === 403) {
          setSession(null);
          router.replace("/login");
          return;
        }
        setErrorMessage(res.message);
        return;
      }

      setSession(res.data);
      setErrorMessage(null);
      setIsLoading(false);
    }

    void loadInitial();
    return () => controller.abort();
  }, [router]);

  const refreshSession = useCallback(async () => {
    setErrorMessage(null);
    return loadSession();
  }, [loadSession]);

  const value = useMemo(
    () => ({
      session,
      isLoading,
      errorMessage,
      refreshSession,
    }),
    [session, isLoading, errorMessage, refreshSession]
  );

  return (
    <WorkspaceSessionContext.Provider value={value}>
      {children}
    </WorkspaceSessionContext.Provider>
  );
}

export function useWorkspaceSession() {
  return useContext(WorkspaceSessionContext);
}
