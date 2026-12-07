import type { HTMLAttributes, ReactNode } from "react";

export type ErrorStateProps = Omit<
  HTMLAttributes<HTMLDivElement>,
  "children" | "role"
> & {
  title: ReactNode;
  description: ReactNode;
  icon?: ReactNode;
  retryAction?: ReactNode;
};

export function ErrorState({
  className,
  description,
  icon,
  retryAction,
  title,
  ...props
}: ErrorStateProps) {
  return (
    <div
      {...props}
      role="alert"
      className={[
        "flex w-full flex-col items-center gap-2 rounded-md border border-red-400/25 bg-red-400/5 px-4 py-4 text-center",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {icon ? (
        <span
          aria-hidden="true"
          className="inline-flex size-9 items-center justify-center rounded-md bg-red-400/10 text-red-300 [&>svg]:size-5"
        >
          {icon}
        </span>
      ) : null}
      <h3 className="text-ui font-medium text-red-300">{title}</h3>
      <p className="max-w-md text-ui text-muted">{description}</p>
      {retryAction ? <div className="pt-1">{retryAction}</div> : null}
    </div>
  );
}
