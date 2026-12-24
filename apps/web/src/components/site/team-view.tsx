import Link from "next/link";
import { ArrowDownIcon, ArrowRightIcon, ArrowUpRightIcon } from "lucide-react";

import { Button } from "@astrodx/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@astrodx/ui/components/card";
import { Reveal } from "@astrodx/ui/motion";
import { FriendLinkCard } from "@/components/site/friend-link-card";
import { SeoJsonLd } from "@/components/site/seo-json-ld";
import { buildLocalePath, type Locale } from "@/lib/i18n";
import { buildInfoPageStructuredData } from "@/lib/structured-data";
import { GOVERNANCE_REFERENCE, TEAM_PATH, teamCopy, teamMembers } from "@/lib/team-content";

export function TeamView({ locale }: { locale: Locale }) {
  const copy = teamCopy(locale);
  const rules = [copy.consent, copy.opposition, copy.operations];

  return (
    <main id="main-content" className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 md:px-6 md:py-10">
      <SeoJsonLd
        data={buildInfoPageStructuredData(locale, {
          pathname: TEAM_PATH,
          title: copy.title,
          description: copy.intro,
          items: teamMembers.map((member) => ({ name: member.name, url: member.href })),
        })}
      />
      <Reveal className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold">{copy.title}</h1>
        <p className="text-muted-foreground">{copy.intro}</p>
        <nav aria-label={copy.title} className="mt-2 flex flex-wrap gap-2">
          <Button size="touch" nativeButton={false} role="link" render={<Link href={buildLocalePath("/community", locale)} />}>
            {copy.join}<ArrowRightIcon data-icon="inline-end" aria-hidden="true" />
          </Button>
          <Button size="touch" variant="outline" nativeButton={false} role="link" render={<a href="#members" />}>
            {copy.members}<ArrowDownIcon data-icon="inline-end" aria-hidden="true" />
          </Button>
          <Button size="touch" variant="outline" nativeButton={false} role="link" render={<a href="#governance" />}>
            {copy.governance}<ArrowDownIcon data-icon="inline-end" aria-hidden="true" />
          </Button>
        </nav>
      </Reveal>

      <section id="members" aria-labelledby="team-members-title" className="scroll-mt-28 space-y-4">
        <h2 id="team-members-title" className="ui-section-title">{copy.members}</h2>
        {(["people", "assistants"] as const).map((group) => (
          <section key={group} aria-labelledby={`team-${group}-title`} className="space-y-3">
            <h3 id={`team-${group}-title`} className="text-sm font-medium text-muted-foreground">{copy.groups[group]}</h3>
            <ul className="grid list-none gap-4 p-0 sm:grid-cols-2">
              {teamMembers.filter((member) => member.group === group).map((member) => (
                <li key={member.id} className="min-w-0">
                  <FriendLinkCard
                    href={member.href}
                    name={member.name}
                    description={copy.profiles[member.id]}
                    caption={member.link}
                    ariaLabel={member.name}
                    iconSrc={member.avatar}
                    iconStyle={group === "people" ? "portrait" : "icon"}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </section>

      <section id="governance" aria-labelledby="team-governance-title" className="scroll-mt-28 space-y-4">
        <h2 id="team-governance-title" className="ui-section-title">{copy.governance}</h2>
        <Card>
          <CardHeader>
            <CardTitle render={<h3>{copy.consensus}</h3>} />
          </CardHeader>
          <CardContent className="space-y-3">
            <dl className="flex flex-col gap-4">
              {copy.rules.map((rule, index) => (
                <div key={rules[index]} className="flex flex-col gap-1">
                  <dt className="font-medium">{rules[index]}</dt>
                  <dd className="leading-relaxed text-muted-foreground">{rule}</dd>
                </div>
              ))}
            </dl>
            <a
              href={GOVERNANCE_REFERENCE}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline"
            >
              {copy.attribution}<ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
            </a>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
