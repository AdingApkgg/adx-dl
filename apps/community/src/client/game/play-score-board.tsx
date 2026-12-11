import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/client/components/ui/button";
import { ConfirmationDialog } from "@/client/components/ui/confirmation-dialog";
import { getBrowserApi, getRenderApi } from "@/client/lib/browser";
import { gameBoardQuery, gameBoardsKey, playScoresApi, type ScoreBoardScope } from "@/client/queries/play-scores";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import styles from "./play-records.module.css";
import type { PlayRecord } from "./play-storage";

export function PlayScoreBoard({ scope, actorId, candidate, personalBest = false }: {
  scope: ScoreBoardScope; actorId: string | null; candidate?: PlayRecord; personalBest?: boolean;
}) {
  const label = useId();
  const note = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const client = useQueryClient();
  const board = useQuery(gameBoardQuery(getRenderApi(), scope, actorId));
  const [action, setAction] = useState<"publish" | "remove" | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<"shared" | "kept" | "removed" | null>(null);
  const [failed, setFailed] = useState(false);
  const own = board.data?.own;
  const scopeMatches = candidate?.chartId === scope.chartId && candidate.versionId === scope.versionId
    && candidate.difficulty === scope.difficulty && candidate.ruleVersion === scope.ruleVersion;
  const begin = (next: typeof action) => { setNotice(null); setFailed(false); setAction(next); };

  async function confirm() {
    if (!actorId || !action || pending) return;
    setPending(true);
    setFailed(false);
    try {
      const api = playScoresApi(getBrowserApi());
      if (action === "publish") {
        if (!scopeMatches || !candidate) return;
        const submitted = await api.publish(scope, actorId, candidate.id);
        setNotice(submitted.improved ? "shared" : "kept");
      } else {
        await api.withdraw(scope, actorId);
        setNotice("removed");
      }
      await client.invalidateQueries({ queryKey: gameBoardsKey });
      setAction(null);
    } catch { setFailed(true); }
    finally { setPending(false); }
  }

  return <section className={`${styles.panel} ${styles.board}`} aria-labelledby={label}>
    <header className={styles.sectionHeader}>
      <h2 id={label} tabIndex={-1} ref={heading}>{m.play_scores_title()}</h2>
      <p id={note}>{m.play_scores_note()}</p>
    </header>
    {board.isPending ? <p role="status" className={styles.state}>{m.play_scores_loading()}</p>
      : board.isError ? <div className={styles.state}>
        <p role="alert">{m.play_scores_error()}</p>
        <Button className={styles.action} type="button" variant="outline" size="sm" onClick={() => void board.refetch()}>{m.author_retry()}</Button>
      </div>
      : board.data.items.length === 0 ? <p className={styles.state}>{m.play_scores_empty()}</p>
      : <table className={styles.scoreTable} aria-labelledby={label} aria-describedby={note}>
        <thead><tr>
          <th scope="col" className={styles.rankColumn}>{m.play_scores_rank()}</th>
          <th scope="col">{m.play_scores_player()}</th>
          <th scope="col" className={`${styles.scoreColumn} ${styles.achievementColumn}`}>{m.play_scores_achievement()}</th>
          <th scope="col" className={styles.scoreColumn}>{m.play_history_dx_score()}</th>
        </tr></thead>
        <tbody>{board.data.items.map((row, index) => <tr key={row.player.publicId} data-place={index < 3 ? index + 1 : undefined}>
          <td><span className={styles.rank}>{index + 1}</span></td>
          <th scope="row"><Link className={styles.link} dir="auto" to={localizeHref(`/u/${encodeURIComponent(row.player.publicId)}`)}>{row.player.name}</Link></th>
          <td className={`${styles.score} ${styles.scoreAchievement}`}>{row.achievement.toFixed(4)}%</td>
          <td className={styles.score}>{row.dxScore} / {row.dxMax}</td>
        </tr>)}</tbody>
      </table>}
    {own && !board.isError && <p className={styles.own}>{m.play_scores_yours({ value: own.achievement.toFixed(4) })}</p>}
    {actorId && (scopeMatches || own) ? <div className={styles.boardActions}>
      {scopeMatches && <Button className={`${styles.action} ${styles.primaryAction}`} type="button" variant="outline" onClick={() => begin("publish")}>{personalBest ? m.play_scores_share_best() : m.play_scores_share()}</Button>}
      {own && <Button className={styles.action} type="button" variant="ghost" onClick={() => begin("remove")}>{m.play_scores_remove()}</Button>}
    </div> : null}
    {notice && <p role="status" className={styles.state}>{notice === "shared" ? m.play_scores_shared() : notice === "kept" ? m.play_scores_kept() : m.play_scores_removed()}</p>}
    {actorId && <ConfirmationDialog
      open={action !== null} onOpenChange={open => { if (!open) setAction(null); }}
      title={action === "publish" ? m.play_scores_share_title() : m.play_scores_remove_title()}
      description={action === "publish" ? m.play_scores_share_note() : m.play_scores_remove_note()}
      confirmLabel={action === "publish" ? m.play_scores_share_confirm() : m.play_scores_remove()}
      cancelLabel={m.play_history_cancel()} destructive={action !== "publish"} pending={pending}
      onConfirm={() => void confirm()} fallbackFocus={() => heading.current}
    >{failed && <p role="alert" className="text-sm text-destructive">{m.play_scores_mutation_error()}</p>}</ConfirmationDialog>}
  </section>;
}
