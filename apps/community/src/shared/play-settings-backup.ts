import { z } from "zod";

// The account wire format intentionally excludes all timing calibration and panel/device settings.
export const playSettingsBackupSchema = z.strictObject({
  speed: z.number().min(1).max(10),
  volume: z.number().min(0).max(100),
  hitVolume: z.number().min(0).max(100),
  guideVolume: z.number().min(0).max(100),
  brightness: z.number().min(0).max(40),
  line: z.enum(["simple", "noLine", "blind"]),
  feedback: z.boolean(),
});

export type PortablePlaySettings = z.infer<typeof playSettingsBackupSchema>;

export const playSettingsBackupDtoSchema = z.strictObject({
  backup: z.strictObject({ settings: playSettingsBackupSchema, updatedAt: z.iso.datetime() }).nullable(),
});

export type PlaySettingsBackupDto = z.infer<typeof playSettingsBackupDtoSchema>;

export function selectPortablePlaySettings(settings: PortablePlaySettings): PortablePlaySettings {
  const { speed, volume, hitVolume, guideVolume, brightness, line, feedback } = settings;
  return { speed, volume, hitVolume, guideVolume, brightness, line, feedback };
}
