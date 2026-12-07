import type { AssetView } from "@/lib/assets";
import type { GenerationJobView } from "@/lib/generation/results";
import type {
  ProjectRow,
  PromptTemplateRow,
} from "@/lib/supabase/database.types";

export const PREVIEW_PROFILE = {
  id: "00000000-0000-4000-8000-000000000001",
  displayName: "Maya Chen",
  email: "maya.chen@blackowl.example",
  role: "operator" as const,
  isActive: true,
};

export const PREVIEW_PROJECTS: ProjectRow[] = [
  {
    id: "10000000-0000-4000-8000-000000000001",
    name: "Autumn Campaign",
    description:
      "A warm, editorial campaign exploring seasonal color, tactile product details, and natural light.",
    status: "active",
    owner_id: PREVIEW_PROFILE.id,
    created_at: "2026-11-20T14:30:00.000Z",
    updated_at: "2026-11-25T18:15:00.000Z",
    archived_at: null,
  },
  {
    id: "10000000-0000-4000-8000-000000000002",
    name: "Product Launch",
    description:
      "Launch visuals and supporting concepts for the new product collection.",
    status: "active",
    owner_id: PREVIEW_PROFILE.id,
    created_at: "2026-11-14T09:00:00.000Z",
    updated_at: "2026-11-24T16:45:00.000Z",
    archived_at: null,
  },
  {
    id: "10000000-0000-4000-8000-000000000003",
    name: "Brand Exploration",
    description:
      "Early visual studies for a refined, nature-led brand direction.",
    status: "archived",
    owner_id: PREVIEW_PROFILE.id,
    created_at: "2026-10-28T11:20:00.000Z",
    updated_at: "2026-11-10T12:10:00.000Z",
    archived_at: "2026-11-10T12:10:00.000Z",
  },
];

export const PREVIEW_GENERATION_HISTORY: GenerationJobView[] = [
  {
    id: "20000000-0000-4000-8000-000000000001",
    project_id: PREVIEW_PROJECTS[0].id,
    prompt:
      "Minimal amber glass skincare bottle on sculptural stone, autumn leaves, soft window light, editorial still life",
    negative_prompt: "text, watermark, clutter",
    model: "gemini-3.1-flash-image",
    settings: {
      aspectRatio: "4:3",
      imageSize: "1K",
      numberOfOutputs: 1,
    },
    status: "completed",
    error_message: null,
    created_at: "2026-11-26T09:42:00.000Z",
    completed_at: "2026-11-26T09:42:18.000Z",
    images: [
      {
        path: "demo/autumn-campaign-preview.svg",
        mimeType: "image/svg+xml",
        bytes: 0,
        url: "/demo/autumn-campaign-preview.svg",
        downloadUrl: "/demo/autumn-campaign-preview.svg",
      },
    ],
  },
  {
    id: "20000000-0000-4000-8000-000000000002",
    project_id: PREVIEW_PROJECTS[1].id,
    prompt:
      "Modern product launch hero image, polished ceramic vessel on a deep charcoal plinth",
    negative_prompt: null,
    model: "gemini-3-pro-image",
    settings: {
      aspectRatio: "1:1",
      imageSize: "2K",
      numberOfOutputs: 1,
    },
    status: "failed",
    error_message: "Sample provider timeout for preview display.",
    created_at: "2026-11-25T16:18:00.000Z",
    completed_at: "2026-11-25T16:18:30.000Z",
    images: [],
  },
];

