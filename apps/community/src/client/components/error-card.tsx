import { Text } from "@cloudflare/kumo";
import { Button } from "@/client/components/ui/button";
import { CompassIcon, CircleAlertIcon } from "@/client/components/ui/icons";
import { useId } from "react";
import { Link, isRouteErrorResponse, useLocation, useRevalidator, useRouteLoaderData } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import type { loader as rootLoader } from "../root";

/** A recovery destination is useful even when the current route cannot be rendered. */
export function ErrorCard({ error }: { error: unknown }) {
  const root = useRouteLoaderData<typeof rootLoader>("root"), location = useLocation();
  const requestId = root?.requestPath === location.pathname + location.search ? root.requestId : undefined;
  const revalidator = useRevalidator(), heading = useId();
  const retrying = revalidator.state === "loading";
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  const Icon = notFound ? CompassIcon : CircleAlertIcon;
  return <main className="community-recovery space-y-6" aria-labelledby={heading}>
    <span aria-hidden="true" className="community-state-icon"><Icon /></span>
    <div className="space-y-1.5"><Text as="h1" id={heading} variant="heading" DANGEROUS_className="community-page-title">{notFound ? m.error_not_found_title() : m.error_server_title()}</Text>
      <Text as="p" variant="secondary">{notFound ? m.error_not_found_body() : m.error_server_body()}</Text></div>
    {!notFound && requestId ? <p className="rounded-md bg-muted px-4 py-3 text-base leading-normal text-muted-foreground">{m.error_request_id()}: <code className="font-mono text-[.9em]">{requestId}</code></p> : null}
    <div className="community-toolbar">
      {!notFound ? <Button type="button" className="min-h-11" aria-busy={retrying} disabled={retrying} onClick={() => revalidator.revalidate()}>{retrying ? m.error_retrying() : m.error_retry()}</Button> : null}
      <Button asChild variant={notFound ? "default" : "outline"} className="min-h-11"><Link to={localizeHref("/charts")}>{m.public_charts_title()}</Link></Button>
      <Button asChild variant="outline" className="min-h-11"><a href={localizeHref("/")}>{m.error_home()}</a></Button>
    </div>
    {!notFound ? <p role="status" aria-atomic="true" className="sr-only">{retrying ? m.error_retrying() : ""}</p> : null}
  </main>;
}
