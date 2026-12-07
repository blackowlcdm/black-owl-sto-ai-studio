"use client";

import { useActionState, useState } from "react";

import {
  signInAction,
  startDevelopmentPreviewAction,
} from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function LoginForm({
  initialError,
  previewAvailable,
}: {
  initialError: string;
  previewAvailable: boolean;
}) {
  const [state, formAction, isPending] = useActionState(signInAction, {
    error: initialError,
  });
  const [passwordVisible, setPasswordVisible] = useState(false);

  return (
    <>
      <form action={formAction} className="space-y-5">
        <div className="space-y-2">
          <label
            htmlFor="email"
            className="block text-ui font-medium text-secondary"
          >
            Email
          </label>
          <Input
            autoComplete="email"
            autoCapitalize="none"
            className="h-11"
            disabled={isPending}
            id="email"
            name="email"
            placeholder="name@company.com"
            required
            type="email"
          />
        </div>

        <div className="space-y-2">
          <label
            htmlFor="password"
            className="block text-ui font-medium text-secondary"
          >
            Password
          </label>
          <div className="relative">
            <Input
              autoComplete="current-password"
              className="h-11 pr-16"
              disabled={isPending}
              id="password"
              name="password"
              required
              type={passwordVisible ? "text" : "password"}
            />
            <button
              aria-label={passwordVisible ? "Hide password" : "Show password"}
              aria-pressed={passwordVisible}
              className="absolute inset-y-0 right-3 my-auto h-fit rounded-sm px-1 text-small font-medium text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-50"
              disabled={isPending}
              onClick={() => setPasswordVisible((visible) => !visible)}
              type="button"
            >
              {passwordVisible ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        {state.error ? (
          <p
            aria-live="polite"
            className="rounded-md border border-red-400/30 bg-red-400/5 px-3 py-2 text-ui text-red-300"
            role="alert"
          >
            {state.error}
          </p>
        ) : null}

        <Button
          className="w-full"
          disabled={isPending}
          isLoading={isPending}
          type="submit"
        >
          {isPending ? "Signing in..." : "Sign in"}
        </Button>
      </form>
      <p className="text-center text-small text-muted">
        Invite-only access. Contact your administrator if you need an account.
      </p>
      {previewAvailable ? (
        <>
          <div className="flex items-center gap-3 text-caption text-muted">
            <span className="h-px flex-1 bg-border-subtle" />
            <span>LOCAL UI PREVIEW</span>
            <span className="h-px flex-1 bg-border-subtle" />
          </div>
          <form action={startDevelopmentPreviewAction}>
            <Button className="w-full" type="submit" variant="outline">
              Preview Demo
            </Button>
          </form>
          <p className="text-center text-caption text-muted">
            Mock data only. No Supabase session or AI generation will be used.
          </p>
        </>
      ) : null}
    </>
  );
}
