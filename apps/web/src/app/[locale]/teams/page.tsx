import { TeamView } from "@/components/site/team-view";
import { buildTeamPageMetadata } from "@/lib/page-metadata";

import { generatePrefixedLocaleParams, getPrefixedRouteLocale } from "../route-locale";

export const dynamicParams = false;
export const generateStaticParams = generatePrefixedLocaleParams;

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  return buildTeamPageMetadata(getPrefixedRouteLocale((await params).locale));
}

export default async function LocalizedTeamsPage({ params }: Props) {
  return <TeamView locale={getPrefixedRouteLocale((await params).locale)} />;
}
