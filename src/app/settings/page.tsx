import { signOutAction } from "@/app/actions";
import { PageHeader, pageMainClass } from "@/components/layout/page-header";
import { PreviewUnavailable } from "@/components/layout/access-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireActiveProfile } from "@/lib/auth";
import { getConfigurationStatus } from "@/lib/dashboard";
import { isDevelopmentPreview } from "@/lib/development-preview";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const header = (
    <PageHeader
      eyebrow="Account"
      title="Settings"
      description="Your account details and, for administrators, server configuration status."
    />
  );

  if (await isDevelopmentPreview()) {
    return (
      <main id="main" className={pageMainClass}>
        {header}
        <PreviewUnavailable subject="Settings" />
      </main>
    );
  }

  const supabase = await createClient();
  const profile = await requireActiveProfile(supabase);
  const [{ data: claims }, { data: ownProfile }] = await Promise.all([
    supabase.auth.getClaims(),
    // RLS allows each user to read only their own profile row.
    supabase.from("profiles").select("display_name").eq("id", profile.userId).maybeSingle(),
  ]);
  const email =
    typeof claims?.claims?.email === "string" ? claims.claims.email : null;

  const account = [
    { label: "Name", value: ownProfile?.display_name ?? "Not set" },
    { label: "Email", value: email ?? "Not available" },
    { label: "Role", value: profile.role === "admin" ? "Administrator" : "Operator" },
  ];

  return (
    <main id="main" className={pageMainClass}>
      {header}

      <section aria-labelledby="account-title" className="space-y-3">
        <h2 id="account-title" className="text-h3 font-semibold text-foreground">
          Account
        </h2>
        <dl className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface">
          {account.map((item) => (
            <div key={item.label} className="grid gap-1 px-4 py-3 sm:grid-cols-[160px_1fr]">
              <dt className="text-ui text-muted">{item.label}</dt>
              <dd className="min-w-0 break-words text-ui text-foreground">{item.value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-small text-muted">
          Name and role are managed by a workspace administrator.
        </p>
        <form action={signOutAction}>
          <Button type="submit" variant="outline">
            Sign out
          </Button>
        </form>
      </section>

      {profile.role === "admin" ? (
        <section
          aria-labelledby="configuration-title"
          className="space-y-3 border-t border-border-subtle pt-6"
        >
          <div>
            <h2 id="configuration-title" className="text-h3 font-semibold text-foreground">
              Server configuration
            </h2>
            <p className="mt-1 text-ui text-muted">
              Shows whether required server settings are present. This is not a
              live health check, values are never displayed, and settings are
              changed in the hosting environment, not here.
            </p>
          </div>
          <ul className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface">
            {getConfigurationStatus().map((item) => (
              <li key={item.label} className="flex items-start justify-between gap-3 px-4 py-3">
                <span className="min-w-0">
                  <span className="block text-ui text-foreground">{item.label}</span>
                  <span className="block text-small text-muted">{item.detail}</span>
                </span>
                <Badge variant={item.configured ? "success" : "outline"} className="shrink-0">
                  {item.configured ? "Configured" : "Not set"}
                </Badge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
