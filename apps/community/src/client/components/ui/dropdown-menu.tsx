import {
  Button,
  Menu,
  MenuDivider,
  MenuGroupHeader,
  MenuItem,
  MenuItemLink,
  MenuList,
  MenuPopover,
  MenuTrigger,
} from "@fluentui/react-components";
import { type ComponentProps, isValidElement, type ReactElement, type ReactNode } from "react";
import { type LinkProps, useHref, useLinkClickHandler } from "react-router";

type ContentProps = ComponentProps<typeof MenuPopover> & {
  align?: "start" | "center" | "end";
  sideOffset?: number;
  instant?: boolean;
};

export function DropdownMenu({ children, onOpenChange, ...props }: {
  children: [ReactElement, ReactElement<ContentProps>];
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { align = "end", sideOffset = 4, instant } = children[1].props;
  return (
    <Menu
      {...props}
      positioning={{ position: "below", align, offset: sideOffset }}
      surfaceMotion={instant ? null : undefined}
      onOpenChange={(_, data) => onOpenChange?.(data.open)}
    >
      {children}
    </Menu>
  );
}

export function DropdownMenuTrigger({ children, asChild }: { children: ReactNode; asChild?: boolean }) {
  return (
    <MenuTrigger disableButtonEnhancement={asChild}>
      {asChild && isValidElement(children) ? children : <Button type="button">{children}</Button>}
    </MenuTrigger>
  );
}

export function DropdownMenuContent({ children, align: _align, sideOffset: _sideOffset, instant: _instant, ...props }: ContentProps) {
  return (
    <MenuPopover {...props} data-slot="dropdown-menu-content">
      <MenuList>{children}</MenuList>
    </MenuPopover>
  );
}

export function DropdownMenuLabel(props: ComponentProps<typeof MenuGroupHeader>) {
  return <MenuGroupHeader {...props} data-slot="dropdown-menu-label" />;
}

export function DropdownMenuSeparator(props: ComponentProps<typeof MenuDivider>) {
  return <MenuDivider {...props} data-slot="dropdown-menu-separator" />;
}

function RouterMenuItem({
  to, relative, replace, state, target, reloadDocument, preventScrollReset, viewTransition,
  discover: _discover, prefetch: _prefetch, onClick, ...props
}: LinkProps & { disabled?: boolean }) {
  const href = useHref(to, { relative });
  const followLink = useLinkClickHandler(to, { relative, replace, state, target, preventScrollReset, viewTransition });
  return (
    <MenuItemLink {...props} href={href} target={target} data-slot="dropdown-menu-item" onClick={event => {
      onClick?.(event);
      if (!event.defaultPrevented && !reloadDocument) followLink(event);
    }} />
  );
}

export function DropdownMenuItem({ children, asChild, disabled, className, onSelect }: {
  children: ReactNode;
  asChild?: boolean;
  disabled?: boolean;
  className?: string;
  onSelect?: () => void;
}) {
  if (asChild && isValidElement<LinkProps | (ComponentProps<"a"> & { href: string })>(children)) {
    const classNames = [className, children.props.className].filter(Boolean).join(" ");
    const linkProps = { ...children.props, disabled, className: classNames || undefined };
    if ("to" in linkProps) return <RouterMenuItem {...linkProps} />;
    return <MenuItemLink {...linkProps} data-slot="dropdown-menu-item" />;
  }
  return (
    <MenuItem disabled={disabled} className={className} data-slot="dropdown-menu-item" onClick={onSelect}>
      {children}
    </MenuItem>
  );
}
