import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export type AppRole = "admin" | "operator";

export type AuthContext = {
  userId: string;
  role: AppRole;
};

export type AuthState =
  | { status: "unauthenticated" }
  | { status: "unauthorized" }
  | { status: "authenticated"; context: AuthContext };

export async function getAuthState(
  existingClient?: SupabaseServerClient,
): Promise<AuthState> {
  const supabase = existingClient ?? (await createClient());
  const { data, error } = await supabase.auth.getClaims();

  if (error) {
    if (error.status === 400 || error.status === 401) {
      return { status: "unauthenticated" };
    }

    throw error;
  }

  const userId = data?.claims?.sub;
  if (typeof userId !== "string") {
    return { status: "unauthenticated" };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, role, is_active")
    .eq("id", userId)
    .maybeSingle();

  if (profileError) {
    throw profileError;
  }

  if (
    !profile ||
    profile.id !== userId ||
    profile.is_active !== true ||
    (profile.role !== "admin" && profile.role !== "operator")
  ) {
    return { status: "unauthorized" };
  }

  return {
    status: "authenticated",
    context: {
      userId: profile.id,
      role: profile.role,
    },
  };
}

export async function requireActiveProfile(
  existingClient?: SupabaseServerClient,
): Promise<AuthContext> {
  const supabase = existingClient ?? (await createClient());
  const authState = await getAuthState(supabase);

  if (authState.status === "unauthenticated") {
    redirect("/login");
  }

  if (authState.status === "unauthorized") {
    const { error } = await supabase.auth.signOut();
    if (error) {
      throw error;
    }

    redirect("/login?reason=account");
  }

  return authState.context;
}
