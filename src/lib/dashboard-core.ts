import type { AppRole } from "@/lib/auth";
import type {
  GenerationJobStatus,
  ProjectStatus,
} from "@/lib/supabase/database.types";
import type { createClient } from "@/lib/supabase/server";

type SupabaseServerClient = Awaited<ReturnType<typeof createClient>>;

export type DashboardStats = {
  total: number;
  completed: number;
  inProgress: number;
  failed: number;
};

export type DashboardProject = {
  id: string;
  name: string;
  status: ProjectStatus;
  updatedAt: string;
};

export type DashboardJob = {
  id: string;
  prompt: string;
  status: GenerationJobStatus;
  projectName: string | null;
  createdAt: string;
};

export type DashboardData = {
  stats: DashboardStats;
  recentProjects: DashboardProject[];
  recentJobs: DashboardJob[];
};

export type ConfigurationItem = {
  label: string;
  configured: boolean;
  detail: string;
};

const IN_PROGRESS_STATUSES: GenerationJobStatus[] = [
  "queued",
  "processing",
  "submitted",
];

export class DashboardLoadError extends Error {
  constructor() {
    super("Dashboard data could not be loaded.");
    this.name = "DashboardLoadError";
  }
}

/**
 * Loads dashboard figures through the signed-in user's session so row-level
 * security applies. Operators are additionally scoped to their own records,
 * matching the Projects and Generator pages.
 */
export async function loadDashboardData(
  supabase: SupabaseServerClient,
  viewer: { userId: string; role: AppRole },
): Promise<DashboardData> {
  const isOperator = viewer.role === "operator";

  const countJobs = (statuses?: GenerationJobStatus[]) => {
    let query = supabase
      .from("generation_jobs")
      .select("id", { count: "exact", head: true });
    if (isOperator) query = query.eq("user_id", viewer.userId);
    if (statuses) query = query.in("status", statuses);
    return query;
  };

  let projectsQuery = supabase
    .from("projects")
    .select("id, name, status, updated_at")
    .eq("status", "active")
    .order("updated_at", { ascending: false })
    .limit(5);
  if (isOperator) projectsQuery = projectsQuery.eq("owner_id", viewer.userId);

  let jobsQuery = supabase
    .from("generation_jobs")
    .select("id, prompt, status, created_at, project_id")
    .order("created_at", { ascending: false })
    .limit(6);
  if (isOperator) jobsQuery = jobsQuery.eq("user_id", viewer.userId);

  const [total, completed, inProgress, failed, projects, jobs] =
    await Promise.all([
      countJobs(),
      countJobs(["completed"]),
      countJobs(IN_PROGRESS_STATUSES),
      countJobs(["failed"]),
      projectsQuery,
      jobsQuery,
    ]);

  const failedQuery = [total, completed, inProgress, failed, projects, jobs].find(
    (result) => result.error,
  );
  if (failedQuery?.error) {
    console.error("Dashboard query failed.", failedQuery.error.code);
    throw new DashboardLoadError();
  }

  const projectIds = [
    ...new Set(
      (jobs.data ?? [])
        .map((job) => job.project_id)
        .filter((id): id is string => id !== null),
    ),
  ];
  const projectNames = new Map<string, string>();
  if (projectIds.length > 0) {
    const { data, error } = await supabase
      .from("projects")
      .select("id, name")
      .in("id", projectIds);
    if (error) {
      console.error("Dashboard project lookup failed.", error.code);
      throw new DashboardLoadError();
    }
    for (const project of data ?? []) projectNames.set(project.id, project.name);
  }

  return {
    stats: {
      total: total.count ?? 0,
      completed: completed.count ?? 0,
      inProgress: inProgress.count ?? 0,
      failed: failed.count ?? 0,
    },
    recentProjects: (projects.data ?? []).map((project) => ({
      id: project.id,
      name: project.name,
      status: project.status,
      updatedAt: project.updated_at,
    })),
    recentJobs: (jobs.data ?? []).map((job) => ({
      id: job.id,
      prompt: job.prompt,
      status: job.status,
      projectName: job.project_id
        ? (projectNames.get(job.project_id) ?? null)
        : null,
      createdAt: job.created_at,
    })),
  };
}

/**
 * Reports only whether server-side settings are present. It never returns or
 * logs the values, and presence is not a live health check.
 */
export function getConfigurationStatus(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): ConfigurationItem[] {
  const isSet = (name: string) => Boolean(environment[name]?.trim());

  return [
    {
      label: "Generation storage",
      configured: isSet("SUPABASE_SERVICE_ROLE_KEY"),
      detail: "Server key for private output storage and job lifecycle",
    },
    {
      label: "Video worker endpoint",
      configured: isSet("STO_VIDEO_WORKER_TOKEN"),
      detail: "Token for the scheduled internal worker route",
    },
    {
      label: "Higgsfield credentials",
      configured: isSet("HF_CREDENTIALS"),
      detail: "Real video generation also requires explicit activation",
    },
  ];
}
