export function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url?.trim() || !publishableKey?.trim()) {
    const missingVariables = [
      !url?.trim() && "NEXT_PUBLIC_SUPABASE_URL",
      !publishableKey?.trim() && "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    ].filter((variable): variable is string => Boolean(variable));

    throw new Error(
      `Missing required Supabase environment variable${missingVariables.length > 1 ? "s" : ""}: ${missingVariables.join(", ")}.`,
    );
  }

  return { url, publishableKey };
}
