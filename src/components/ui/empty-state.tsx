import type { HTMLAttributes, ReactNode } from "react";

export type EmptyStateProps = Omit<
  HTMLAttributes<HTMLDivElement>,
  "children"
> & {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
};

export function EmptyState({
  action,
  className,
  description,
  icon,
  title,
  ...props
}: EmptyStateProps) {
  return (
    <div
      {...props}
      className={[
        "flex w-full flex-col items-center justify-center gap-2 px-4 py-8 text-center",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {icon ? (
        <span
          aria-hidden="true"
          className="mb-1 inline-flex size-10 items-center justify-center rounded-lg bg-surface-elevated text-secondary [&>svg]:size-5"
        >
          {icon}
        </span>
      ) : null}
      <h3 className="text-body font-medium text-foreground">{title}</h3>
      {description ? (
        <p className="max-w-sm text-ui text-muted">{description}</p>
      ) : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}
