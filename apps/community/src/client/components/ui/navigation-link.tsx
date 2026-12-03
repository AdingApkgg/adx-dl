import { Link as FluentLink, NavItem, type SlotRenderFunction } from "@fluentui/react-components";
import type { ComponentProps, ReactNode } from "react";
import { Link as RouterLink, matchPath, NavLink as RouterNavLink, type LinkProps } from "react-router";
import { useRoutePending } from "../route-feedback";

type AnchorProps = ComponentProps<"a">;
type NavigationLinkProps = Omit<AnchorProps, "href"> & {
  to: string;
  prefetch?: LinkProps["prefetch"];
  trackCurrent?: boolean;
  end?: boolean;
};

export function NavigationLink({ to, prefetch, trackCurrent, end, children, ...props }: NavigationLinkProps) {
  const pending = useRoutePending(to);
  // Render Fluent's anchor slot through the router so navigation, prefetch,
  // modified clicks and NavLink's aria-current continue to work.
  const renderRoute: SlotRenderFunction<AnchorProps> = (_, { href: _href, ...anchor }) =>
    trackCurrent
      ? <RouterNavLink {...anchor} end={end} to={to} prefetch={prefetch} data-route-pending={pending || undefined}>{children}</RouterNavLink>
      : <RouterLink {...anchor} to={to} prefetch={prefetch} data-route-pending={pending || undefined}>{children}</RouterLink>;

  return (
    <FluentLink {...props} as="a" href={to} appearance="subtle">
      {renderRoute as unknown as ReactNode}
    </FluentLink>
  );
}

type NavigationItemProps = Omit<AnchorProps, "href" | "type"> & {
  to: string;
  prefetch?: LinkProps["prefetch"];
  value: string;
  icon: ReactNode;
};

export function NavigationItem({ to, prefetch, value, icon, children, ...props }: NavigationItemProps) {
  const pending = useRoutePending(to);
  const renderRoute: SlotRenderFunction<AnchorProps> = (_, {
    href: _href,
    type: _type,
    onKeyDown: _onKeyDown,
    onKeyUp: _onKeyUp,
    children: iconSlot,
    ...anchor
  }) => (
    <RouterLink {...anchor} to={to} prefetch={prefetch} data-route-pending={pending || undefined} onKeyDown={props.onKeyDown} onKeyUp={props.onKeyUp}>
      {iconSlot}
      {children ? <span className="community-rail-label">{children}</span> : null}
    </RouterLink>
  );
  return (
    <NavItem {...props} as="a" href={to} value={value} icon={{ children: icon }}>
      {renderRoute as unknown as ReactNode}
    </NavItem>
  );
}

export function currentNavHref(path: string, items: readonly { href: string; end?: boolean }[]) {
  return items.find(({ href, end }) => matchPath({ path: href, end: end ?? false }, path))?.href ?? "";
}
