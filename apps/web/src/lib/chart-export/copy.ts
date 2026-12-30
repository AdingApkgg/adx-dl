import type { Locale } from "../i18n";

type Copy = {
  format: string;
  ma2: string;
  extended: string;
  segmented: string;
  reader: string;
  resolution: string;
  wideLabel: string;
  custom: string;
  long: string;
  wide: string;
  digits: string;
};

export const exportCopy = {
  zh: {
    segmented: "这份谱面逐段指定时长，请在离线读取器中勾选「按段读取连星」。",
    wideLabel: "大整数", digits: "{n} 位数",
    custom: "需要支持自定义分辨率。固定按 384 读取会错拍。",
    long: "需要支持自定义分辨率和 64 位累计刻度。",
    wide: "刻度超出 32 位整数范围。普通播放器可能读错或无法打开，请用下方读取器。",
    format: "谱面格式", ma2: "仅含当前难度的谱面。", resolution: "每小节刻度",
    extended: "此难度使用 iNote 无损扩展，普通 MA2 播放器无法直接读取。", reader: "下载离线读取器",
  },
  zht: {
    segmented: "這份譜面逐段指定時長，請在離線讀取器中勾選「分段讀取連星」。",
    wideLabel: "大整數", digits: "{n} 位數",
    custom: "需要支援自訂解析度。固定以 384 讀取會錯拍。",
    long: "需要支援自訂解析度和 64 位元累計刻度。",
    wide: "刻度超出 32 位元整數範圍。一般播放器可能誤讀或無法開啟，請使用下方讀取器。",
    format: "譜面格式", ma2: "僅含目前難度的譜面。", resolution: "每小節刻度",
    extended: "此難度使用 iNote 無損擴充格式，一般 MA2 播放器無法直接讀取。", reader: "下載離線讀取器",
  },
  en: {
    segmented: "This chart specifies segment lengths. Enable per-segment timing in the offline reader.",
    wideLabel: "BigInt", digits: "{n} digits",
    custom: "Requires custom resolution. Players fixed at 384 ticks will play off beat.",
    long: "Requires custom resolution and a 64-bit timeline.",
    wide: "Tick values exceed 32-bit range. Standard players may misread or reject this file. Use the reader below.",
    format: "Chart format", ma2: "One difficulty, no audio or video.", resolution: "Ticks per measure",
    extended: "This chart uses iNote’s lossless extension. Standard MA2 players cannot open it directly.", reader: "Download offline reader",
  },
  ja: {
    segmented: "区間ごとに時間が指定されています。オフラインリーダーで区間ごとの読み取りを有効にしてください。",
    wideLabel: "多倍長整数", digits: "{n} 桁",
    custom: "可変解像度に対応したプレーヤーが必要です。384 固定ではタイミングがずれます。",
    long: "可変解像度と 64 ビットの累積 tick に対応したプレーヤーが必要です。",
    wide: "tick が 32 ビットの範囲を超えます。通常のプレーヤーで正しく読めないため、下のリーダーを使ってください。",
    format: "譜面形式", ma2: "選択した難易度の譜面のみです。", resolution: "1 小節の刻み数",
    extended: "この譜面は iNote の可逆拡張形式です。通常の MA2 プレーヤーでは直接開けません。", reader: "オフラインリーダーをダウンロード",
  },
  id: {
    segmented: "Chart ini menentukan durasi tiap segmen. Aktifkan pembacaan per segmen di pembaca luring.",
    wideLabel: "BigInt", digits: "{n} digit",
    custom: "Butuh resolusi khusus. Pemutar yang memakai 384 tick tetap akan salah tempo.",
    long: "Memerlukan resolusi khusus dan hitungan tick kumulatif 64-bit.",
    wide: "Nilai tick melebihi batas 32-bit. Pemutar biasa mungkin salah membaca atau menolak berkas. Gunakan pembaca di bawah.",
    format: "Format chart", ma2: "Satu tingkat kesulitan, tanpa audio atau video.", resolution: "Tick per birama",
    extended: "Chart ini memakai ekstensi lossless iNote. Pemutar MA2 biasa tidak dapat membukanya langsung.", reader: "Unduh pembaca luring",
  },
  vi: {
    segmented: "Biểu đồ này đặt thời lượng cho từng đoạn. Hãy bật chế độ đọc từng đoạn trong trình đọc ngoại tuyến.",
    wideLabel: "Số nguyên lớn", digits: "{n} chữ số",
    custom: "Cần độ phân giải tùy chỉnh. Trình phát cố định 384 tick sẽ lệch nhịp.",
    long: "Cần độ phân giải tùy chỉnh và bộ đếm tick tích lũy 64 bit.",
    wide: "Giá trị tick vượt quá 32 bit. Trình phát thông thường có thể đọc sai hoặc không mở được. Dùng trình đọc bên dưới.",
    format: "Định dạng chart", ma2: "Một độ khó, không gồm âm thanh hoặc video.", resolution: "Số tick mỗi ô nhịp",
    extended: "Chart này dùng phần mở rộng không mất dữ liệu của iNote. Trình phát MA2 thông thường không thể mở trực tiếp.", reader: "Tải trình đọc ngoại tuyến",
  },
  ko: {
    segmented: "구간마다 시간이 지정된 채보입니다. 오프라인 리더에서 구간별 읽기를 켜세요.",
    wideLabel: "큰 정수", digits: "{n}자리",
    custom: "사용자 지정 해상도가 필요합니다. 384로 고정하면 박자가 어긋납니다.",
    long: "사용자 지정 해상도와 64비트 누적 틱이 필요합니다.",
    wide: "틱 값이 32비트 범위를 넘습니다. 일반 플레이어에서 잘못 읽거나 열리지 않을 수 있으니 아래 리더를 사용하세요.",
    format: "채보 형식", ma2: "선택한 난이도의 채보만 포함합니다.", resolution: "마디당 틱 수",
    extended: "이 채보는 iNote 무손실 확장 형식입니다. 일반 MA2 플레이어로 바로 열 수 없습니다.", reader: "오프라인 리더 다운로드",
  },
  ms: {
    segmented: "Carta ini menetapkan tempoh setiap segmen. Aktifkan bacaan mengikut segmen dalam pembaca luar talian.",
    wideLabel: "BigInt", digits: "{n} digit",
    custom: "Perlu resolusi tersuai. Pemain yang ditetapkan pada 384 detik akan tersasar rentak.",
    long: "Perlu resolusi tersuai dan kiraan detik terkumpul 64-bit.",
    wide: "Nilai detik melebihi julat 32-bit. Pemain biasa mungkin tersilap membaca atau menolak fail ini. Gunakan pembaca di bawah.",
    format: "Format carta", ma2: "Satu tahap sahaja, tanpa audio atau video.", resolution: "Tik setiap bar",
    extended: "Carta ini menggunakan sambungan tanpa kehilangan data iNote. Pemain MA2 biasa tidak boleh membukanya secara langsung.", reader: "Muat turun pembaca luar talian",
  },
  fil: {
    segmented: "May sariling tagal ang bawat bahagi. I-on ang pagbasa kada bahagi sa offline reader.",
    wideLabel: "BigInt", digits: "{n} digit",
    custom: "Kailangan ng custom na resolution. Mawawala sa tiyempo kapag nakapirmi sa 384 tick.",
    long: "Kailangan ng custom na resolution at 64-bit na bilang ng tick.",
    wide: "Lampas sa 32-bit ang tick. Maaaring mali ang basa o hindi mabuksan ang file. Gamitin ang reader sa ibaba.",
    format: "Format ng chart", ma2: "Isang antas lang, walang audio o video.", resolution: "Tick sa bawat sukat",
    extended: "Gamit ng chart na ito ang lossless extension ng iNote. Hindi ito direktang mabubuksan sa karaniwang MA2 player.", reader: "I-download ang offline reader",
  },
} satisfies Record<Locale, Copy>;
