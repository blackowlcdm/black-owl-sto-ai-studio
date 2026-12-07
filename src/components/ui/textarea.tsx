import type { TextareaHTMLAttributes } from "react";

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  error?: boolean;
  resizable?: boolean;
};

const baseClasses =
  "block min-h-24 w-full rounded-md border border-border bg-surface px-3 py-2 text-body text-foreground placeholder:text-muted transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-red-400/60";

export function Textarea({
  className,
  error = false,
  resizable = true,
  ...textareaProps
}: TextareaProps) {
  const ariaInvalid = error ? true : textareaProps["aria-invalid"];

  return (
    <textarea
      {...textareaProps}
      aria-invalid={ariaInvalid}
      className={[
        baseClasses,
        resizable ? "resize-y" : "resize-none",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    />
  );
}
