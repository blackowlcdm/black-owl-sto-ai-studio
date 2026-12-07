import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "destructive";

export type ButtonSize = "sm" | "md" | "lg";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
};

type IconButtonProps = Omit<
  ButtonProps,
  "children" | "leftIcon" | "rightIcon"
> & {
  icon: ReactNode;
  "aria-label": string;
};

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-primary-action text-primary-action-foreground hover:bg-primary-action/90",
  secondary:
    "bg-surface-elevated text-foreground hover:bg-surface-elevated/80",
  outline:
    "border border-border bg-transparent text-foreground hover:bg-surface",
  ghost:
    "bg-transparent text-secondary hover:bg-surface-elevated hover:text-foreground",
  destructive:
    "border border-red-400/35 bg-transparent text-red-400 hover:bg-red-400/10",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-small",
  md: "h-9 px-4 text-ui",
  lg: "h-11 px-5 text-body",
};

const iconButtonSizeClasses: Record<ButtonSize, string> = {
  sm: "size-8",
  md: "size-9",
  lg: "size-11",
};

const baseClasses =
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:pointer-events-none disabled:opacity-50";

type ButtonBaseProps = ButtonProps & {
  iconOnly?: boolean;
};

function ButtonBase({
  children,
  className,
  variant = "primary",
  size = "md",
  isLoading = false,
  leftIcon,
  rightIcon,
  disabled,
  type = "button",
  iconOnly = false,
  ...buttonProps
}: ButtonBaseProps) {
  const leadingContent = isLoading ? (
    <span
      aria-hidden="true"
      className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent"
    />
  ) : (
    leftIcon
  );

  return (
    <button
      {...buttonProps}
      type={type}
      disabled={disabled || isLoading}
      aria-busy={isLoading ? true : buttonProps["aria-busy"]}
      className={[
        baseClasses,
        variantClasses[variant],
        iconOnly ? `${iconButtonSizeClasses[size]} gap-0 p-0` : sizeClasses[size],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {leadingContent ? (
        <span
          aria-hidden="true"
          className="inline-flex size-4 shrink-0 items-center justify-center [&>svg]:size-full"
        >
          {leadingContent}
        </span>
      ) : null}
      {children}
      {rightIcon ? (
        <span
          aria-hidden="true"
          className="inline-flex size-4 shrink-0 items-center justify-center [&>svg]:size-full"
        >
          {rightIcon}
        </span>
      ) : null}
    </button>
  );
}

export function Button(props: ButtonProps) {
  return <ButtonBase {...props} />;
}

export function IconButton({ icon, ...props }: IconButtonProps) {
  return <ButtonBase {...props} iconOnly leftIcon={icon} />;
}
