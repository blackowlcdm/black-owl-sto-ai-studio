"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  DEVELOPMENT_PREVIEW_COOKIE,
  isDevelopmentPreview,
} from "@/lib/development-preview";
import { getAuthState } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { MissingSupabaseConfigError } from "@/lib/supabase/env";

export async function signInAction(
  _previousState: { error: string },
  formData: FormData,
): Promise<{ error: string }> {
  if (await isDevelopmentPreview()) {
    redirect("/");
  }

  const email = formData.get("email");
  const password = formData.get("password");

  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    !email.trim() ||
    !password
  ) {
    return { error: "Enter your email and password." };
  }

  let supabase: Awaited<ReturnType<typeof createClient>>;
  try {
    supabase = await createClient();
  } catch (error) {
    if (error instanceof MissingSupabaseConfigError) {
      return {
        error: "Authentication is unavailable. Please contact an administrator.",
      };
    }

    throw error;
  }

  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error) {
    const status = error.status;
    if (
      status === 429 ||
      (typeof status === "number" && status >= 500) ||
      error.name === "AuthRetryableFetchError"
    ) {
      return {
        error: "Sign-in is temporarily unavailable. Please try again.",
      };
    }

    return { error: "Invalid email or password." };
  }

  const authState = await getAuthState(supabase);
  if (authState.status !== "authenticated") {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      throw signOutError;
    }

    return {
      error:
        authState.status === "unauthorized"
          ? "This account is not authorized to access the workspace."
          : "Invalid email or password.",
    };
  }

  redirect("/");
}

export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();

  if (error) {
    throw error;
  }

  redirect("/login");
}

export async function startDevelopmentPreviewAction(): Promise<void> {
  if (process.env.NODE_ENV !== "development") {
    redirect("/login");
  }

  const cookieStore = await cookies();
  cookieStore.set(DEVELOPMENT_PREVIEW_COOKIE, "enabled", {
    httpOnly: true,
    maxAge: 60 * 60 * 8,
    path: "/",
    sameSite: "lax",
    secure: false,
  });

  redirect("/");
}

export async function exitDevelopmentPreviewAction(): Promise<void> {
  if (process.env.NODE_ENV !== "development") {
    redirect("/login");
  }

  const cookieStore = await cookies();
  cookieStore.delete(DEVELOPMENT_PREVIEW_COOKIE);
  redirect("/login");
}
