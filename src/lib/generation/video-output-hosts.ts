export function parseVideoOutputHosts(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  const hosts = value.split(",").map((item) => item.trim().toLowerCase());
  if (hosts.some((host) => !host || host.length > 253 || host.includes("*") ||
    !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host))) {
    throw new Error("HIGGSFIELD_VIDEO_OUTPUT_HOSTS must contain exact DNS hostnames.");
  }
  return [...new Set(hosts)];
}