export const PREVIEW_ASSETS: AssetView[] = [
  {
    id: "20000000-0000-4000-8000-000000000001-1",
    generationJobId: "20000000-0000-4000-8000-000000000001",
    outputIndex: 1,
    ownerId: PREVIEW_PROFILE.id,
    projectId: PREVIEW_PROJECTS[0].id,
    projectName: PREVIEW_PROJECTS[0].name,
    title: "Minimal amber glass skincare bottle on sculptural stone...",
    prompt: PREVIEW_GENERATION_HISTORY[0].prompt,
    model: PREVIEW_GENERATION_HISTORY[0].model,
    createdAt: PREVIEW_GENERATION_HISTORY[0].created_at,
    filename: "autumn-campaign-demo.svg",
    storagePath: "demo/autumn-campaign-preview.svg",
    mimeType: "image/svg+xml",
    fileSize: null,
    width: null,
    height: null,
    imageUrl: "/demo/autumn-campaign-preview.svg",
    downloadUrl: "/demo/autumn-campaign-preview.svg",
  },
  {
    id: "20000000-0000-4000-8000-000000000003-1",
    generationJobId: "20000000-0000-4000-8000-000000000003",
    outputIndex: 1,
    ownerId: PREVIEW_PROFILE.id,
    projectId: PREVIEW_PROJECTS[1].id,
    projectName: PREVIEW_PROJECTS[1].name,
    title: "Sculptural ceramic vessel on a charcoal plinth...",
    prompt:
      "Sculptural ceramic vessel on a charcoal plinth, restrained product launch still life",
    model: "gemini-3-pro-image",
    createdAt: "2026-11-24T11:05:00.000Z",
    filename: "product-launch-demo.svg",
    storagePath: "demo/product-launch-preview.svg",
    mimeType: "image/svg+xml",
    fileSize: null,
    width: null,
    height: null,
    imageUrl: "/demo/product-launch-preview.svg",
    downloadUrl: "/demo/product-launch-preview.svg",
  },
  {
    id: "20000000-0000-4000-8000-000000000004-1",
    generationJobId: "20000000-0000-4000-8000-000000000004",
    outputIndex: 1,
    ownerId: PREVIEW_PROFILE.id,
    projectId: PREVIEW_PROJECTS[2].id,
    projectName: PREVIEW_PROJECTS[2].name,
    title: "Nature-led brand study with warm paper and botanical forms...",
    prompt:
      "Nature-led brand study with warm paper, botanical forms, and soft sculptural shadows",
    model: "gemini-3.1-flash-image",
    createdAt: "2026-11-18T14:30:00.000Z",
    filename: "brand-exploration-demo.svg",
    storagePath: "demo/brand-exploration-preview.svg",
    mimeType: "image/svg+xml",
    fileSize: null,
    width: null,
    height: null,
    imageUrl: "/demo/brand-exploration-preview.svg",
    downloadUrl: "/demo/brand-exploration-preview.svg",
  },
];

