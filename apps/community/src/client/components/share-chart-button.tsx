import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { LinkIcon, Share2Icon } from "@/client/components/ui/icons";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { localizeHref } from "@/paraglide/runtime.js";
import { m } from "@/paraglide/messages.js";

export function ShareChartButton({ title, publicId, resource="charts",searchParams,label,copyOnly = false, quiet = false }: { title: string; publicId: string; resource?: "charts"|"lists"|"u"|"forum"|"search";searchParams?:string | (() => string);label?:string;copyOnly?:boolean;quiet?:boolean }) {
  const { pathname } = useLocation();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manualUrl, setManualUrl] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (manualUrl) { input.current?.focus(); input.current?.select(); }
  }, [manualUrl]);

  async function share() {
    if (busy) return;
    const locale = /^\/(en|ja)(?:\/|$)/.exec(pathname)?.[1];
    const path = locale ? `/${locale}/${resource}/${publicId}` : localizeHref(`/${resource}/${publicId}`);
    const target = new URL(resource === "search" ? (locale ? `/${locale}/search` : localizeHref("/search")) : path, window.location.origin);
    if (searchParams) target.search = typeof searchParams === "function" ? searchParams() : searchParams;
    const url = target.href;
    setBusy(true); setCopied(false); setManualUrl(null);
    try {
      if (!copyOnly && typeof navigator.share === "function") {
        try { await navigator.share({ title, url }); return; }
        catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
      }
      if (typeof navigator.clipboard?.writeText !== "function") { setManualUrl(url); return; }
      try { await navigator.clipboard.writeText(url); setCopied(true); }
      catch { setManualUrl(url); }
    } finally { setBusy(false); }
  }
  return <>
    <Button ref={button} type="button" variant={quiet ? "ghost" : "outline"} className="min-h-11" disabled={busy} onClick={() => void share()}>
      {copyOnly ? <LinkIcon aria-hidden="true" /> : <Share2Icon aria-hidden="true" />}{label??m.public_chart_share()}
    </Button>
    {copied ? <p role="status" className="basis-full text-base text-muted-foreground">{m.public_chart_link_copied()}</p> : null}
    {manualUrl ? <div className="w-full basis-full space-y-2 rounded-lg border p-3">
      <p className="text-base">{m.public_chart_copy_manually()}</p>
      <Input ref={input} aria-label={m.public_chart_link()} readOnly value={manualUrl} onFocus={event => event.currentTarget.select()} />
      <Button type="button" size="sm" variant="outline" onClick={() => { setManualUrl(null); button.current?.focus(); }}>{m.public_chart_link_close()}</Button>
    </div> : null}
  </>;
}
