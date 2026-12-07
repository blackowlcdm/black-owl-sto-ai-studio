"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireActiveProfile } from "@/lib/auth";
import { isDevelopmentPreview } from "@/lib/development-preview";
import {
  isUuid,
  parsePromptFields,
  type PromptActionState,
} from "@/lib/prompts";
import { createClient } from "@/lib/supabase/server";

export async function createPromptAction(
  _previousState: PromptActionState,
  formData: FormData,
): Promise<PromptActionState> {
  if (await isDevelopmentPreview()) {
    return { error: "Prompt changes are disabled in development preview." };
  }

  const parsed = parsePromptFields(formData);
  if ("error" in parsed) {
    return { error: parsed.error };
  }

  const supabase = await createClient();
  const { userId } = await requireActiveProfile(supabase);
  const { data: prompt, error } = await supabase
    .from("prompt_templates")
    .insert({
      title: parsed.fields.title,
      prompt: parsed.fields.prompt,
      negative_prompt: parsed.fields.negativePrompt,
      category: parsed.fields.category,
      tags: parsed.fields.tags,
      prompt_type: parsed.fields.promptType,
      workflow_settings: parsed.fields.workflowSettings,
      created_by: userId,
    })
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("Prompt creation failed.", error.code);
    return { error: "Unable to save the prompt. Please try again." };
  }
  if (!prompt) {
    return { error: "Unable to save the prompt. Please try again." };
  }

  revalidatePath("/prompts");
  redirect(`/prompts/${prompt.id}?notice=created`);
}

export async function updatePromptAction(
  promptId: string,
  _previousState: PromptActionState,
  formData: FormData,
): Promise<PromptActionState> {
  if (await isDevelopmentPreview()) {
    return { error: "Prompt changes are disabled in development preview." };
  }
  if (!isUuid(promptId)) {
    return { error: "Prompt not found or you do not have permission to edit it." };
  }

  const parsed = parsePromptFields(formData);
  if ("error" in parsed) {
    return { error: parsed.error };
  }

  const supabase = await createClient();
  const { userId, role } = await requireActiveProfile(supabase);
  let update = supabase
    .from("prompt_templates")
    .update({
      title: parsed.fields.title,
      prompt: parsed.fields.prompt,
      negative_prompt: parsed.fields.negativePrompt,
      category: parsed.fields.category,
      tags: parsed.fields.tags,
      prompt_type: parsed.fields.promptType,
      workflow_settings: parsed.fields.workflowSettings,
    })
    .eq("id", promptId);

  if (role === "operator") {
    update = update.eq("created_by", userId);
  }

  const { data: prompt, error } = await update.select("id").maybeSingle();
  if (error) {
    console.error("Prompt update failed.", error.code);
    return { error: "Unable to update the prompt. Please try again." };
  }
  if (!prompt) {
    return {
      error: "Prompt not found or you do not have permission to edit it.",
    };
  }

  revalidatePath("/prompts");
  revalidatePath(`/prompts/${promptId}`);
  redirect(`/prompts/${promptId}?notice=updated`);
}

export async function deletePromptAction(
  promptId: string,
): Promise<{ success: true } | { error: string }> {
  if (await isDevelopmentPreview()) {
    return { error: "Prompt changes are disabled in development preview." };
  }
  if (!isUuid(promptId)) {
    return { error: "Prompt not found or you do not have permission to delete it." };
  }

  const supabase = await createClient();
  const { userId, role } = await requireActiveProfile(supabase);
  let deletion = supabase
    .from("prompt_templates")
    .delete()
    .eq("id", promptId);

  if (role === "operator") {
    deletion = deletion.eq("created_by", userId);
  }

  const { data, error } = await deletion.select("id").maybeSingle();
  if (error) {
    console.error("Prompt deletion failed.", error.code);
    return { error: "Unable to delete the prompt. Please try again." };
  }
  if (!data) {
    return {
      error: "Prompt not found or you do not have permission to delete it.",
    };
  }

  revalidatePath("/prompts");
  revalidatePath(`/prompts/${promptId}`);
  return { success: true };
}

export async function setPromptFavoriteAction(
  promptId: string,
  favorite: boolean,
): Promise<{ success: true } | { error: string }> {
  if (await isDevelopmentPreview()) {
    return { error: "Favorites are not saved in development preview." };
  }
  if (!isUuid(promptId) || typeof favorite !== "boolean") {
    return { error: "The favorite request is invalid." };
  }

  const supabase = await createClient();
  const { userId } = await requireActiveProfile(supabase);

  if (favorite) {
    const { error } = await supabase
      .from("prompt_template_favorites")
      .insert({ user_id: userId, prompt_id: promptId });
    if (error) {
      console.error("Prompt favorite could not be saved.", error.code);
      return { error: "Unable to update the favorite. Please try again." };
    }
  } else {
    const { error } = await supabase
      .from("prompt_template_favorites")
      .delete()
      .eq("user_id", userId)
      .eq("prompt_id", promptId);
    if (error) {
      console.error("Prompt favorite could not be removed.", error.code);
      return { error: "Unable to update the favorite. Please try again." };
    }
  }

  revalidatePath("/prompts");
  revalidatePath(`/prompts/${promptId}`);
  return { success: true };
}
