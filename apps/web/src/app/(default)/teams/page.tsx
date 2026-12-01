import { TeamView } from "@/components/site/team-view";
import { buildTeamPageMetadata } from "@/lib/page-metadata";

export const metadata = buildTeamPageMetadata("zh");

export default function TeamsPage() {
  return <TeamView locale="zh" />;
}
