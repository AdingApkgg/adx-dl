"use client";

import Link from "next/link";
import { useState } from "react";
import { cn } from "@astrodx/ui/lib/utils";
import {
  type CatalogDifficulty,
  DIFFICULTY_TONE_CLASS,
  difficultySlotLabel,
  difficultyTone,
} from "@/lib/catalog-shared";
import { chartTagName, insightsCopy } from "@/lib/chart-insights-copy";
import { buildLocalePath, getHtmlLang, type Locale } from "@/lib/i18n";
import { COMBOS, GRADES, REGIONS, type ChartInsights } from "@/lib/saltmeta";

type Stats = NonNullable<ChartInsights["stats"]>;

function Distribution({ stats, locale }: { stats: Stats; locale: Locale }) {
  const copy = insightsCopy[locale];
  const [showCombos, setShowCombos] = useState(false);
  const combos = Boolean(stats.combos && (showCombos || !stats.grades));
  const values = combos ? stats.combos : stats.grades;
  if (!values) return null;
  const labels = combos ? COMBOS : GRADES;
  const total = values.reduce((sum, value) => sum + value, 0);
  const numbers = new Intl.NumberFormat(getHtmlLang(locale));
  const percent = new Intl.NumberFormat(getHtmlLang(locale), {
    style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 2,
  });

  return (
    <div className="space-y-3" data-distribution={combos ? "combos" : "grades"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex max-w-full rounded-xl bg-muted p-1">
          {(["grades", "combos"] as const).map((key) => stats[key] && (
            <button
              type="button"
              key={key}
              aria-pressed={combos === (key === "combos")}
              onClick={() => setShowCombos(key === "combos")}
              className="min-h-10 rounded-lg px-3 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm"
            >
              {copy[key]}
            </button>
          ))}
        </div>
        {total !== stats.count ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {copy.samples} {numbers.format(total)} / {numbers.format(stats.count)}
          </span>
        ) : null}
      </div>
      <table className="w-full table-fixed text-xs tabular-nums">
        <caption className="sr-only">{combos ? copy.combos : copy.grades}</caption>
        <colgroup>
          <col className="w-12" />
          <col />
          <col className="w-[3.25rem]" />
          <col className="w-[4.25rem]" />
        </colgroup>
        <tbody>
          {values.map((value, index) => {
            const share = value / total;
            const name = labels[index];
            return (
              <tr key={name}>
                <th scope="row" className="py-1 text-left font-medium">
                  {name === "none" ? copy.none : name}
                </th>
                <td aria-hidden="true" className="px-1 sm:px-3">
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${share * 100}%` }} />
                  </div>
                </td>
                <td className="text-right text-muted-foreground">{numbers.format(value)}</td>
                <td className="text-right font-medium">
                  {share > 0 && share < 0.0001 ? `<${percent.format(0.0001)}` : percent.format(share)}
                </td>
              </tr>
            );
          }).reverse()}
        </tbody>
      </table>
    </div>
  );
}

export function ChartInsightsPanel({
  difficulties, locale,
}: { difficulties: CatalogDifficulty[]; locale: Locale }) {
  const copy = insightsCopy[locale];
  const [selected, setSelected] = useState<number>();
  // The two tracks of a co-op chart share one set of scores.
  const charts = difficulties.filter((d) => d.insights);
  const current = charts.find((d) => d.slot === selected)
    ?? charts.find((d) => difficultyTone(d) === "master")
    ?? charts[0];
  if (!current?.insights) return null;
  const { constants, stats } = current.insights;
  const chartsHref = buildLocalePath("/charts", locale);
  const hasDistribution = Boolean(stats?.grades || stats?.combos);
  const numbers = new Intl.NumberFormat(getHtmlLang(locale));

  return (
    <section data-chart-insights aria-label={copy.title} className="min-w-0 space-y-4 border-t border-border pt-5">
      <h2 className="text-lg font-medium">{copy.title}</h2>
      <div className="flex flex-wrap gap-1.5">
        {charts.length === 1 || difficultyTone(current) === "utage" ? (
          <span className={cn("rounded-md border px-2 py-1 text-sm", DIFFICULTY_TONE_CLASS[difficultyTone(current)])}>
            {difficultySlotLabel(current)}
          </span>
        ) : [...charts].sort((a, b) => a.slot - b.slot).map((chart) => (
          <button
            key={chart.slot}
            type="button"
            aria-pressed={current.slot === chart.slot}
            onClick={() => setSelected(chart.slot)}
            className={cn(
              "min-h-11 min-w-11 rounded-full border px-1.5 text-xs font-medium min-[440px]:px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              current.slot === chart.slot
                ? DIFFICULTY_TONE_CLASS[difficultyTone(chart)]
                : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            {difficultySlotLabel(chart)}
          </button>
        ))}
      </div>

      {Object.keys(constants).length ? (
        <div>
          <h3 className="mb-2 text-sm font-medium">{copy.constants}</h3>
          <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border/60 bg-border/60 sm:grid-cols-4">
            {REGIONS.map((region) => (
              <div className="bg-card px-2 py-3 text-center" key={region}>
                <dt className="text-xs text-muted-foreground">{copy.regions[region]}</dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">{constants[region]?.toFixed(1) ?? "—"}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      {current.tags?.length ? (
        <ul aria-label={copy.tags} className="flex flex-wrap gap-1.5">
          {current.tags.map((tag) => (
            <li key={tag.id}>
              <Link
                prefetch={false}
                href={`${chartsHref}?tag=${tag.id}`}
                className="inline-flex min-h-8 items-center rounded-full bg-secondary px-3 text-xs font-medium text-secondary-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                {chartTagName(tag, locale)}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      {stats ? (
        <dl className="flex flex-wrap gap-x-7 gap-y-3 border-t border-border/60 pt-4 text-xs text-muted-foreground">
          {stats.fit != null ? (
            <div>
              <dt>{copy.fit}</dt>
              <dd className="mt-1 text-xl font-semibold text-primary tabular-nums">{stats.fit.toFixed(2)}</dd>
            </div>
          ) : null}
          {stats.average != null ? (
            <div>
              <dt>{copy.average}</dt>
              <dd className="mt-1 text-xl font-semibold text-foreground tabular-nums">{stats.average.toFixed(2)}%</dd>
            </div>
          ) : null}
          <div>
            <dt>{copy.samples}</dt>
            <dd className="mt-1 text-xl font-semibold text-foreground tabular-nums">{numbers.format(stats.count)}</dd>
          </div>
        </dl>
      ) : null}

      {stats && hasDistribution ? <Distribution key={current.slot} stats={stats} locale={locale} /> : null}

      <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground [&_a]:underline [&_a]:underline-offset-4">
        <span>{copy.source}</span>
        <a href="https://github.com/realtvop/SaltMeta" target="_blank" rel="noreferrer">SaltMeta</a>
        {current.tags?.length ? <a href="https://dxrating.net/" target="_blank" rel="noreferrer">DXRating</a> : null}
        {stats ? <a href="https://www.diving-fish.com/maimaidx/prober/" target="_blank" rel="noreferrer">Diving-Fish</a> : null}
      </p>
    </section>
  );
}
