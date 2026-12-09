import { Button } from "@cloudflare/kumo/components/button";
import { DropdownMenu as KumoMenu } from "@cloudflare/kumo/components/dropdown";
import { cloneElement, type ComponentProps, isValidElement, type MouseEventHandler, type ReactNode } from "react";

type ContentProps = ComponentProps<typeof KumoMenu.Popup> & {
  align?: "start" | "center" | "end";
  sideOffset?: number;
  instant?: boolean;
};

export function DropdownMenu({ children, onOpenChange, ...props }: {
  children: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return <KumoMenu {...props} onOpenChange={open => onOpenChange?.(open)}>{children}</KumoMenu>;
}

type TriggerProps = Omit<ComponentProps<"button">, "onClick"> & {
  asChild?: boolean;
  onClick?: MouseEventHandler<HTMLElement>;
};

export function DropdownMenuTrigger({ children, asChild, onClick, onMouseDown, onPointerDown, ...props }: TriggerProps) {
  const child = asChild && isValidElement<{ onClick?: MouseEventHandler<HTMLElement> }>(children) ? children : null;
  return (
    <KumoMenu.Trigger
      {...props}
      data-slot="dropdown-menu-trigger"
      nativeButton={child?.type !== "a"}
      // Defer pointer press handling until click so a child's onClick can
      // cancel opening before the primitive changes state.
      onPointerDown={event => { onPointerDown?.(event); event.preventBaseUIHandler(); }}
      onMouseDown={event => { onMouseDown?.(event); event.preventBaseUIHandler(); }}
      render={child ? cloneElement(child, {
        onClick: event => {
          child.props.onClick?.(event);
          onClick?.(event);
          if (event.defaultPrevented && "preventBaseUIHandler" in event && typeof event.preventBaseUIHandler === "function") {
            event.preventBaseUIHandler();
          }
        },
      }) : <Button type="button" variant="secondary">{children}</Button>}
      onClick={child ? undefined : event => {
        onClick?.(event);
        if (event.defaultPrevented) event.preventBaseUIHandler();
      }}
    />
  );
}

export function DropdownMenuContent({ children, align = "end", sideOffset = 4, instant, ...props }: ContentProps) {
  return (
    <KumoMenu.Portal>
      <KumoMenu.Positioner align={align} sideOffset={sideOffset} className="community-menu-positioner">
        <KumoMenu.Popup {...props} data-slot="dropdown-menu-content" data-instant={instant ? "" : undefined}>
          <KumoMenu.Group>{children}</KumoMenu.Group>
        </KumoMenu.Popup>
      </KumoMenu.Positioner>
    </KumoMenu.Portal>
  );
}

export function DropdownMenuLabel(props: ComponentProps<typeof KumoMenu.Label>) {
  return <KumoMenu.Label {...props} data-slot="dropdown-menu-label" />;
}

export function DropdownMenuSeparator(props: ComponentProps<typeof KumoMenu.Separator>) {
  return <KumoMenu.Separator {...props} data-slot="dropdown-menu-separator" />;
}

export function DropdownMenuItem({ children, asChild, disabled, className, onSelect }: {
  children: ReactNode;
  asChild?: boolean;
  disabled?: boolean;
  className?: string;
  onSelect?: () => void;
}) {
  if (asChild && isValidElement<{ href?: string; to?: unknown }>(children)) {
    if (!disabled && ("to" in children.props || "href" in children.props)) {
      return <KumoMenu.LinkItem closeOnClick className={className} render={children}
        data-slot="dropdown-menu-item" onClick={event => {
          if (event.defaultPrevented) event.preventBaseUIHandler();
          else onSelect?.();
        }} />;
    }
    return <KumoMenu.Item nativeButton={children.type === "button"} disabled={disabled} className={className} render={children}
      data-slot="dropdown-menu-item" onClick={event => {
        if (event.defaultPrevented) event.preventBaseUIHandler();
        else onSelect?.();
      }} />;
  }
  return (
    <KumoMenu.Item disabled={disabled} className={className} data-slot="dropdown-menu-item" onClick={onSelect}>
      {children}
    </KumoMenu.Item>
  );
}

export function DropdownMenuCheckboxItem(props: ComponentProps<typeof KumoMenu.CheckboxItem>) {
  return <KumoMenu.CheckboxItem {...props} data-slot="dropdown-menu-checkbox-item" />;
}
