const MIME_BY_EXTENSION = {
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  flac: "audio/flac",
} as const;

export const CHART_AUDIO_EXTENSIONS = Object.keys(MIME_BY_EXTENSION);
export const CHART_AUDIO_ACCEPT = CHART_AUDIO_EXTENSIONS.map(extension => `.${extension}`).join(",");
const extensions = CHART_AUDIO_EXTENSIONS.join("|");
export const CHART_AUDIO_NAME = new RegExp(`\\.(${extensions})$`, "i");
export const CHART_TRACK_NAME = new RegExp(`^track\\.(${extensions})$`, "i");
export const CHART_AUDIO_MIMES: readonly string[] = Object.values(MIME_BY_EXTENSION);

export function chartAudioMime(name: string) {
  const extension = CHART_AUDIO_NAME.exec(name)?.[1].toLowerCase();
  return extension ? MIME_BY_EXTENSION[extension as keyof typeof MIME_BY_EXTENSION] : undefined;
}

/** Cheap native FLAC sniff. The browser decoder validates the audio frames on playback. */
export function hasFlacStreamInfo(bytes: Uint8Array, size: number): boolean {
  // The fLaC marker must be followed by a 34-byte STREAMINFO block, then more bytes.
  if (size <= 42 || bytes.length < 42 || bytes[0] !== 0x66 || bytes[1] !== 0x4c || bytes[2] !== 0x61 || bytes[3] !== 0x43 ||
    (bytes[4] & 0x7f) !== 0 || bytes[5] !== 0 || bytes[6] !== 0 || bytes[7] !== 34) return false;
  const minBlock = (bytes[8] << 8) | bytes[9];
  const maxBlock = (bytes[10] << 8) | bytes[11];
  const sampleRate = (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >> 4);
  const bitsPerSample = (((bytes[20] & 1) << 4) | (bytes[21] >> 4)) + 1;
  return minBlock >= 16 && maxBlock >= minBlock && sampleRate > 0 && bitsPerSample >= 4;
}
