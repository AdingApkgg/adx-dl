import { TeamView } from "@/components/site/team-view";
import { buildTeamPageMetadata } from "@/lib/page-metadata";

import { getRootRouteLocale } from "@/app/root-route-locale";

export const metadata = buildTeamPageMetadata(getRootRouteLocale());

export default function TeamsPage() {
  return <TeamView locale={getRootRouteLocale()} />;
}
