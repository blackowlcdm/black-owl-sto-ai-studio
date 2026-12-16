import Link from "next/link";

import {
  AdminAccessRequired,
  PreviewUnavailable,
} from "@/components/layout/access-states";
import {
  PageHeader,
  pageMainClass,
  secondaryLinkClass,
} from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/ui/error-state";
import { loadTeamMembers, type TeamMember } from "@/lib/admin-data";
import { requireActiveProfile } from "@/lib/auth";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { formatDateTime } from "@/lib/job-status";

import { AddOperatorPanel } from "./add-operator-form";

export const metadata = { title: "Team & Users" };

export default async function TeamPage() {
  const header = (
    <PageHeader
      eyebrow="Administration"
      title="Team & Users"
      description="Workspace accounts, their roles, and whether they can sign in."
    />
  );

  if (await isDevelopmentPreview()) {
    return (
      <main id="main" className={pageMainClass}>
        {header}
        <PreviewUnavailable subject="Team & Users" />
      </main>
    );
  }

  const profile = await requireActiveProfile();
  if (profile.role !== "admin") {
    return (
      <main id="main" className={pageMainClass}>
        {header}
        <AdminAccessRequired />
      </main>
    );
  }

  let members: TeamMember[] | null = null;
  try {
    members = await loadTeamMembers(profile);
  } catch {
    members = null;
  }

  return (
    <main id="main" className={pageMainClass}>
      {header}

      <AddOperatorPanel />

      <p
        role="note"
        className="rounded-md border border-border-subtle bg-surface px-4 py-3 text-ui text-muted"
      >
        <span className="font-medium text-secondary">Not in the app yet:</span>{" "}
        changing roles, disabling accounts, resetting passwords, and adding
        administrators. A database owner makes those changes in Supabase.
      </p>

      {members === null ? (
        <ErrorState
          title="Team members could not be loaded"
          description="Account data is unavailable. Confirm the server key is configured, then try again."
          retryAction={
            <Link className={secondaryLinkClass} href="/team">
              Try again
            </Link>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border-subtle bg-surface">
          <table className="w-full min-w-[720px] text-left text-ui">
            <caption className="sr-only">Workspace members</caption>
            <thead className="text-small text-muted">
              <tr className="border-b border-border-subtle">
                <th scope="col" className="px-4 py-3 font-medium">Member</th>
                <th scope="col" className="px-4 py-3 font-medium">Role</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 font-medium">Joined</th>
                <th scope="col" className="px-4 py-3 font-medium">Last sign-in</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {members.map((member) => (
                <tr key={member.id}>
                  <th scope="row" className="px-4 py-3 font-normal">
                    <span className="block font-medium text-foreground">
                      {member.displayName ?? "Unnamed member"}
                      {member.id === profile.userId ? (
                        <span className="ml-2 text-small font-normal text-muted">(you)</span>
                      ) : null}
                    </span>
                    <span className="block text-small text-muted">
                      {member.email ?? "No email on record"}
                    </span>
                  </th>
                  <td className="px-4 py-3">
                    <Badge variant={member.role === "admin" ? "warning" : "secondary"} className="capitalize">
                      {member.role}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={member.isActive ? "success" : "outline"}>
                      {member.isActive ? "Active" : "Disabled"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-secondary">{formatDateTime(member.createdAt)}</td>
                  <td className="px-4 py-3 text-secondary">
                    {member.lastSignInAt ? formatDateTime(member.lastSignInAt) : "Never"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
