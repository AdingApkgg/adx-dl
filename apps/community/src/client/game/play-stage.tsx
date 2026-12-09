import { type ReactNode, Suspense, useLayoutEffect, useRef } from "react";
import { Button } from "@/client/components/ui/button";
import { m } from "@/paraglide/messages.js";
import styles from "./play-deck.module.css";

export function PlayStage({ children, onQuit }: { children: ReactNode; onQuit: () => void }) {
  const stage = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = stage.current;
    if (!dialog) return;
    dialog.showModal();
    return () => { dialog.close(); };
  }, []);

  return <dialog ref={stage} className={styles.stage} aria-label={m.play_title()}
    onCancel={event => event.preventDefault()}>
    <Suspense fallback={<div className={styles.stageLoading}>
      <p role="status">{m.play_loading()}</p>
      <Button type="button" variant="outline" onClick={onQuit}>{m.play_back_lobby()}</Button>
    </div>}>
      {children}
    </Suspense>
  </dialog>;
}
