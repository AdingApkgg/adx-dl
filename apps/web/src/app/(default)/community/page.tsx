import { CommunityView } from "@/components/site/community-view";
import { buildCommunityPageMetadata } from "@/lib/page-metadata";

import { getRootRouteLocale } from "@/app/root-route-locale";

export const metadata = buildCommunityPageMetadata(getRootRouteLocale());

export default function CommunityPage() {
  return <CommunityView locale={getRootRouteLocale()} />;
}
