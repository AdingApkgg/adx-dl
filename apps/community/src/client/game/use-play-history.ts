import { useEffect, useState } from "react";
import { deletePlayRecord, listPlayRecords, savePlayRecord, type PlayRecord } from "./play-storage";

export function usePlayHistory(enabled = true) {
  const [records, setRecords] = useState<PlayRecord[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void listPlayRecords().then(items => {
      if (!active) return;
      setRecords(current => {
        const known = new Set(current.map(item => item.id));
        return [...current, ...items.filter(item => !known.has(item.id))];
      });
      setStatus("ready");
    }).catch(() => { if (active) setStatus("error"); });
    return () => { active = false; };
  }, [enabled]);
  return {
    records,
    status,
    async save(record: PlayRecord) {
      await savePlayRecord(record);
      setRecords(items => [record, ...items.filter(item => item.id !== record.id)]);
    },
    async remove(id: string) {
      const scope = records.find(item => item.id === id);
      if (!scope) throw new Error("Play record is no longer available");
      await deletePlayRecord(id, scope);
      setRecords(items => items.filter(item => item.id !== id));
    },
  };
}
