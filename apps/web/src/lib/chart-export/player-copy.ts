import type { Locale } from "../i18n";

type Copy = {
  files: string;
  all: string;
  clear: string;
  noFiles: string;
  noSlots: string;
  selected: string;
  assets: Record<string, string>;
  choose: string;
  json: string;
  precision: string;
  template: string;
  media: string;
  local: string;
  make: string;
  badTemplate: string;
  badMedia: string;
  majdata: string;
};

export const playerCopy = {
  zh: {
    files: "下载文件", all: "全选", clear: "清空",
    noFiles: "请至少选择一个文件", noSlots: "请选择难度", selected: "{n} 个难度 · 仅谱面",
    assets: { "maidata.txt": "谱面", "track.mp3": "音频", "bg.png": "封面", "pv.mp4": "视频" },
    choose: "选择文件",
    json: "单难度，只含谱面逻辑。时长用分数表示。",
    precision: "Minimai 用浮点数计时。收藏包另附精确 JSON 和原始 Simai。",
    template: "Minimai 完整收藏包（Full .scp）",
    media: "同曲 .adx，或同时选择音频和封面",
    local: "仅在本机打包。模板提供引擎，音频支持 MP3、OGG、WAV，封面支持 PNG、JPG。",
    make: "生成 .scp",
    badTemplate: "请用含 Minimai 引擎和默认资源的 Full 收藏包。",
    badMedia: "请检查歌曲、难度和本地媒体是否匹配。",
    majdata: "MajdataPlay 可导入 {format} 谱面包",
  },
  zht: {
    files: "下載檔案", all: "全選", clear: "清除",
    noFiles: "請至少選擇一個檔案", noSlots: "請選擇難度", selected: "{n} 個難度 · 僅譜面",
    assets: { "maidata.txt": "譜面", "track.mp3": "音訊", "bg.png": "封面", "pv.mp4": "影片" },
    choose: "選擇檔案",
    json: "單一難度，僅含譜面邏輯。時長以分數表示。",
    precision: "Minimai 以浮點數計時。收藏包另附精確 JSON 和原始 Simai。",
    template: "Minimai 完整收藏包（Full .scp）",
    media: "同曲 .adx，或同時選取音訊和封面",
    local: "僅在本機打包。範本提供引擎，音訊支援 MP3、OGG、WAV，封面支援 PNG、JPG。",
    make: "建立 .scp",
    badTemplate: "請選取含 Minimai 引擎和預設資源的 Full 收藏包。",
    badMedia: "請檢查曲目、難度與本機媒體是否相符。",
    majdata: "MajdataPlay 可匯入 {format} 譜面包",
  },
  en: {
    files: "Files", all: "All", clear: "Clear",
    noFiles: "Select at least one file", noSlots: "Select a difficulty", selected: "Charts only · {n} selected",
    assets: { "maidata.txt": "Chart", "track.mp3": "Audio", "bg.png": "Cover", "pv.mp4": "Video" },
    choose: "Choose files",
    json: "One difficulty, gameplay only. Durations are exact fractions.",
    precision: "Minimai uses floating-point timing. The collection includes exact JSON and the original Simai.",
    template: "Full Minimai collection (.scp)",
    media: "Matching .adx or select both audio and cover",
    local: "Built locally with the engine from your collection. Use MP3, OGG or WAV with a PNG or JPG cover.",
    make: "Build .scp",
    badTemplate: "Choose a Full collection with the Minimai engine and its default resources.",
    badMedia: "Check the song, difficulty and local media.",
    majdata: "MajdataPlay can import this {format} archive.",
  },
  ja: {
    files: "ファイル", all: "全選択", clear: "解除",
    noFiles: "ファイルを選んでください", noSlots: "難易度を選んでください", selected: "譜面のみ · {n} 件",
    assets: { "maidata.txt": "譜面", "track.mp3": "音源", "bg.png": "ジャケット", "pv.mp4": "動画" },
    choose: "ファイルを選択",
    json: "1 難易度の譜面データのみ。長さは正確な分数で表します。",
    precision: "Minimai の時間は浮動小数点です。コレクションに正確な JSON と元の Simai も含めます。",
    template: "Minimai のコレクション（Full .scp）",
    media: "同じ曲の .adx または音源とジャケットの両方",
    local: "端末内で作成します。テンプレートのエンジン、音源（MP3、OGG、WAV）、画像（PNG、JPG）を使用します。",
    make: ".scp を作成",
    badTemplate: "Minimai エンジンと標準リソースを含む Full コレクションを選択してください。",
    badMedia: "曲、難易度、ローカルファイルを確認してください。",
    majdata: "この {format} は MajdataPlay にインポートできます。",
  },
  ko: {
    files: "파일", all: "전체 선택", clear: "해제",
    noFiles: "파일을 선택하세요", noSlots: "난이도를 선택하세요", selected: "채보만 · {n}개 선택",
    assets: { "maidata.txt": "채보", "track.mp3": "음원", "bg.png": "재킷", "pv.mp4": "영상" },
    choose: "파일 선택",
    json: "난이도 하나의 채보 데이터만 담습니다. 길이는 정확한 분수로 표시합니다.",
    precision: "Minimai는 부동 소수점으로 시간을 계산합니다. 컬렉션에 정확한 JSON과 원본 Simai도 포함됩니다.",
    template: "Minimai 전체 컬렉션(Full .scp)",
    media: "같은 곡의 .adx 또는 음원과 표지를 함께 선택",
    local: "컬렉션의 엔진으로 기기에서 생성합니다. MP3, OGG, WAV 음원과 PNG, JPG 표지를 지원합니다.",
    make: ".scp 만들기",
    badTemplate: "Minimai 엔진과 기본 리소스가 포함된 Full 컬렉션을 선택하세요.",
    badMedia: "곡, 난이도와 로컬 미디어를 확인하세요.",
    majdata: "MajdataPlay에서 이 {format} 파일을 불러올 수 있어요.",
  },
  id: {
    files: "File", all: "Semua", clear: "Hapus pilihan",
    noFiles: "Pilih setidaknya satu file", noSlots: "Pilih tingkat kesulitan", selected: "Hanya chart · {n} dipilih",
    assets: { "maidata.txt": "Chart", "track.mp3": "Audio", "bg.png": "Sampul", "pv.mp4": "Video" },
    choose: "Pilih berkas",
    json: "Satu tingkat kesulitan, hanya logika chart. Durasi berupa pecahan eksak.",
    precision: "Minimai memakai waktu titik apung. Koleksi juga berisi JSON eksak dan Simai asli.",
    template: "Koleksi Minimai lengkap (Full .scp)",
    media: ".adx lagu yang sama atau pilih audio dan sampul sekaligus",
    local: "Dibuat di perangkat dengan engine koleksi Anda. Audio MP3, OGG, WAV dan sampul PNG, JPG.",
    make: "Buat .scp",
    badTemplate: "Pilih koleksi Full dengan engine Minimai dan aset bawaannya.",
    badMedia: "Periksa lagu, tingkat kesulitan, dan media lokal.",
    majdata: "Berkas {format} ini dapat diimpor ke MajdataPlay.",
  },
  ms: {
    files: "Fail", all: "Semua", clear: "Nyahpilih",
    noFiles: "Pilih sekurang-kurangnya satu fail", noSlots: "Pilih kesukaran", selected: "Carta sahaja · {n} dipilih",
    assets: { "maidata.txt": "Carta", "track.mp3": "Audio", "bg.png": "Kulit", "pv.mp4": "Video" },
    choose: "Pilih fail",
    json: "Satu tahap kesukaran dengan logik carta sahaja. Tempoh disimpan sebagai pecahan tepat.",
    precision: "Minimai menggunakan masa titik apung. Koleksi turut menyertakan JSON tepat dan Simai asal.",
    template: "Koleksi Minimai lengkap (Full .scp)",
    media: ".adx lagu yang sama atau pilih audio dan kulit album serentak",
    local: "Dibina pada peranti dengan enjin koleksi anda. Audio MP3, OGG, WAV dan kulit album PNG, JPG.",
    make: "Bina .scp",
    badTemplate: "Pilih koleksi Full dengan enjin Minimai dan sumber lalai.",
    badMedia: "Semak lagu, tahap kesukaran dan media setempat.",
    majdata: "Fail {format} ini boleh diimport ke MajdataPlay.",
  },
  vi: {
    files: "Tệp", all: "Chọn hết", clear: "Bỏ chọn",
    noFiles: "Chọn ít nhất một tệp", noSlots: "Chọn độ khó", selected: "Chỉ bản đồ · đã chọn {n}",
    assets: { "maidata.txt": "Bản đồ", "track.mp3": "Âm thanh", "bg.png": "Ảnh bìa", "pv.mp4": "Video" },
    choose: "Chọn tệp",
    json: "Chỉ chứa dữ liệu chơi của một độ khó. Trường độ được lưu dưới dạng phân số chính xác.",
    precision: "Minimai dùng số thực dấu phẩy động. Gói có cả JSON chính xác và Simai gốc.",
    template: "Bộ sưu tập Minimai đầy đủ (Full .scp)",
    media: ".adx của cùng bài hoặc chọn đồng thời âm thanh và ảnh bìa",
    local: "Tạo trên thiết bị bằng engine trong bộ sưu tập. Âm thanh MP3, OGG, WAV và ảnh PNG, JPG.",
    make: "Tạo .scp",
    badTemplate: "Chọn bộ Full có engine Minimai và tài nguyên mặc định.",
    badMedia: "Kiểm tra bài, độ khó và tệp trên thiết bị.",
    majdata: "Có thể nhập gói {format} này vào MajdataPlay.",
  },
  fil: {
    files: "Mga file", all: "Lahat", clear: "Alisin",
    noFiles: "Pumili ng file", noSlots: "Pumili ng antas", selected: "Chart lang · {n} ang napili",
    assets: { "maidata.txt": "Chart", "track.mp3": "Audio", "bg.png": "Cover", "pv.mp4": "Video" },
    choose: "Pumili ng file",
    json: "Isang difficulty, gameplay lang. Eksaktong fraction ang tagal.",
    precision: "Floating-point ang oras sa Minimai. Kasama sa koleksyon ang eksaktong JSON at orihinal na Simai.",
    template: "Buong koleksyon ng Minimai (Full .scp)",
    media: ".adx ng kantang ito o piliin ang audio at cover nang sabay",
    local: "Ginagawa sa device gamit ang engine ng koleksyon. Gumamit ng MP3, OGG o WAV at PNG o JPG na cover.",
    make: "Gumawa ng .scp",
    badTemplate: "Pumili ng Full na koleksyon na may Minimai engine at mga default na resource.",
    badMedia: "Tingnan kung tugma ang kanta, difficulty at lokal na media.",
    majdata: "Puwedeng i-import ang {format} na ito sa MajdataPlay.",
  },
} satisfies Record<Locale, Copy>;
