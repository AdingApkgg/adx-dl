import {
  Button as FluentButton,
  type ButtonProps as FluentButtonProps,
  mergeClasses,
  type SlotRenderFunction,
  useMergedRefs,
} from "@fluentui/react-components";
import { cloneElement, type ComponentProps, isValidElement, type ReactNode } from "react";

const appearances = {
  default: "primary",
  outline: "outline",
  secondary: "secondary",
  ghost: "subtle",
  destructive: "outline",
  link: "transparent",
} satisfies Record<string, NonNullable<FluentButtonProps["appearance"]>>;

const sizes = {
  default: "medium",
  xs: "small",
  sm: "small",
  lg: "large",
  touch: "large",
  "icon-touch": "large",
  icon: "medium",
  "icon-xs": "small",
  "icon-sm": "small",
  "icon-lg": "large",
} satisfies Record<string, NonNullable<FluentButtonProps["size"]>>;

type ButtonOptions = {
  variant?: keyof typeof appearances | null;
  size?: keyof typeof sizes | null;
};

type ButtonProps = ComponentProps<"button"> & ButtonOptions & { asChild?: boolean };
type AnchorProps = ComponentProps<"a">;

function buttonVariants({
  variant,
  size,
  className,
  class: extraClass,
}: ButtonOptions & { className?: string; class?: string } = {}) {
  return mergeClasses(
    "community-fluent-button",
    !!variant && `community-fluent-button--${variant}`,
    size?.startsWith("icon") && "community-fluent-button--icon",
    className,
    extraClass,
  );
}

function Button({
  variant = "default",
  size = "default",
  asChild = false,
  className,
  children,
  type,
  ref,
  ...props
}: ButtonProps) {
  const shared = {
    "data-slot": "button",
    "data-variant": variant,
    "data-size": size,
    className: buttonVariants({ variant, size, className }),
    appearance: appearances[variant ?? "default"],
    size: sizes[size ?? "default"],
  };

  const child = asChild && isValidElement<AnchorProps>(children) ? children : null;
  const anchorRef = useMergedRefs<HTMLAnchorElement>(
    child?.props.ref,
    asChild ? (ref as unknown as AnchorProps["ref"]) : undefined,
  );
  if (asChild) {
    if (child === null) return null;
    // Fluent's root slot supplies the styled anchor props. Keep the Router Link
    // as the actual navigation element so relative paths and prefetch still work.
    const anchor = props as unknown as AnchorProps;
    const disabled = props.disabled ||
      [child.props["aria-disabled"], anchor["aria-disabled"]].some(value => value === true || value === "true");
    const renderLink: SlotRenderFunction<AnchorProps> = (Component, slotProps) => {
      const className = mergeClasses(slotProps.className, child.props.className);
      const style = { ...slotProps.style, ...child.props.style };
      if (disabled) {
        return (
          <Component
            {...slotProps}
            className={className}
            style={style}
            href={undefined}
            aria-label={child.props["aria-label"] ?? anchor["aria-label"]}
            title={child.props.title ?? anchor.title}
            role={child.props.role ?? anchor.role ?? "link"}
            tabIndex={-1}
          >
            {child.props.children}
          </Component>
        );
      }
      return cloneElement(child, {
        ...slotProps,
        ...child.props,
        ref: slotProps.ref,
        className,
        style,
        href: child.props.href,
        tabIndex: child.props.tabIndex ?? anchor.tabIndex,
        role: child.props.role ?? anchor.role,
        "aria-disabled": child.props["aria-disabled"] ?? anchor["aria-disabled"],
        onKeyDown: child.props.onKeyDown ?? anchor.onKeyDown,
        onKeyUp: child.props.onKeyUp ?? anchor.onKeyUp,
        onClick: event => {
          child.props.onClick?.(event);
          if (!event.defaultPrevented) anchor.onClick?.(event);
        },
      });
    };
    return (
      <FluentButton
        {...anchor}
        {...shared}
        as="a"
        disabled={disabled}
        href={child.props.href}
        ref={anchorRef}
      >
        {renderLink as unknown as ReactNode}
      </FluentButton>
    );
  }

  const iconOnly = Boolean(size?.startsWith("icon"));
  return (
    <FluentButton
      {...props}
      {...shared}
      ref={ref}
      type={type ?? "submit"}
      icon={iconOnly ? { children } : undefined}
    >
      {iconOnly ? undefined : children}
    </FluentButton>
  );
}

export { Button, buttonVariants };
