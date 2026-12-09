import { Badge, Text } from "@cloudflare/kumo";
import { EmptyState } from "./ui-states";
import type { ReactNode } from "react";
import { Button } from "@/client/components/ui/button";
import { ChevronLeftIcon, ChevronRightIcon } from "@/client/components/ui/icons";
import { Form, Link, isRouteErrorResponse, useLocation } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { isPublicUserId } from "@/shared/user-public-id";
import { ErrorCard } from "./error-card";

type DashTone = "neutral" | "info" | "success" | "warning" | "danger";

export function DashTag({ children, tone = "neutral" }: { children: ReactNode; tone?: DashTone }) {
  return <span className="dash-tag" data-tone={tone}>
    {tone === "neutral" ? children : <Badge className="dash-status-badge" variant={tone === "danger" ? "error" : tone}>{children}</Badge>}
  </span>;
}

export function DashViewHeading({ title, description, count, id, actions }: {
  title: string; description?: string; count?: number; id?: string; actions?: ReactNode;
}) {
  return <header className="dash-view-heading">
    <div className="dash-view-heading-copy">
      <Text as="h2" variant="heading" size="lg" id={id} DANGEROUS_className="dash-view-title">{title}</Text>
      {description ? <p className="dash-view-description">{description}</p> : null}
    </div>
    {count !== undefined || actions ? <div className="dash-heading-actions">
      {count !== undefined ? <DashTag>{m.ui_admin_page_count({ count: String(count) })}</DashTag> : null}
      {actions}
    </div> : null}
  </header>;
}
export function DashEmpty({ children }: { children?: ReactNode }) { return <EmptyState title={typeof children === "string" ? children : m.dash_empty()}>{typeof children === "string" ? null : children}</EmptyState>; }
export function DashSection({ title, children, id, className }: { title: string; children: ReactNode; id?: string; className?: string }) {
  return <section id={id} aria-label={title} className={className ? `dash-section ${className}` : "dash-section"}>
    <Text as="h3" variant="heading" DANGEROUS_className="dash-section-title">{title}</Text>
    {children}
  </section>;
}

export function DashFilter({ action, label, children }: { action: string; label?: string; children: ReactNode }) {
  return <Form method="get" action={action} role={label ? "search" : undefined} aria-label={label} className="dash-filter">
    {children}
  </Form>;
}

export function DashFilterField({ id, label, children, search = false }: { id: string; label: string; children: ReactNode; search?: boolean }) {
  return <label htmlFor={id} className={search ? "dash-filter-field dash-filter-search" : "dash-filter-field"}>
    <span>{label}</span>{children}
  </label>;
}
export function dashFilterHref(base: string, search: string, patch: Record<string, string | null>) {
  const params = new URLSearchParams(search); params.delete("cursor");
  for (const [key, value] of Object.entries(patch)) { if (value === null || value === "") params.delete(key); else params.set(key, value); }
  return localizeHref(base) + (params.size ? `?${params}` : "");
}
export function DashFacts({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return <dl className="dash-facts">{rows.map(row => <div key={row.label}>
    <dt>{row.label}</dt><dd>{row.value}</dd>
  </div>)}</dl>;
}
export function DashPager({ base, nextCursor }: { base: string; nextCursor: string | null }) {
  const location = useLocation(), params = new URLSearchParams(location.search), current = params.get("cursor") ?? ""; params.delete("cursor");
  const target = localizeHref(base), scope = `${target}?${params}`;
  const history: string[] = location.state?.dashScope === scope && Array.isArray(location.state?.cursors) ? location.state.cursors.filter((v: unknown): v is string => typeof v === "string" && (v === "" || isPublicUserId(v))).slice(-100) : [];
  function href(cursor?: string) { const p = new URLSearchParams(params); if (cursor) p.set("cursor", cursor); return target + (p.size ? `?${p}` : ""); }
  if (!current && !nextCursor) return null;
  return <nav aria-label={m.dash_pagination()} className="dash-pagination">
    {current ? <Button asChild variant="outline" className="min-h-11"><Link to={href(history.at(-1))} state={{ dashScope: scope, cursors: history.slice(0, -1) }}><ChevronLeftIcon aria-hidden="true" />{m.chart_previous()}</Link></Button> : null}
    {nextCursor ? <Button asChild variant="outline" className="min-h-11"><Link to={href(nextCursor)} state={{ dashScope: scope, cursors: [...history, current] }}>{m.chart_next()}<ChevronRightIcon aria-hidden="true" /></Link></Button> : null}
  </nav>;
}
export function DashError({ error }: { error: unknown }) {
  if (!isRouteErrorResponse(error) || error.status !== 403) return <ErrorCard error={error} />;
  return <section className="dash-section">
    <h1 className="text-xl font-semibold">{m.dash_denied_title()}</h1><p className="text-muted-foreground">{m.dash_denied_body()}</p>
    <Button asChild variant="outline"><Link to={localizeHref("/")}>{m.error_home()}</Link></Button>
  </section>;
}
