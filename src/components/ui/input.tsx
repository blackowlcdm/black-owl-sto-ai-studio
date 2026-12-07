import type { InputHTMLAttributes, ReactNode } from "react";

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  error?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
};

const baseClasses =
  "block h-10 w-full rounded-md border border-border bg-surface px-3 text-body text-foreground placeholder:text-muted transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-red-400/60";

export function Input({
  className,
  error = false,
  leftIcon,
  rightIcon,
  type = "text",
  ...inputProps
}: InputProps) {
  const ariaInvalid = error ? true : inputProps["aria-invalid"];

  return (
    <div className="relative w-full">
      <input
        {...inputProps}
        type={type}
        aria-invalid={ariaInvalid}
        className={[
          baseClasses,
          leftIcon ? "pl-10" : "",
          rightIcon ? "pr-10" : "",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      />
      {leftIcon ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-3 inline-flex items-center text-muted [&>svg]:size-4"
        >
          {leftIcon}
        </span>
      ) : null}
      {rightIcon ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-3 inline-flex items-center text-muted [&>svg]:size-4"
        >
          {rightIcon}
        </span>
      ) : null}
    </div>
  );
}
