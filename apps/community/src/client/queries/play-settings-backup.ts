import { type ApiClient, okJson } from "@/shared/api-client";
import { playSettingsBackupDtoSchema, selectPortablePlaySettings, type PlaySettingsBackupDto, type PortablePlaySettings } from "@/shared/play-settings-backup";

const options = (actorId: string, signal?: AbortSignal) => ({
  headers: { "X-AstroDX-Actor": actorId },
  init: { cache: "no-store" as const, signal },
});

// Imperative by design: there is no query cache, prefetch, refresh or retry.
export function playSettingsBackupApi(api: ApiClient) {
  const route = api.api.v1.me["play-settings-backup"];
  return {
    async load(actorId: string, signal?: AbortSignal): Promise<PlaySettingsBackupDto> {
      const response = await route.$get({}, options(actorId, signal));
      return playSettingsBackupDtoSchema.parse(await okJson(response));
    },
    async save(actorId: string, settings: PortablePlaySettings, signal?: AbortSignal): Promise<PlaySettingsBackupDto> {
      const response = await route.$put({ json: selectPortablePlaySettings(settings) }, options(actorId, signal));
      return playSettingsBackupDtoSchema.parse(await okJson(response));
    },
  };
}
