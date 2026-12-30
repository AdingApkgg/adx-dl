import { ChevronRightIcon } from "lucide-react";
import { Fragment } from "react";
import type { SourceStep } from "@/lib/chart-source";
import { sourceCopy } from "@/lib/chart-source-copy";
import type { Locale } from "@/lib/i18n";

function Credit({ name, href }: { name: string; href?: string }) {
  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-block max-w-full rounded-sm text-[color-mix(in_srgb,var(--primary)_75%,var(--foreground))] underline decoration-current/40 underline-offset-3 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {name}
    </a>
  ) : name;
}

export function ChartSourceChain({ steps, locale }: { steps: SourceStep[]; locale: Locale }) {
  const copy = sourceCopy[locale];
  return (
    <ol
      data-chart-source
      aria-label={copy.title}
      className="min-w-0 border-b border-border/60 pb-2.5 text-[13px] leading-6 text-balance text-muted-foreground"
    >
      {steps.map((step, index) => {
        const { role, name, href, contributors, detail } = step;
        const showRole = role === "archive" || role === "publisher" || role === "transcription";
        return (
          <li key={role} className="inline-flex max-w-full items-center align-middle" title={detail}>
            {index > 0 && <ChevronRightIcon aria-hidden="true" className="mx-0.5 size-3 shrink-0 opacity-70" />}
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {role !== "unknown" && (
                <span className={showRole ? undefined : "sr-only"}>{copy[role]} </span>
              )}
              <span className={role === "archive" ? "font-semibold text-foreground" : "font-medium"}>
                {contributors?.length ? contributors.map((person, i) => (
                  <Fragment key={person.name}>
                    {i > 0 && " · "}
                    <Credit {...person} />
                  </Fragment>
                )) : <Credit name={name || copy.unknown} href={href} />}
              </span>
              {detail && <span className="sr-only"> {detail}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
