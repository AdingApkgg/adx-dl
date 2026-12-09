import {
  Button as KumoButton,
  LinkButton,
  buttonVariants as kumoButtonVariants,
} from "@cloudflare/kumo/components/button";
import { Button as KumoNativeButton } from "@cloudflare/kumo/primitives/button";
import { LinkProvider, type LinkComponentProps } from "@cloudflare/kumo/utils";
import {
  cloneElement,
  type ComponentProps,
  type CSSProperties,
  createContext,
  forwardRef,
  isValidElement,
  type ReactElement,
  type Ref,
  useContext,
  useMemo,
} from "react";

const variants = {
  default: "primary",
  outline: "outline",
  secondary: "secondary",
  ghost: "ghost",
  destructive: "destructive",
  link: "ghost",
} as const;

const sizes = {
  default: "base",
  xs: "xs",
  sm: "sm",
  lg: "lg",
  touch: "lg",
  "icon-touch": "lg",
  icon: "base",
  "icon-xs": "xs",
  "icon-sm": "sm",
  "icon-lg": "lg",
} as const;

type ButtonOptions = {
  variant?: keyof typeof variants | null;
  size?: keyof typeof sizes | null;
};
type ButtonProps = ComponentProps<"button"> & ButtonOptions & { asChild?: boolean };
type AnchorProps = ComponentProps<"a">;

type ChildLinkState = { child: ReactElement<AnchorProps>; disabled: boolean };
const ChildLinkContext = createContext<ChildLinkState | null>(null);

// Kumo's LinkProvider keeps the original Router element (and its relative,
// state, prefetch and navigation options) as the actual link, not a nested link.
const ChildLink = forwardRef<HTMLAnchorElement, LinkComponentProps>(function ChildLink(
  { to: _to, ...props }, ref,
) {
  const state = useContext(ChildLinkContext);
  if (!state) return <a {...props} ref={ref} />;
  const { child, disabled } = state;
  const className = [props.className, child.props.className].filter(Boolean).join(" ");
  const style = { ...props.style, ...child.props.style };
  if (disabled) {
    // Do not mount Router Link at all: pointer, keyboard and programmatic clicks
    // must not navigate, including when a child's handler ignores preventDefault.
    // biome-ignore lint/a11y/useValidAnchor: A disabled link retains its link role and anchor ref but deliberately has no href.
    return <a {...props} ref={ref} href={undefined} role={child.props.role ?? props.role ?? "link"}
      aria-label={child.props["aria-label"] ?? props["aria-label"]}
      title={child.props.title ?? props.title}
      aria-disabled="true" tabIndex={-1} className={className} style={style}
      onClick={event => event.preventDefault()} onKeyDown={undefined} onKeyUp={undefined}
      onPointerDown={undefined} onMouseDown={undefined}>{props.children}</a>;
  }
  return cloneElement(child, {
    ...props,
    ...child.props,
    ref,
    className,
    style,
    children: props.children,
    onClick: event => {
      child.props.onClick?.(event);
      if (!event.defaultPrevented) props.onClick?.(event);
    },
  });
});

// React 19 callback refs may return cleanup functions. Preserve both refs and
// their cleanups when a wrapper is slotted onto an existing Router link.
function mergedRefs<T>(...refs: (Ref<T> | undefined)[]): Ref<T> {
  return node => {
    const cleanups = refs.map(ref => {
      if (typeof ref === "function") {
        const cleanup = ref(node);
        return typeof cleanup === "function" ? cleanup : () => ref(null);
      }
      if (ref) ref.current = node;
      return () => { if (ref) ref.current = null; };
    });
    return () => { for (const cleanup of cleanups) cleanup(); };
  };
}

function buttonVariants({
  variant, size, className, class: extraClass,
}: ButtonOptions & { className?: string; class?: string } = {}) {
  return [
    kumoButtonVariants({
      variant: variants[variant ?? "default"],
      size: sizes[size ?? "default"],
      shape: size?.startsWith("icon") ? "square" : "base",
    }),
    "community-button",
    size?.startsWith("icon") && "community-button--icon",
    variant === "link" && "community-button--link",
    className,
    extraClass,
  ].filter(Boolean).join(" ");
}

function Button({
  variant = "default", size = "default", asChild = false, className,
  children, type, ref, ...props
}: ButtonProps) {
  const child = asChild && isValidElement<AnchorProps>(children) ? children : null;
  const anchorRef = useMemo(() => mergedRefs(
    child?.props.ref,
    asChild ? ref as unknown as AnchorProps["ref"] : undefined,
  ), [child?.props.ref, asChild, ref]);
  const shared = {
    "data-slot": "button",
    "data-variant": variant,
    "data-size": size,
    className: buttonVariants({ variant, size, className }),
  };
  const kumoOptions = { variant: variants[variant ?? "default"], size: sizes[size ?? "default"] };
  if (asChild) {
    if (!child) return null;
    const { disabled: disabledProp, ...anchor } = props as unknown as AnchorProps & { disabled?: boolean };
    const disabled = Boolean(disabledProp) ||
      [child.props["aria-disabled"], anchor["aria-disabled"]].some(value => value === true || value === "true");
    return <ChildLinkContext.Provider value={{ child, disabled }}>
      <LinkProvider component={ChildLink}>
        <LinkButton {...anchor} {...shared} {...kumoOptions} ref={anchorRef} href={child.props.href}
          aria-disabled={disabled || undefined}>
          {child.props.children}
        </LinkButton>
      </LinkProvider>
    </ChildLinkContext.Provider>;
  }
  if (props.title !== undefined) {
    // Kumo's high-level title API is a Tooltip that makes disabled buttons
    // focusable. Its official primitive preserves native title/disabled even
    // during SSR; keep this branch when enabled to retain the same DOM/ref.
    const emphasisToken = kumoOptions.variant === "primary" ? "var(--color-kumo-brand)"
      : kumoOptions.variant === "destructive" ? "var(--color-kumo-danger)" : undefined;
    const style: CSSProperties | undefined = emphasisToken ? {
      "--kumo-button-emphasis-ring": `color-mix(in oklch, ${emphasisToken}, black 10%)`,
      "--kumo-button-emphasis-bg": `color-mix(in oklch, ${emphasisToken}, white 30%)`,
      ...props.style,
    } as CSSProperties : props.style;
    return <KumoNativeButton {...props} {...shared} style={style} ref={ref} type={type ?? "submit"}>
      {children}
    </KumoNativeButton>;
  }
  return <KumoButton {...props} {...shared} {...kumoOptions} ref={ref} type={type ?? "submit"}>{children}</KumoButton>;
}

export { Button, buttonVariants };
