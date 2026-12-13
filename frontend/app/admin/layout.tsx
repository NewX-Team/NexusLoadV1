import type { ReactNode } from "react";
import { WorkspaceSessionProvider } from "@/components/WorkspaceSessionContext";
import { AdminWorkspaceShell } from "@/components/AdminWorkspaceShell";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceSessionProvider>
      <AdminWorkspaceShell>{children}</AdminWorkspaceShell>
    </WorkspaceSessionProvider>
  );
}
