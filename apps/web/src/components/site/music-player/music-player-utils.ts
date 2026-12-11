import type { Locale } from "@/lib/i18n";
import type { MusicTrack } from "@/lib/music-playlists";

// Song titles and artist names are provider metadata, not interface copy.
// Only the English site prefers the provider's optional English aliases.
const trackMetadataLocale: Record<Locale, "original" | "en"> = {
  zh: "original",
  en: "en",
  ja: "original",
  zht: "original",
  id: "original",
  vi: "original",
  ko: "original",
  ms: "original",
  fil: "original",
};

export function musicTrackTitle(track: MusicTrack, locale: Locale): string {
  return trackMetadataLocale[locale] === "en" && track.titleEn ? track.titleEn : track.title;
}

export function musicTrackArtist(track: MusicTrack, locale: Locale): string {
  return trackMetadataLocale[locale] === "en" && track.artistEn ? track.artistEn : track.artist;
}

export function formatPlaybackTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }

  const wholeSeconds = Math.floor(seconds);
  const minutes = Math.floor(wholeSeconds / 60);
  const remaining = wholeSeconds % 60;
  return `${minutes}:${remaining.toString().padStart(2, "0")}`;
}

export function clampPlaybackTime(seconds: number, duration: number): number {
  if (!Number.isFinite(seconds)) {
    return 0;
  }
  if (!Number.isFinite(duration) || duration <= 0) {
    return Math.max(0, seconds);
  }
  return Math.min(duration, Math.max(0, seconds));
}
