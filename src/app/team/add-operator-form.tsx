"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  checkTemporaryPassword,
  DISPLAY_NAME_MAX,
  generateTemporaryPassword,
} from "@/lib/team-admin-core";

import { addOperatorAction, type AddOperatorState } from "./actions";

const labelClass = "block text-small font-medium text-secondary";

export function AddOperatorPanel() {
  const [open, setOpen] = useState(false);
  // A new key gives a fresh form and clears the last result.
  const [formKey, setFormKey] = useState(0);

  function close() {
    setOpen(false);
    setFormKey((key) => key + 1);
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border-subtle bg-surface px-4 py-3">
        <p className="text-ui text-muted">
          Add a teammate as an operator. They can generate and review, but cannot open administration pages.
        </p>
        <Button onClick={() => setOpen(true)} type="button">
          Add operator
        </Button>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="add-operator-title"
      className="rounded-lg border border-border bg-surface p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-mono text-caption tracking-[0.16em] text-muted uppercase">New account</p>
          <h2 className="mt-1 text-h3 text-foreground" id="add-operator-title">Add operator</h2>
        </div>
        <Button onClick={close} size="sm" type="button" variant="ghost">
          Close
        </Button>
      </div>
      <AddOperatorForm key={formKey} onAddAnother={() => setFormKey((key) => key + 1)} />
    </section>
  );
}

function AddOperatorForm({ onAddAnother }: { onAddAnother: () => void }) {
  const [state, formAction, isPending] = useActionState<AddOperatorState, FormData>(
    addOperatorAction,
    { status: "idle" },
  );
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const passwordHint = password ? checkTemporaryPassword(password) : null;

  if (state.status === "success") {
    return <OperatorCreated state={state} onAddAnother={onAddAnother} />;
  }

  return (
    <form action={formAction} className="mt-5 space-y-5" noValidate>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <label className={labelClass} htmlFor="operator-name">Display name</label>
          <Input
            autoComplete="off"
            disabled={isPending}
            id="operator-name"
            maxLength={DISPLAY_NAME_MAX}
            name="displayName"
            onChange={(event) => setDisplayName(event.target.value)}
            required
            value={displayName}
          />
          <p className="text-caption text-muted">Shown as the PIC in Review Studio.</p>
        </div>
        <div className="space-y-1.5">
          <label className={labelClass} htmlFor="operator-email">Email</label>
          <Input
            autoComplete="off"
            disabled={isPending}
            id="operator-email"
            inputMode="email"
            maxLength={254}
            name="email"
            onChange={(event) => setEmail(event.target.value)}
            required
            type="email"
            value={email}
          />
          <p className="text-caption text-muted">They sign in with this address. No email is sent.</p>
        </div>
      </div>

      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="operator-password">Temporary password</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            aria-describedby="operator-password-hint"
            autoComplete="new-password"
            className="min-w-0 flex-1 font-mono"
            disabled={isPending}
            id="operator-password"
            name="password"
            onChange={(event) => setPassword(event.target.value)}
            required
            spellCheck={false}
            type={showPassword ? "text" : "password"}
            value={password}
          />
          <Button
            disabled={isPending}
            onClick={() => {
              setPassword(generateTemporaryPassword());
              setShowPassword(true);
            }}
            type="button"
            variant="secondary"
          >
            Generate
          </Button>
          <Button
            aria-pressed={showPassword}
            disabled={isPending}
            onClick={() => setShowPassword((value) => !value)}
            type="button"
            variant="outline"
          >
            {showPassword ? "Hide" : "Show"}
          </Button>
        </div>
        <p className={passwordHint ? "text-caption text-red-300" : "text-caption text-muted"} id="operator-password-hint">
          {passwordHint ?? "At least 12 characters, no spaces. Share it privately; the app has no password change yet."}
        </p>
      </div>

      {state.status === "error" ? (
        <p
          aria-live="polite"
          className="rounded-md border border-red-400/30 bg-red-400/5 px-3 py-2 text-ui text-red-300"
          role="alert"
        >
          {state.error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 border-t border-border-subtle pt-4">
        <Button disabled={isPending} isLoading={isPending} type="submit">
          {isPending ? "Creating account..." : "Create operator"}
        </Button>
        <p className="text-caption text-muted">
          Role is always operator. Administrators are added by a database owner.
        </p>
      </div>
    </form>
  );
}

function OperatorCreated({
  state,
  onAddAnother,
}: {
  state: Extract<AddOperatorState, { status: "success" }>;
  onAddAnother: () => void;
}) {
  return (
    <div className="mt-5 space-y-4" role="status">
      <p className="text-ui text-foreground">
        <span className="font-semibold">{state.displayName}</span> can now sign in as an operator.
      </p>
      <dl className="grid gap-px overflow-hidden rounded-md border border-border-subtle bg-border-subtle sm:grid-cols-2">
        <CopyField label="Email" value={state.email} />
        <CopyField label="Temporary password" value={state.password} />
      </dl>
      <p className="text-caption text-muted">
        The password is shown only here. Copy it now and send it privately, not in a group chat.
      </p>
      <Button onClick={onAddAnother} type="button" variant="secondary">
        Add another operator
      </Button>
    </div>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <div className="flex items-center justify-between gap-3 bg-surface px-4 py-3">
      <div className="min-w-0">
        <dt className="font-mono text-caption tracking-[0.12em] text-muted uppercase">{label}</dt>
        <dd className="truncate font-mono text-ui text-foreground">{value}</dd>
      </div>
      <Button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopyState("copied");
          } catch {
            setCopyState("failed");
          }
        }}
        size="sm"
        type="button"
        variant="outline"
      >
        {copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy failed" : "Copy"}
      </Button>
    </div>
  );
}
