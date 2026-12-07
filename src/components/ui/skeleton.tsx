import type { CSSProperties, HTMLAttributes } from "react";

export type SkeletonProps = Omit<
  HTMLAttributes<HTMLDivElement>,
  "aria-hidden"
> & {
  width?: CSSProperties["width"];
  height?: CSSProperties["height"];
  radius?: "none" | "sm" | "md" | "lg" | "full";
};

const radiusClasses: Record<NonNullable<SkeletonProps["radius"]>, string> = {
  none: "rounded-none",
  sm: "rounded-sm",
  md: "rounded-md",
  lg: "rounded-lg",
  full: "rounded-full",
};

export function Skeleton({
  className,
  height,
  radius = "md",
  style,
  width,
  ...props
}: SkeletonProps) {
  return (
    <div
      {...props}
      aria-hidden="true"
      className={[
        "bg-surface-elevated motion-safe:animate-pulse",
        radiusClasses[radius],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{
        ...style,
        ...(width !== undefined ? { width } : {}),
        ...(height !== undefined ? { height } : {}),
      }}
    />
  );
}
