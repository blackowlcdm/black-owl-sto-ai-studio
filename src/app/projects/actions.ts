"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireActiveProfile } from "@/lib/auth";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { createClient } from "@/lib/supabase/server";

type ActionState = { error: string };

type ProjectFields =
  | { name: string; description: string | null }
  | { error: string };

function parseProjectFields(formData: FormData): ProjectFields {
  const rawName = formData.get("name");
  if (typeof rawName !== "string") {
    return { error: "Project name is required." };
  }

  const name = rawName.trim();
  const nameLength = Array.from(name).length;
  if (nameLength < 1 || nameLength > 120) {
    return { error: "Project name must be between 1 and 120 characters." };
  }

  const rawDescription = formData.get("description");
  if (rawDescription !== null && typeof rawDescription !== "string") {
    return { error: "Project description is invalid." };
  }

  const trimmedDescription = rawDescription?.trim() ?? "";
  if (Array.from(trimmedDescription).length > 2000) {
    return { error: "Project description must be 2000 characters or fewer." };
  }

  return {
    name,
    description: trimmedDescription || null,
  };
}

function isProjectId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export async function createProjectAction(
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (await isDevelopmentPreview()) {
    return { error: "Project changes are disabled in development preview." };
  }

  const fields = parseProjectFields(formData);
  if ("error" in fields) {
    return { error: fields.error };
  }

  const supabase = await createClient();
  const { userId } = await requireActiveProfile(supabase);
  const { data: project, error } = await supabase
    .from("projects")
    .insert({
      name: fields.name,
      description: fields.description,
      owner_id: userId,
    })
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("Project creation failed.", error.code);
    return { error: "Unable to create the project. Please try again." };
  }

  if (!project) {
    return { error: "Unable to create the project. Please try again." };
  }

  revalidatePath("/projects");
  redirect(`/projects/${project.id}?notice=created`);
}

export async function updateProjectAction(
  projectId: string,
  _previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  if (await isDevelopmentPreview()) {
    return { error: "Project changes are disabled in development preview." };
  }

  if (!isProjectId(projectId)) {
    return { error: "Project not found or you do not have permission to edit it." };
  }

  const fields = parseProjectFields(formData);
  if ("error" in fields) {
    return { error: fields.error };
  }

  const supabase = await createClient();
  const { userId, role } = await requireActiveProfile(supabase);
  let update = supabase
    .from("projects")
    .update({ name: fields.name, description: fields.description })
    .eq("id", projectId);

  if (role === "operator") {
    update = update.eq("owner_id", userId);
  }

  const { data: project, error } = await update.select("id").maybeSingle();
  if (error) {
    console.error("Project update failed.", error.code);
    return { error: "Unable to update the project. Please try again." };
  }

  if (!project) {
    return {
      error: "Project not found or you do not have permission to edit it.",
    };
  }

  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
  redirect(`/projects/${projectId}?notice=updated`);
}

export async function archiveProjectAction(
  projectId: string,
  previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  void previousState;
  void formData;

  if (await isDevelopmentPreview()) {
    return { error: "Project changes are disabled in development preview." };
  }

  if (!isProjectId(projectId)) {
    return { error: "Project not found or you do not have permission to archive it." };
  }

  const supabase = await createClient();
  const { userId, role } = await requireActiveProfile(supabase);
  let update = supabase
    .from("projects")
    .update({
      status: "archived",
      archived_at: new Date().toISOString(),
    })
    .eq("id", projectId)
    .eq("status", "active");

  if (role === "operator") {
    update = update.eq("owner_id", userId);
  }

  const { data: project, error } = await update.select("id").maybeSingle();
  if (error) {
    console.error("Project archive failed.", error.code);
    return { error: "Unable to archive the project. Please try again." };
  }

  if (!project) {
    return {
      error: "Project not found or you do not have permission to archive it.",
    };
  }

  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
  redirect(`/projects/${projectId}?notice=archived`);
}

export async function restoreProjectAction(
  projectId: string,
  previousState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  void previousState;
  void formData;

  if (await isDevelopmentPreview()) {
    return { error: "Project changes are disabled in development preview." };
  }

  if (!isProjectId(projectId)) {
    return { error: "Project not found or you do not have permission to restore it." };
  }

  const supabase = await createClient();
  const { userId, role } = await requireActiveProfile(supabase);
  let update = supabase
    .from("projects")
    .update({ status: "active", archived_at: null })
    .eq("id", projectId)
    .eq("status", "archived");

  if (role === "operator") {
    update = update.eq("owner_id", userId);
  }

  const { data: project, error } = await update.select("id").maybeSingle();
  if (error) {
    console.error("Project restore failed.", error.code);
    return { error: "Unable to restore the project. Please try again." };
  }

  if (!project) {
    return {
      error: "Project not found or you do not have permission to restore it.",
    };
  }

  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
  redirect(`/projects/${projectId}?notice=restored`);
}
