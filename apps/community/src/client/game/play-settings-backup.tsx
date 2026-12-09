import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/client/components/ui/button";
import { getBrowserApi } from "@/client/lib/browser";
import { playSettingsBackupApi } from "@/client/queries/play-settings-backup";
import { m } from "@/paraglide/messages.js";
import { getLocale } from "@/paraglide/runtime.js";
import { htmlLang } from "@/shared/i18n/locale";
import { type PlaySettingsBackupDto, selectPortablePlaySettings } from "@/shared/play-settings-backup";
import type { PlaySettings } from "./play-storage";

export type PlaySettingsBackupProps = {
  actorId: string | null;
  settings: PlaySettings;
  onRestore: (settings: PlaySettings) => void;
};

type Backup = NonNullable<PlaySettingsBackupDto["backup"]>;
type State =
  | { kind: "idle" | "loading" | "saving" | "empty" | "saved" | "applied" | "load-error" | "save-error" }
  | { kind: "ready"; backup: Backup };

function stateMessage(state: State): string {
  switch (state.kind) {
    case "idle": return "";
    case "loading": return m.play_settings_backup_loading();
    case "saving": return m.play_settings_backup_saving();
    case "empty": return m.play_settings_backup_empty();
    case "saved": return m.play_settings_backup_saved();
    case "applied": return m.play_settings_backup_applied();
    case "load-error": return m.play_settings_backup_load_error();
    case "save-error": return m.play_settings_backup_save_error();
    case "ready": {
      const date = new Intl.DateTimeFormat(htmlLang(getLocale()), { dateStyle: "medium", timeStyle: "short" });
      return m.play_settings_backup_ready({ date: date.format(new Date(state.backup.updatedAt)) });
    }
  }
}

/** Nothing is sent until a signed-in player clicks Load or Save. Loading does not edit the device. */
export function PlaySettingsBackup({ actorId, settings, onRestore }: PlaySettingsBackupProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="grid gap-3 rounded-lg border p-4">
      <h3 id={titleId} className="font-semibold">{m.play_settings_backup_title()}</h3>
      <p className="text-sm">{m.play_settings_backup_description()}</p>
      {actorId ? <AccountBackup key={actorId} actorId={actorId} settings={settings} onRestore={onRestore} /> : (
        <p className="text-sm">{m.play_settings_backup_sign_in()}</p>
      )}
    </section>
  );
}

function AccountBackup({ actorId, settings, onRestore }: Omit<PlaySettingsBackupProps, "actorId"> & { actorId: string }) {
  const replaceNoticeId = useId();
  const [state, setState] = useState<State>({ kind: "idle" });
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const busy = state.kind === "loading" || state.kind === "saving";

  async function run(action: "load" | "save") {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setState({ kind: action === "load" ? "loading" : "saving" });
    try {
      const api = playSettingsBackupApi(getBrowserApi());
      if (action === "save") {
        await api.save(actorId, settings, controller.signal);
        if (!controller.signal.aborted) setState({ kind: "saved" });
      } else {
        const { backup } = await api.load(actorId, controller.signal);
        if (!controller.signal.aborted) setState(backup ? { kind: "ready", backup } : { kind: "empty" });
      }
    } catch {
      if (!controller.signal.aborted) setState({ kind: action === "load" ? "load-error" : "save-error" });
    } finally {
      request.current = null;
    }
  }

  function apply() {
    if (state.kind !== "ready" || request.current) return;
    onRestore({ ...settings, ...selectPortablePlaySettings(state.backup.settings) });
    setState({ kind: "applied" });
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run("load")}>
          {m.play_settings_backup_load()}
        </Button>
        <Button type="button" size="sm" variant="outline" aria-describedby={replaceNoticeId} disabled={busy} onClick={() => void run("save")}>
          {m.play_settings_backup_save()}
        </Button>
      </div>
      <p id={replaceNoticeId} className="text-sm">{m.play_settings_backup_replace_note()}</p>
      <p role="status" className="text-sm empty:sr-only">{stateMessage(state)}</p>
      {state.kind === "ready" && (
        <div><Button type="button" size="sm" onClick={apply}>{m.play_settings_backup_apply()}</Button></div>
      )}
    </>
  );
}
