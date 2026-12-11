import Link from "next/link";
import type { Metadata } from "next";

import { OfflineVisual } from "./offline-visual";
import { RetryButton } from "./retry-button";
import { getDeploymentLocale, getDictionary } from "@/lib/i18n";

// Connection-help page at the original URL, not a service-worker fallback.
// The unified site stacks three languages; split sites need only their own.
const metadataLocale = getDeploymentLocale();
const dictionary = getDictionary(metadataLocale);
export const metadata: Metadata = {
  title: metadataLocale ? `${dictionary.offline.title} · ${dictionary.siteName}` : "离线 · INOTE 谱面资源",
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  const deploymentLocale = getDeploymentLocale();
  const copy = getDictionary(deploymentLocale).offline;
  const extra = deploymentLocale ? [] : ["en", "ja"].map((lang) => ({ lang, ...getDictionary(lang).offline }));

  return (
    <main
      id="main-content"
      className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-4 px-4 py-24 text-center"
    >
      <OfflineVisual />
      {!deploymentLocale ? (
        <p className="text-sm font-medium uppercase tracking-[0.24em] text-muted-foreground">Offline</p>
      ) : null}
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{copy.title}</h1>
      <p className="max-w-md text-sm text-muted-foreground">{copy.description}</p>
      {extra.map(({ lang, description }) => (
        <p key={lang} lang={lang} className="max-w-md text-xs text-muted-foreground">
          {description}
        </p>
      ))}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
        <RetryButton label={[copy, ...extra].map(({ retry }) => retry).join(" · ")} />
        <Link
          href="/"
          className="rounded-md border border-border/70 bg-background/70 px-4 py-2 text-sm font-medium transition-colors hover:bg-muted"
        >
          {copy.backHome}
        </Link>
      </div>
    </main>
  );
}
