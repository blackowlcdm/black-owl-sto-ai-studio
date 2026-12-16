import Image from "next/image";
import { redirect } from "next/navigation";

import { isDevelopmentPreview } from "@/lib/development-preview";
import { LoginForm } from "./login-form";

type LoginPageProps = {
  searchParams: Promise<{ reason?: string }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  if (await isDevelopmentPreview()) {
    redirect("/");
  }

  const { reason } = await searchParams;
  const initialError =
    reason === "account"
      ? "This account is not authorized to access the workspace."
      : "";

  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <section className="w-full max-w-md rounded-lg border border-border-subtle bg-surface p-6 shadow-2xl shadow-black/20 sm:p-8">
        <div className="mb-8">
          <Image
            alt="Black Owl"
            className="h-16 w-auto"
            height={160}
            priority
            src="/brand/black-owl-wordmark.png"
            width={430}
          />
          <h1 className="mt-2 text-h2 font-semibold text-foreground">
            STO AI Studio
          </h1>
          <p className="mt-5 text-h3 font-medium text-foreground">
            Sign in to your workspace
          </p>
          <p className="mt-2 text-ui text-muted">
            Use the account provided by your administrator.
          </p>
        </div>

        <LoginForm
          initialError={initialError}
          previewAvailable={process.env.NODE_ENV === "development"}
        />
      </section>
    </main>
  );
}
