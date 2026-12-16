// Pure helpers for shared projects. Every active member sees every project;
// only the owner or an administrator may edit, archive, or restore one.

export const PROJECT_RESULTS_PAGE_SIZE = 24;

export type ProjectViewer = { userId: string; role: "admin" | "operator" };

export function canManageProject(project: { owner_id: string }, viewer: ProjectViewer) {
  return viewer.role === "admin" || project.owner_id === viewer.userId;
}

export function projectOwnerLabel(
  ownerId: string,
  viewerId: string,
  names: ReadonlyMap<string, string>,
) {
  if (ownerId === viewerId) return "You";
  return names.get(ownerId)?.trim() || `User ${ownerId.slice(0, 8)}`;
}

export function parseResultsPage(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  const page = Number(raw ?? "1");
  return Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1;
}
