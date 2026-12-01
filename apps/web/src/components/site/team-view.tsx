import Image from "next/image";
import Link from "next/link";
import { ArrowDownIcon, ArrowRightIcon, ArrowUpRightIcon, GitPullRequestIcon } from "lucide-react";
import { cn } from "@astrodx/ui/lib/utils";

import { buildLocalePath, type Locale } from "@/lib/i18n";
import { GOVERNANCE_REFERENCE, teamCopy, teamMembers } from "@/lib/team-content";

export function TeamView({ locale }: { locale: Locale }) {
  const copy = teamCopy(locale);
  const rules = [copy.consent, copy.opposition, copy.operations];

  return (
    <main id="main-content" className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-4 py-8 sm:px-6 md:py-12 lg:px-8">
      <header className="rounded-3xl border border-border bg-linear-to-br from-primary/10 via-card to-card px-6 py-8 sm:px-10 sm:py-12">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{copy.title}</h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground">{copy.intro}</p>
        <nav aria-label={copy.title} className="mt-6 flex flex-wrap gap-3">
          <Link href={buildLocalePath("/community", locale)} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            {copy.join}<ArrowRightIcon aria-hidden="true" className="size-4" />
          </Link>
          <a href="#members" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            {copy.members}<ArrowDownIcon aria-hidden="true" className="size-4" />
          </a>
          <a href="#governance" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            {copy.governance}<ArrowDownIcon aria-hidden="true" className="size-4" />
          </a>
        </nav>
      </header>

      <section id="members" aria-labelledby="team-members-title" className="scroll-mt-28 space-y-6">
        <h2 id="team-members-title" className="text-2xl font-semibold tracking-tight">{copy.members}</h2>
        {(["people", "assistants"] as const).map((group) => (
          <section key={group} aria-labelledby={`team-${group}-title`} className="space-y-3">
            <h3 id={`team-${group}-title`} className="text-sm font-semibold text-muted-foreground">{copy.groups[group]}</h3>
            <ul className="grid gap-3 md:grid-cols-3">
              {teamMembers.filter((member) => member.group === group).map((member) => (
                <li key={member.id} className="grid min-w-0 grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-3 rounded-2xl border border-border bg-card p-4 sm:gap-4">
                  <Image
                    unoptimized
                    src={member.avatar}
                    alt=""
                    width={56}
                    height={56}
                    className={cn("size-14 rounded-xl border border-border/60", group === "people" ? "object-cover" : "bg-white object-contain p-2.5")}
                  />
                  <div className="flex min-w-0 flex-col gap-1">
                    <h4 className="text-base font-semibold">{member.name}</h4>
                    <p className="text-sm leading-relaxed text-muted-foreground">{copy.profiles[member.id]}</p>
                    <a href={member.href} className="mt-1 inline-flex min-h-8 w-fit max-w-full items-center gap-1.5 rounded text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                      <span className="[overflow-wrap:anywhere]">{member.link}</span>
                      <ArrowUpRightIcon aria-hidden="true" className="size-3.5 shrink-0" />
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </section>

      <section id="governance" aria-labelledby="team-governance-title" className="scroll-mt-28 space-y-4">
        <h2 id="team-governance-title" className="text-2xl font-semibold tracking-tight">{copy.governance}</h2>
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <header className="flex items-center gap-3 border-b border-border bg-primary/5 px-5 py-5 sm:px-7">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <GitPullRequestIcon aria-hidden="true" className="size-5" />
            </span>
            <h3 className="text-xl font-semibold">{copy.consensus}</h3>
          </header>
          <dl className="divide-y divide-border">
            {copy.rules.map((rule, index) => (
              <div key={rules[index]} className="grid gap-2 px-5 py-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4 sm:px-7">
                <dt className="font-medium">{rules[index]}</dt>
                <dd className="text-sm leading-relaxed text-muted-foreground">{rule}</dd>
              </div>
            ))}
          </dl>
        </div>
        <a href={GOVERNANCE_REFERENCE} className="inline-flex min-h-11 items-center gap-1.5 text-sm text-primary hover:underline">
          {copy.attribution}<ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
        </a>
      </section>
    </main>
  );
}
