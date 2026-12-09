import { Link as KumoLink } from "@cloudflare/kumo";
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
  // Kumo 的 render 组合保留 Router 的预取、修饰键点击和 aria-current。
  return (
    <KumoLink {...props} variant="plain" data-route-pending={pending || undefined}
      render={trackCurrent
        ? <RouterNavLink end={end} to={to} prefetch={prefetch} />
        : <RouterLink to={to} prefetch={prefetch} />}
    >
      {children}
    </KumoLink>
  );
}

type NavigationItemProps = Omit<NavigationLinkProps, "trackCurrent" | "end"> & {
  icon: ReactNode;
};

export function NavigationItem({ icon, children, className, ...props }: NavigationItemProps) {
  return (
    <NavigationLink {...props} className={["community-kumo-nav-item", className].filter(Boolean).join(" ")}>
      {icon}
      {children ? <span className="community-rail-label">{children}</span> : null}
    </NavigationLink>
  );
}

export function currentNavHref(path: string, items: readonly { href: string; end?: boolean }[]) {
  return items.find(({ href, end }) => matchPath({ path: href, end: end ?? false }, path))?.href ?? "";
}
