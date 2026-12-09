import { eq, sql } from "drizzle-orm";
import { selectPortablePlaySettings, type PlaySettingsBackupDto, type PortablePlaySettings } from "@/shared/play-settings-backup";
import type { Db } from "../db/client";
import { playSettingsBackups } from "../db/schema/play-settings-backup";

const { speed, volume, hitVolume, guideVolume, brightness, line, feedback, updatedAt } = playSettingsBackups;
const snapshot = { speed, volume, hitVolume, guideVolume, brightness, line, feedback, updatedAt };

function toDto(row: PortablePlaySettings & { updatedAt: Date }): NonNullable<PlaySettingsBackupDto["backup"]> {
  return { settings: selectPortablePlaySettings(row), updatedAt: row.updatedAt.toISOString() };
}

export async function readPlaySettingsBackup(db: Db, userId: string): Promise<PlaySettingsBackupDto> {
  const [row] = await db.select(snapshot).from(playSettingsBackups).where(eq(playSettingsBackups.userId, userId));
  return { backup: row ? toDto(row) : null };
}

export async function savePlaySettingsBackup(db: Db, userId: string, input: PortablePlaySettings): Promise<PlaySettingsBackupDto> {
  const settings = selectPortablePlaySettings(input);
  const [row] = await db.insert(playSettingsBackups).values({ userId, ...settings })
    .onConflictDoUpdate({ target: playSettingsBackups.userId, set: { ...settings, updatedAt: sql`clock_timestamp()` } })
    .returning(snapshot);
  return { backup: toDto(row) };
}
