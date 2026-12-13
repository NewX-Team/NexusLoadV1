import type { ReactNode } from "react";
import { WorkspaceSessionProvider } from "@/components/WorkspaceSessionContext";
import { CompanyWorkspaceShell } from "@/components/CompanyWorkspaceShell";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceSessionProvider>
      <CompanyWorkspaceShell>{children}</CompanyWorkspaceShell>
    </WorkspaceSessionProvider>
  );
}
