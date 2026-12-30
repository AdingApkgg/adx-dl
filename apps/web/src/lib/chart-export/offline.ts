import { check, encodeLogic } from "./logic";
import { readMa2 } from "./read-ma2";
import { parseBody } from "./simai";
import { simaiBody } from "./write-simai";

// Standalone tool for this site's event files. No network or chart database.
const labels: Record<string, string[]> = {
  zh: ["选择本站导出的单难度谱面。文件只在本机读取。", "另存为 Simai", "无法识别文件，或谱面未通过无损校验。", "仅含游玩逻辑。原始署名和排版保留在详情页的 Simai TXT 中。", "按段读取连星（默认整条匀速）"],
  "zh-Hant": ["選擇本站匯出的單難度譜面。檔案只在本機讀取。", "另存為 Simai", "無法辨識檔案，或譜面未通過無損驗證。", "僅含遊玩邏輯。原始署名與排版保留在詳情頁的 Simai TXT 中。", "分段讀取連星（預設整條等速）"],
  en: ["Select an iNote export. Files stay on this device.", "Save as Simai", "Unrecognized file or lossless check failed.", "One difficulty only. The original credits and formatting are in Simai TXT on the chart page.", "Read each slide segment separately (default: uniform speed)"],
  ja: ["iNote の譜面を選択してください。ファイルは端末内で処理されます。", "Simai で保存", "形式を認識できないか、検証に失敗しました。", "1 つの難易度のみです。元のクレジットと書式は詳細ページの Simai TXT にあります。", "連結スライドを区間ごとに読む（通常は全体を等速で処理）"],
  ko: ["iNote에서 내보낸 채보를 선택하세요. 파일은 기기에서만 처리됩니다.", "Simai로 저장", "지원하지 않는 파일이거나 검증에 실패했습니다.", "한 난이도만 포함됩니다. 원본 크레딧과 서식은 상세 페이지의 Simai TXT에 있습니다.", "연결 슬라이드 구간별로 읽기 (기본값은 등속)"],
  id: ["Pilih berkas iNote. Berkas tetap di perangkat.", "Simpan sebagai Simai", "Format tidak dikenal atau verifikasi gagal.", "Satu tingkat kesulitan. Kredit dan format asli tersedia di Simai TXT pada halaman chart.", "Baca durasi tiap segmen slide (standar kecepatan tetap)"],
  vi: ["Chọn tệp iNote. Tệp chỉ được xử lý trên thiết bị.", "Lưu dưới dạng Simai", "Không nhận ra tệp hoặc xác minh thất bại.", "Một độ khó. Xem Simai TXT trên trang chart để lấy thông tin tác giả và định dạng gốc.", "Đọc thời lượng từng đoạn trượt (mặc định tốc độ đều)"],
  ms: ["Pilih fail iNote. Fail kekal pada peranti.", "Simpan sebagai Simai", "Fail tidak dikenali atau pengesahan gagal.", "Satu tahap sahaja. Kredit dan format asal tersedia dalam Simai TXT pada halaman carta.", "Baca tempoh setiap segmen slaid (kelajuan tetap secara lalai)"],
  fil: ["Pumili ng iNote file. Sa device lang ito babasahin.", "I-save bilang Simai", "Hindi kilala ang file o hindi pumasa sa pagsusuri.", "Iisang antas lang. Nasa Simai TXT sa pahina ng chart ang orihinal na kredito at format.", "Basahin ang oras ng bawat bahagi ng slide (pantay ang bilis bilang default)"],
};

const lang = /^zh-(TW|HK|MO|Hant)/i.test(navigator.language) ? "zh-Hant" : navigator.language.split("-")[0];
const copy = labels[lang] ?? labels.en;
document.documentElement.lang = labels[lang] ? lang : "en";
const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
const segmented = document.querySelector<HTMLInputElement>("input[type=checkbox]")!;
const timing = segmented.closest("label")!;
timing.querySelector("span")!.textContent = copy[4];
const status = document.querySelector("output")!;
const link = document.querySelector("a")!;
document.querySelector("p")!.textContent = copy[0];
document.querySelector("footer")!.textContent = copy[3];
link.textContent = copy[1];
let generation = 0;

input.addEventListener("change", () => {
  segmented.checked = false;
  timing.hidden = true;
  void convert();
});
segmented.addEventListener("change", convert);

async function convert() {
  const current = ++generation;
  link.hidden = true;
  if (link.href) URL.revokeObjectURL(link.href);
  link.removeAttribute("href");
  status.textContent = "";
  const file = input.files?.[0];
  if (!file) return;
  try {
    check(file.size < 8388608, "File too large");
    const text = await file.text();
    if (current !== generation) return;
    // CN carries no mode flag. Only enable a per-segment override on
    // files that actually contain connected slides.
    timing.hidden = !/^CNS[A-Z_]{2}\t/m.test(text);
    const chart = readMa2(text, segmented.checked), original = encodeLogic(chart).bytes;
    const body = simaiBody(chart), recovered = encodeLogic(parseBody(body)).bytes;
    check(original.length === recovered.length && original.every((value, i) => recovered[i] === value), "Chart changed");
    const slot = file.name.match(/_([1-7])\.ma2x?$/i)?.[1] ?? "5";
    const blob = new Blob([`&inote_${slot}=${body}\n`], { type: "text/plain;charset=utf-8" });
    status.textContent = `${file.name}  ·  BPM ${chart.bpm / 1000}`;
    link.href = URL.createObjectURL(blob);
    link.hidden = false;
  } catch {
    if (current === generation) status.textContent = copy[2];
  }
}
