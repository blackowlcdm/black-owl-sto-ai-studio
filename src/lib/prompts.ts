import type {
  PromptTemplateRow,
  PromptType,
  PromptWorkflowSettings,
} from "@/lib/supabase/database.types";

export const PROMPT_CATEGORIES = [
  "Product Photography",
  "Food & Beverage",
  "Event Visual",
  "Interior & Ambience",
  "Branding & Campaign",
  "Social Media",
  "Illustration",
  "Background",
  "Other",
] as const;

export type PromptCategory = (typeof PROMPT_CATEGORIES)[number];

export type PromptFields = {
  title: string;
  prompt: string;
  negativePrompt: string | null;
  category: PromptCategory;
  tags: string[];
  promptType: PromptType;
  workflowSettings: PromptWorkflowSettings;
};

export type PromptLibraryItem = PromptTemplateRow & {
  creatorLabel: string;
  canEdit: boolean;
};

export type PromptActionState = { error: string };

export function isPromptCategory(value: unknown): value is PromptCategory {
  return (
    typeof value === "string" &&
    PROMPT_CATEGORIES.some((category) => category === value)
  );
}

export function isPromptType(value: unknown): value is PromptType {
  return value === "image" || value === "video";
}

export function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export function parsePromptFields(formData: FormData):
  | { fields: PromptFields }
  | { error: string } {
  const rawTitle = formData.get("title");
  const rawPrompt = formData.get("prompt");
  const rawNegativePrompt = formData.get("negative_prompt");
  const rawCategory = formData.get("category");
  const rawTags = formData.get("tags");
  const rawPromptType = formData.get("prompt_type");
  const rawMotionDirection = formData.get("motion_direction");
  const rawCameraMovement = formData.get("camera_movement");
  const rawLoopInstructions = formData.get("loop_instructions");
  const rawDuration = formData.get("duration");
  const rawAspectRatio = formData.get("aspect_ratio");

  if (
    typeof rawTitle !== "string" ||
    typeof rawPrompt !== "string" ||
    (rawNegativePrompt !== null && typeof rawNegativePrompt !== "string") ||
    typeof rawCategory !== "string" ||
    (rawTags !== null && typeof rawTags !== "string") ||
    (rawMotionDirection !== null && typeof rawMotionDirection !== "string") ||
    (rawCameraMovement !== null && typeof rawCameraMovement !== "string") ||
    (rawLoopInstructions !== null && typeof rawLoopInstructions !== "string") ||
    (rawDuration !== null && typeof rawDuration !== "string") ||
    (rawAspectRatio !== null && typeof rawAspectRatio !== "string")
  ) {
    return { error: "Prompt details are invalid." };
  }
  if (!isPromptType(rawPromptType)) {
    return { error: "Choose whether this is an image or video prompt." };
  }

  const title = rawTitle.trim();
  const prompt = rawPrompt.trim();
  const negativePrompt = rawNegativePrompt?.trim() ?? "";
  if (Array.from(title).length < 1 || Array.from(title).length > 120) {
    return { error: "Title must be between 1 and 120 characters." };
  }
  if (Array.from(prompt).length < 1 || Array.from(prompt).length > 4000) {
    return { error: "Prompt must be between 1 and 4000 characters." };
  }
  if (Array.from(negativePrompt).length > 2000) {
    return { error: "Negative prompt must be 2000 characters or fewer." };
  }
  if (!isPromptCategory(rawCategory)) {
    return { error: "Choose a valid prompt category." };
  }

  const parsedTags = (rawTags ?? "")
    .split(/[,\n]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
  if (parsedTags.some((tag) => Array.from(tag).length > 32)) {
    return { error: "Each tag must be 32 characters or fewer." };
  }
  const tags = Array.from(
    new Map(parsedTags.map((tag) => [tag.toLocaleLowerCase(), tag])).values(),
  );
  if (tags.length > 12) {
    return { error: "Use 12 tags or fewer." };
  }

  const workflowSettings: PromptWorkflowSettings = {};
  if (rawPromptType === "video") {
    const videoFields = [
      ["motionDirection", rawMotionDirection, 1200, "Motion direction"],
      ["cameraMovement", rawCameraMovement, 300, "Camera movement"],
      ["loopInstructions", rawLoopInstructions, 1200, "Loop instructions"],
      ["duration", rawDuration, 80, "Duration"],
      ["aspectRatio", rawAspectRatio, 32, "Aspect ratio"],
    ] as const;

    for (const [key, rawValue, maxLength, label] of videoFields) {
      const value = rawValue?.trim() ?? "";
      if (Array.from(value).length > maxLength) {
        return {
          error: `${label} must be ${maxLength} characters or fewer.`,
        };
      }
      if (value) {
        workflowSettings[key] = value;
      }
    }
  }

  return {
    fields: {
      title,
      prompt,
      negativePrompt: negativePrompt || null,
      category: rawCategory,
      tags,
      promptType: rawPromptType,
      workflowSettings,
    },
  };
}
