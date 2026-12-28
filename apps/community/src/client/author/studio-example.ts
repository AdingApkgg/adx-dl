import type { StudioDocument } from "./studio-document";

/** Self-contained timing exercise. Each sample transient is a short click, not
 * a recording. Generated only when the author asks to open the example. */
export function timingExample(title: string): StudioDocument {
  const rate = 22050, frames = 22 * rate;
  const bytes = new ArrayBuffer(44 + frames * 2);
  const view = new DataView(bytes);
  const tag = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  const put = (at: number, value: number) => view.setUint32(at, value, true);
  tag(0, "RIFF"); put(4, bytes.byteLength - 8); tag(8, "WAVEfmt "); put(16, 16);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  put(24, rate); put(28, rate * 2); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, "data"); put(40, frames * 2);
  for (let beat = 0; beat < 40; beat++) {
    const at = Math.round(rate * (0.25 + beat / 2));
    const accent = beat % 4 === 0;
    for (let j = 0; j < rate * 0.14; j++) {
      const t = j / rate;
      const sample = Math.cos(2 * Math.PI * (accent ? 480 : 770) * t) * Math.exp(-(accent ? 35 : 62) * t);
      view.setInt16(44 + (at + j) * 2, sample * (accent ? 18500 : 10500), true);
    }
  }
  const source = `&title=${title}
&artist=iNote
&first=0.25
&lv_5=7
&des_5=iNote
&inote_5=(120){4}
1,2,3,4,
5,6,7,8,
1/5,2/6,3/7,4/8,
1b,3,5b,7,
{8}1,2,3,4,5,6,7,8,
{4}1h[4:1],,5h[4:1],,
1,2,3,4,
5,6,7,8,
1-5[4:2],,,7b,
1/5,,,,
E
`;
  const audio = new File([bytes], "track.wav", { type: "audio/wav" });
  return { source, media: { audio, cover: null, video: null } };
}