export const PREVIEW_PROMPTS: PromptTemplateRow[] = [
  {
    id: "30000000-0000-4000-8000-000000000001",
    title: "Amber Skincare Editorial",
    prompt:
      "Editorial product photograph of an amber glass skincare bottle on sculpted limestone, soft late-afternoon window light, subtle autumn botanicals, tactile material detail, warm neutral palette, premium beauty campaign, generous negative space",
    negative_prompt: "text, watermark, clutter, harsh reflections",
    category: "Product Photography",
    tags: ["skincare", "editorial", "autumn"],
    prompt_type: "image",
    workflow_settings: {},
    created_by: PREVIEW_PROFILE.id,
    created_at: "2026-11-25T10:15:00.000Z",
    updated_at: "2026-11-26T08:30:00.000Z",
  },
  {
    id: "30000000-0000-4000-8000-000000000002",
    title: "Citrus Table Study",
    prompt:
      "Overhead still life of blood oranges, torn linen, a small ceramic carafe and scattered leaves on a sun-warmed terracotta table, natural shadows, refined food magazine composition",
    negative_prompt: "plastic surfaces, artificial colors, text",
    category: "Food & Beverage",
    tags: ["citrus", "tabletop", "natural light"],
    prompt_type: "image",
    workflow_settings: {},
    created_by: PREVIEW_PROFILE.id,
    created_at: "2026-11-24T13:00:00.000Z",
    updated_at: "2026-11-24T13:00:00.000Z",
  },
  {
    id: "30000000-0000-4000-8000-000000000003",
    title: "After Hours Launch",
    prompt:
      "Intimate product launch gathering in a modern gallery after dusk, small groups in conversation, sculptural lighting, warm highlights against charcoal walls, candid editorial photography",
    negative_prompt: "crowded room, visible logos, flash photography",
    category: "Event Visual",
    tags: ["launch", "gallery", "evening"],
    prompt_type: "image",
    workflow_settings: {},
    created_by: "00000000-0000-4000-8000-000000000002",
    created_at: "2026-11-22T17:40:00.000Z",
    updated_at: "2026-11-23T09:10:00.000Z",
  },
  {
    id: "30000000-0000-4000-8000-000000000004",
    title: "Quiet Studio Interior",
    prompt:
      "A quiet creative studio with pale oak worktable, linen curtains and a single branch in a handmade vase, soft overcast daylight, restrained Japanese-inspired styling, realistic interior photography",
    negative_prompt: "people, busy decor, saturated colors",
    category: "Interior & Ambience",
    tags: ["interior", "studio", "calm"],
    prompt_type: "image",
    workflow_settings: {},
    created_by: PREVIEW_PROFILE.id,
    created_at: "2026-11-20T11:25:00.000Z",
    updated_at: "2026-11-21T14:00:00.000Z",
  },
  {
    id: "30000000-0000-4000-8000-000000000005",
    title: "Botanical Brand Campaign",
    prompt:
      "Premium brand campaign image with sculptural botanical forms, uncoated cream paper, precise shadows and a muted olive accent, art-directed still life, sophisticated and contemporary",
    negative_prompt: "legible text, logo, glossy finish",
    category: "Branding & Campaign",
    tags: ["brand", "botanical", "campaign"],
    prompt_type: "image",
    workflow_settings: {},
    created_by: "00000000-0000-4000-8000-000000000002",
    created_at: "2026-11-18T08:50:00.000Z",
    updated_at: "2026-11-22T15:15:00.000Z",
  },
  {
    id: "30000000-0000-4000-8000-000000000006",
    title: "Soft Grain Social Backdrop",
    prompt:
      "Minimal vertical social campaign backdrop, layered translucent paper shapes, soft grain, warm off-white and muted sage palette, broad central negative space, tactile and understated",
    negative_prompt: "text, lettering, hard gradients, high contrast",
    category: "Social Media",
    tags: ["social", "backdrop", "paper"],
    prompt_type: "image",
    workflow_settings: {},
    created_by: PREVIEW_PROFILE.id,
    created_at: "2026-11-16T12:05:00.000Z",
    updated_at: "2026-11-19T10:40:00.000Z",
  },
  {
    id: "30000000-0000-4000-8000-000000000007",
    title: "Hand-cut Herb Illustration",
    prompt:
      "Hand-cut paper illustration of rosemary sprigs and tiny blossoms, subtle handmade edges, layered paper shadows, limited palette of forest green, cream and dusty ochre",
    negative_prompt: "photorealism, text, gradients",
    category: "Illustration",
    tags: ["paper craft", "botanical", "illustration"],
    prompt_type: "image",
    workflow_settings: {},
    created_by: "00000000-0000-4000-8000-000000000002",
    created_at: "2026-11-12T16:20:00.000Z",
    updated_at: "2026-11-12T16:20:00.000Z",
  },
  {
    id: "30000000-0000-4000-8000-000000000008",
    title: "Warm Stone Texture",
    prompt:
      "Seamless visual study of softly weathered warm limestone, fine pores and understated tonal variation, evenly lit, no objects, suitable as a restrained editorial background",
    negative_prompt: "cracks, strong vignette, text",
    category: "Background",
    tags: ["texture", "stone", "neutral"],
    prompt_type: "image",
    workflow_settings: {},
    created_by: PREVIEW_PROFILE.id,
    created_at: "2026-11-09T10:00:00.000Z",
    updated_at: "2026-11-10T09:30:00.000Z",
  },
  {
    id: "30000000-0000-4000-8000-000000000009",
    title: "Venue Arrival Light Sweep",
    prompt:
      "Use the supplied venue still as the source frame. Keep the architecture and branded surfaces stable while bringing the room to life with subtle atmospheric movement.",
    negative_prompt: "warped architecture, flicker, added signage, abrupt cuts",
    category: "Event Visual",
    tags: ["image-to-video", "venue", "loop"],
    prompt_type: "video",
    workflow_settings: {
      motionDirection:
        "Light slowly travels across the floor toward the stage; haze drifts gently in the background.",
      cameraMovement: "Slow forward dolly with a slight upward tilt.",
      loopInstructions:
        "Return the light and haze to their opening positions for a seamless loop.",
      duration: "8 seconds",
      aspectRatio: "16:9",
    },
    created_by: PREVIEW_PROFILE.id,
    created_at: "2026-11-26T09:15:00.000Z",
    updated_at: "2026-11-26T09:15:00.000Z",
  },
  {
    id: "30000000-0000-4000-8000-000000000010",
    title: "Immersive Canopy Drift",
    prompt:
      "Animate the supplied abstract canopy visual for an entertainment venue display. Preserve the original palette, scale, and clean central viewing area.",
    negative_prompt: "camera shake, new text, rapid strobing, hard cuts",
    category: "Interior & Ambience",
    tags: ["image-to-video", "immersive", "ambient"],
    prompt_type: "video",
    workflow_settings: {
      motionDirection:
        "Soft color bands drift laterally while small highlights rise slowly through the frame.",
      cameraMovement: "Locked camera; no zoom or rotation.",
      loopInstructions:
        "Use continuous motion with matching first and last frames.",
      duration: "12 seconds",
      aspectRatio: "16:9",
      audienceUse: "Large-format ambient venue display",
    },
    created_by: "00000000-0000-4000-8000-000000000002",
    created_at: "2026-11-21T17:10:00.000Z",
    updated_at: "2026-11-24T11:20:00.000Z",
  },
];

export const PREVIEW_PROMPT_CREATOR_LABELS: Record<string, string> = {
  [PREVIEW_PROFILE.id]: PREVIEW_PROFILE.displayName,
  "00000000-0000-4000-8000-000000000002": "Jules Rivera",
};
