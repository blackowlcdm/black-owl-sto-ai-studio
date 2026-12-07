"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";

export function CopyPromptButton({
  prompt,
  label = "Copy prompt",
}: {
  prompt: string;
  label?: string;
}) {
  const [message, setMessage] = useState("");

  async function copyPrompt() {
    const target = label.replace(/^Copy /i, "").toLocaleLowerCase();
    try {
      await navigator.clipboard.writeText(prompt);
      setMessage(`${target} copied.`);
    } catch {
      setMessage(`Could not copy the ${target} in this browser.`);
    }
  }

  return (
    <div className="flex items-center gap-3">
      <Button onClick={copyPrompt} size="sm" type="button" variant="outline">
        {label}
      </Button>
      {message ? (
        <span aria-live="polite" className="text-small text-muted" role="status">
          {message}
        </span>
      ) : null}
    </div>
  );
}
