import { Link } from "react-router";
import { PlayIcon } from "@/client/components/ui/icons";
import { PlayCatalog } from "@/client/game/play-catalog";
import deck from "@/client/game/play-deck.module.css";
import { PlayViewer } from "@/client/game/play-viewer";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";

export function meta() {
  return [{ title: `${m.play_catalog_title()} - ${m.site_name()}` }, { name: "robots", content: "noindex" }];
}

export default function PlayCatalogRoute() {
  return <main className={deck.page}>
    <nav className={deck.nav} aria-label={m.ui_content_navigation()}>
      <Link to={localizeHref("/play/local")}><PlayIcon aria-hidden="true" />{m.play_local_title()}</Link>
      <Link to={localizeHref("/play/history")}>{m.play_records_nav()}</Link>
    </nav>
    <PlayViewer>{actorId => <PlayCatalog actorId={actorId} />}</PlayViewer>
  </main>;
}
