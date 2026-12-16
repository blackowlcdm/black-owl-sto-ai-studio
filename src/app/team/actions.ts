"use server";

import { revalidatePath } from "next/cache";

import { requireActiveProfile } from "@/lib/auth";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { parseOperatorInput, provisionOperator } from "@/lib/team-admin-core";

export type AddOperatorState =
  | { status: "idle" }
  | { status: "error"; error: string }
  | { status: "success"; displayName: string; email: string; password: string };

export async function addOperatorAction(
  _previousState: AddOperatorState,
  formData: FormData,
): Promise<AddOperatorState> {
  if (await isDevelopmentPreview()) {
    return { status: "error", error: "Account changes are disabled in development preview." };
  }

  const supabase = await createClient();
  const viewer = await requireActiveProfile(supabase);
  if (viewer.role !== "admin") {
    return { status: "error", error: "Only active administrators can add operators." };
  }

  const input = parseOperatorInput({
    displayName: formData.get("displayName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if ("error" in input) {
    return { status: "error", error: input.error };
  }

  let service: ReturnType<typeof createServiceClient>;
  try {
    service = createServiceClient();
  } catch {
    return { status: "error", error: "The server is missing its Supabase service key. Nothing was saved." };
  }

  const result = await provisionOperator({
    async createAuthUser({ email, password, displayName }) {
      const { data, error } = await service.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: displayName },
      });
      if (error || !data.user) {
        console.error("Operator auth account creation failed.", error?.code ?? error?.status ?? "no user");
        if (error?.code === "email_exists" || error?.code === "user_already_exists") {
          return { ok: false, reason: "exists" };
        }
        if (error?.code === "weak_password") {
          return { ok: false, reason: "weak_password" };
        }
        return { ok: false, reason: "failed" };
      }
      return { ok: true, userId: data.user.id };
    },
    async provisionProfile(userId, displayName) {
      // The administrator's own session, so the audit trigger records them.
      const { error } = await supabase.rpc("admin_provision_operator", {
        p_user_id: userId,
        p_display_name: displayName,
      });
      if (error) {
        console.error("Operator profile provisioning failed.", error.code);
        return { ok: false, code: error.code ?? null };
      }
      return { ok: true };
    },
    async deleteAuthUser(userId) {
      const { error } = await service.auth.admin.deleteUser(userId);
      if (error) {
        console.error("Rolling back the operator auth account failed.", error.code ?? error.status);
        return false;
      }
      return true;
    },
  }, input);

  if (!result.ok) {
    return { status: "error", error: result.error };
  }

  revalidatePath("/team");
  revalidatePath("/activity");
  return {
    status: "success",
    displayName: input.displayName,
    email: input.email,
    password: input.password,
  };
}
