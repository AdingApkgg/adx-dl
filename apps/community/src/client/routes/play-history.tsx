import { Link } from "react-router";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { PlayHistory } from "../game/play-history";
import styles from "../game/play-records.module.css";
import { PlayViewer } from "../game/play-viewer";
import { useAccountPlayHistory } from "../game/use-account-play-history";
import { usePlayHistory } from "../game/use-play-history";

export function meta() {
  return [{ title: `${m.play_records_nav()} - ${m.site_name()}` }, { name: "robots", content: "noindex" }];
}

function AccountPlayHistory({ actorId }: { actorId: string }) {
  const history = useAccountPlayHistory(actorId, {});
  if (history.status === "loading") return <p role="status">{m.play_account_loading()}</p>;
  if (history.status === "error") return <p role="alert">{m.play_account_read_error()}</p>;
  return <PlayHistory records={history.records} onDelete={history.remove} allCharts account />;
}

export default function AllPlayHistory() {
  const history = usePlayHistory();
  return <main className={styles.page}>
    <header className={styles.intro}>
      <Link to={localizeHref("/charts")} className={styles.link}>{m.public_charts_title()}</Link>
      <h1>{m.play_records_nav()}</h1>
    </header>
    <PlayViewer>{actorId => actorId ? <AccountPlayHistory key={actorId} actorId={actorId} />
      : <p className={styles.state}>
        {m.play_guest_history_note()} {" "}<Link className={styles.link} to={`${localizeHref("/login")}?next=${encodeURIComponent(localizeHref("/play/history"))}`}>{m.login_title()}</Link>
      </p>}</PlayViewer>
    {history.status === "loading" ? <p role="status">{m.play_history_loading()}</p>
      : history.status === "error" ? <p role="alert">{m.play_history_error()}</p>
      : <PlayHistory records={history.records} onDelete={history.remove} allCharts />}
  </main>;
}
