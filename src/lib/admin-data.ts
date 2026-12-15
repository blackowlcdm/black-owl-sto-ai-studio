import "server-only";

import type { AuthContext } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import {
  WorkspaceDataError,
  type AuditEventRow,
} from "@/lib/workspace-insights-core";

export type TeamMember = {
  id: string;
  displayName: string | null;
  email: string | null;
  role: "admin" | "operator";
  isActive: boolean;
  createdAt: string;
  lastSignInAt: string | null;
};

const AUTH_USER_PAGE_SIZE = 1000;

function assertAdmin(viewer: AuthContext) {
  // Callers must verify the session first; this is a second, server-side guard
  // so the service client can never be reached on behalf of an operator.
  if (viewer.role !== "admin") {
    throw new WorkspaceDataError("Administrator access is required.");
  }
}

/**
 * Read-only team listing. Profiles are readable by service_role (SELECT only);
 * emails come from the Auth admin API. No profile writes happen here.
 */
export async function loadTeamMembers(viewer: AuthContext): Promise<TeamMember[]> {
  assertAdmin(viewer);
  const service = createServiceClient();

  const [profiles, users] = await Promise.all([
    service
      .from("profiles")
      .select("id, display_name, role, is_active, created_at")
      .order("created_at", { ascending: true }),
    service.auth.admin.listUsers({ page: 1, perPage: AUTH_USER_PAGE_SIZE }),
  ]);

  if (profiles.error) {
    console.error("Team profile query failed.", profiles.error.code);
    throw new WorkspaceDataError("Team members could not be loaded.");
  }
  if (users.error) {
    console.error("Team auth user query failed.", users.error.status);
    throw new WorkspaceDataError("Team members could not be loaded.");
  }

  const authUsers = new Map(users.data.users.map((user) => [user.id, user]));
  return (profiles.data ?? []).map((profile) => {
    const authUser = authUsers.get(profile.id);
    return {
      id: profile.id,
      displayName: profile.display_name,
      email: authUser?.email ?? null,
      role: profile.role,
      isActive: profile.is_active,
      createdAt: profile.created_at,
      lastSignInAt: authUser?.last_sign_in_at ?? null,
    };
  });
}

export const AUDIT_PAGE_SIZE = 100;

export async function loadAuditEvents(
  viewer: AuthContext,
): Promise<{ events: AuditEventRow[]; names: Map<string, string> }> {
  assertAdmin(viewer);
  const service = createServiceClient();

  const [events, profiles] = await Promise.all([
    service
      .from("audit_events")
      .select("id, event_type, actor_id, target_user_id, details, created_at")
      .order("created_at", { ascending: false })
      .limit(AUDIT_PAGE_SIZE),
    service.from("profiles").select("id, display_name"),
  ]);

  if (events.error || profiles.error) {
    console.error(
      "Audit query failed.",
      events.error?.code ?? profiles.error?.code,
    );
    throw new WorkspaceDataError("Activity logs could not be loaded.");
  }

  const names = new Map<string, string>();
  for (const profile of profiles.data ?? []) {
    if (profile.display_name) names.set(profile.id, profile.display_name);
  }
  return {
    events: (events.data ?? []).map((event) => ({
      ...event,
      details:
        event.details && typeof event.details === "object" && !Array.isArray(event.details)
          ? (event.details as Record<string, unknown>)
          : {},
    })),
    names,
  };
}

/** Display names for usage breakdowns; admin only, read-only. */
export async function loadProfileNames(viewer: AuthContext) {
  assertAdmin(viewer);
  const { data, error } = await createServiceClient()
    .from("profiles")
    .select("id, display_name");
  if (error) {
    console.error("Profile name query failed.", error.code);
    throw new WorkspaceDataError("Team names could not be loaded.");
  }
  return new Map(
    (data ?? [])
      .filter((profile) => profile.display_name)
      .map((profile) => [profile.id, profile.display_name as string]),
  );
}
