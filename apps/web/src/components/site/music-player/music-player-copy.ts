import type { Locale } from "@/lib/i18n";

export type MusicPlayerCopy = {
  playerLabel: string;
  panelTitle: string;
  panelDescription: string;
  openPlaylist: string;
  closePanel: string;
  play: string;
  pause: string;
  previous: string;
  next: string;
  versionLabel: string;
  volume: string;
  mute: string;
  unmute: string;
  seek: string;
  loading: string;
  loadError: string;
  retry: string;
  noTracks: string;
  unknownArtist: string;
  pausedByOtherMedia: string;
  collapse: string;
  expand: string;
  settings: {
    title: string;
    description: string;
    enable: string;
    disable: string;
  };
  trackCount: (count: number) => string;
  mode: {
    sequence: string;
    shuffle: string;
    "repeat-one": string;
  };
  modeHint: {
    sequence: string;
    shuffle: string;
    "repeat-one": string;
  };
};

const copies: Record<Locale, MusicPlayerCopy> = {
  zh: {
    playerLabel: "音乐播放器",
    closePanel: "关闭播放器面板",
    panelTitle: "播放器与队列",
    panelDescription: "选择一个 maimai 版本并连续播放其中的曲目。",
    openPlaylist: "打开队列与歌单",
    play: "播放",
    pause: "暂停",
    previous: "上一首",
    next: "下一首",
    versionLabel: "选择版本",
    volume: "音量",
    mute: "静音",
    unmute: "取消静音",
    seek: "播放进度",
    loading: "正在载入歌单…",
    loadError: "歌单载入失败",
    retry: "重试",
    noTracks: "这个版本暂时没有可播放的曲目。",
    unknownArtist: "未知艺术家",
    pausedByOtherMedia: "已为谱面试听暂停",
    collapse: "收起播放器",
    expand: "展开播放器",
    settings: {
      title: "音乐播放器",
      description: "左下角的全局音乐播放器，可按版本连续播放曲目。",
      enable: "显示",
      disable: "隐藏",
    },
    trackCount: (count) => `${count} 首`,
    mode: {
      sequence: "顺序播放",
      shuffle: "随机播放",
      "repeat-one": "单曲循环",
    },
    modeHint: {
      sequence: "当前为顺序播放，点击切换为随机播放",
      shuffle: "当前为随机播放，点击切换为单曲循环",
      "repeat-one": "当前为单曲循环，点击切换为顺序播放",
    },
  },
  en: {
    playerLabel: "Music player",
    closePanel: "Close player panel",
    panelTitle: "Player and queue",
    panelDescription: "Choose a maimai version and play its tracks continuously.",
    openPlaylist: "Open queue and playlists",
    play: "Play",
    pause: "Pause",
    previous: "Previous track",
    next: "Next track",
    versionLabel: "Choose version",
    volume: "Volume",
    mute: "Mute",
    unmute: "Unmute",
    seek: "Playback position",
    loading: "Loading playlist…",
    loadError: "Could not load the playlist",
    retry: "Retry",
    noTracks: "This version has no playable tracks yet.",
    unknownArtist: "Unknown artist",
    pausedByOtherMedia: "Paused for chart preview",
    collapse: "Collapse player",
    expand: "Expand player",
    settings: {
      title: "Music player",
      description:
        "The global bottom-left music player with per-version playlists.",
      enable: "Show",
      disable: "Hide",
    },
    trackCount: (count) => `${count} tracks`,
    mode: {
      sequence: "Play in order",
      shuffle: "Shuffle",
      "repeat-one": "Repeat one",
    },
    modeHint: {
      sequence: "Playing in order. Switch to shuffle.",
      shuffle: "Shuffling. Switch to repeat one.",
      "repeat-one": "Repeating one track. Switch to play in order.",
    },
  },
  ja: {
    playerLabel: "音楽プレイヤー",
    closePanel: "パネルを閉じる",
    panelTitle: "プレイヤーとキュー",
    panelDescription: "maimai のバージョンを選び、収録曲を続けて再生します。",
    openPlaylist: "キューとマイリストを開く",
    play: "再生",
    pause: "一時停止",
    previous: "前の曲",
    next: "次の曲",
    versionLabel: "バージョンを選択",
    volume: "音量",
    mute: "ミュート",
    unmute: "ミュート解除",
    seek: "再生位置",
    loading: "プレイリストを読み込み中…",
    loadError: "プレイリストを読み込めませんでした",
    retry: "再試行",
    noTracks: "このバージョンには再生できる曲がありません。",
    unknownArtist: "アーティスト不明",
    pausedByOtherMedia: "譜面プレビューのため一時停止しました",
    collapse: "プレイヤーを折りたたむ",
    expand: "プレイヤーを展開する",
    settings: {
      title: "音楽プレイヤー",
      description:
        "左下のグローバル音楽プレイヤー。バージョン別プレイリストを連続再生します。",
      enable: "表示",
      disable: "非表示",
    },
    trackCount: (count) => `${count} 曲`,
    mode: {
      sequence: "順番に再生",
      shuffle: "シャッフル",
      "repeat-one": "1 曲リピート",
    },
    modeHint: {
      sequence: "順番に再生中。シャッフルへ切り替えます。",
      shuffle: "シャッフル中。1 曲リピートへ切り替えます。",
      "repeat-one": "1 曲リピート中。順番に再生へ切り替えます。",
    },
  },
  zht: {
    playerLabel: "音樂播放器",
    closePanel: "關閉播放器面板",
    panelTitle: "播放器與播放佇列",
    panelDescription: "選擇一個 maimai 版本，連續播放其中的曲目。",
    openPlaylist: "開啟播放佇列與播放清單",
    play: "播放",
    pause: "暫停",
    previous: "上一首",
    next: "下一首",
    versionLabel: "選擇版本",
    volume: "音量",
    mute: "靜音",
    unmute: "取消靜音",
    seek: "播放進度",
    loading: "正在載入播放清單…",
    loadError: "無法載入播放清單",
    retry: "重試",
    noTracks: "這個版本目前沒有可播放的曲目。",
    unknownArtist: "未知藝人",
    pausedByOtherMedia: "因譜面預覽而暫停",
    collapse: "收合播放器",
    expand: "展開播放器",
    settings: {
      title: "音樂播放器",
      description: "左下角的全站音樂播放器，可以依版本連續播放曲目。",
      enable: "顯示",
      disable: "隱藏",
    },
    trackCount: (count) => `${count} 首`,
    mode: {
      sequence: "依序播放",
      shuffle: "隨機播放",
      "repeat-one": "單曲循環",
    },
    modeHint: {
      sequence: "目前依序播放。點擊切換為隨機播放。",
      shuffle: "目前隨機播放。點擊切換為單曲循環。",
      "repeat-one": "目前單曲循環。點擊切換為依序播放。",
    },
  },
  id: {
    playerLabel: "Pemutar musik",
    closePanel: "Tutup panel pemutar",
    panelTitle: "Pemutar dan antrean",
    panelDescription: "Pilih versi maimai untuk memutar lagu dari versi itu secara berurutan.",
    openPlaylist: "Buka antrean dan daftar putar",
    play: "Putar",
    pause: "Jeda",
    previous: "Lagu sebelumnya",
    next: "Lagu berikutnya",
    versionLabel: "Pilih versi",
    volume: "Volume",
    mute: "Bisukan",
    unmute: "Aktifkan suara",
    seek: "Posisi pemutaran",
    loading: "Memuat daftar putar…",
    loadError: "Daftar putar tidak dapat dimuat",
    retry: "Coba lagi",
    noTracks: "Belum ada lagu yang bisa diputar dari versi ini.",
    unknownArtist: "Artis tidak diketahui",
    pausedByOtherMedia: "Dijeda saat pratinjau chart",
    collapse: "Ciutkan pemutar",
    expand: "Perluas pemutar",
    settings: {
      title: "Pemutar musik",
      description: "Pemutar musik di kiri bawah situs dengan daftar putar untuk setiap versi.",
      enable: "Tampilkan",
      disable: "Sembunyikan",
    },
    trackCount: (count) => `${count} lagu`,
    mode: {
      sequence: "Putar berurutan",
      shuffle: "Putar acak",
      "repeat-one": "Ulangi satu lagu",
    },
    modeHint: {
      sequence: "Sedang diputar berurutan. Klik untuk memutar secara acak.",
      shuffle: "Sedang diputar secara acak. Klik untuk mengulangi satu lagu.",
      "repeat-one": "Sedang mengulangi satu lagu. Klik untuk memutar berurutan.",
    },
  },
  vi: {
    playerLabel: "Trình phát nhạc",
    closePanel: "Đóng bảng phát nhạc",
    panelTitle: "Trình phát và hàng đợi",
    panelDescription: "Chọn một phiên bản maimai để phát liên tục các bài hát của phiên bản đó.",
    openPlaylist: "Mở hàng đợi và danh sách phát",
    play: "Phát",
    pause: "Tạm dừng",
    previous: "Bài trước",
    next: "Bài tiếp theo",
    versionLabel: "Chọn phiên bản",
    volume: "Âm lượng",
    mute: "Tắt tiếng",
    unmute: "Bật tiếng",
    seek: "Vị trí phát",
    loading: "Đang tải danh sách phát…",
    loadError: "Không thể tải danh sách phát",
    retry: "Thử lại",
    noTracks: "Phiên bản này chưa có bài hát nào phát được.",
    unknownArtist: "Không rõ nghệ sĩ",
    pausedByOtherMedia: "Đã tạm dừng để xem trước chart",
    collapse: "Thu gọn trình phát",
    expand: "Mở rộng trình phát",
    settings: {
      title: "Trình phát nhạc",
      description: "Trình phát nhạc ở góc dưới bên trái của trang, có danh sách phát theo từng phiên bản.",
      enable: "Hiện",
      disable: "Ẩn",
    },
    trackCount: (count) => `${count} bài`,
    mode: {
      sequence: "Phát theo thứ tự",
      shuffle: "Phát ngẫu nhiên",
      "repeat-one": "Lặp một bài",
    },
    modeHint: {
      sequence: "Đang phát theo thứ tự. Nhấn để phát ngẫu nhiên.",
      shuffle: "Đang phát ngẫu nhiên. Nhấn để lặp một bài.",
      "repeat-one": "Đang lặp một bài. Nhấn để phát theo thứ tự.",
    },
  },
  ko: {
    playerLabel: "음악 플레이어",
    closePanel: "플레이어 패널 닫기",
    panelTitle: "플레이어 및 재생 대기열",
    panelDescription: "maimai 버전을 선택하고 해당 버전의 수록곡을 연속으로 재생하세요.",
    openPlaylist: "재생 대기열 및 재생목록 열기",
    play: "재생",
    pause: "일시 정지",
    previous: "이전 곡",
    next: "다음 곡",
    versionLabel: "버전 선택",
    volume: "볼륨",
    mute: "음소거",
    unmute: "음소거 해제",
    seek: "재생 위치",
    loading: "재생목록을 불러오는 중…",
    loadError: "재생목록을 불러올 수 없습니다",
    retry: "다시 시도",
    noTracks: "이 버전에는 아직 재생할 수 있는 곡이 없습니다.",
    unknownArtist: "아티스트 정보 없음",
    pausedByOtherMedia: "채보 미리보기로 인해 일시 정지됨",
    collapse: "플레이어 접기",
    expand: "플레이어 펼치기",
    settings: {
      title: "음악 플레이어",
      description: "왼쪽 아래의 사이트 공통 음악 플레이어입니다. 버전별 재생목록을 들을 수 있습니다.",
      enable: "표시",
      disable: "숨기기",
    },
    trackCount: (count) => `${count}곡`,
    mode: {
      sequence: "순서대로 재생",
      shuffle: "무작위 재생",
      "repeat-one": "한 곡 반복",
    },
    modeHint: {
      sequence: "순서대로 재생 중입니다. 누르면 무작위 재생으로 바뀝니다.",
      shuffle: "무작위 재생 중입니다. 누르면 한 곡 반복으로 바뀝니다.",
      "repeat-one": "한 곡을 반복 재생 중입니다. 누르면 순서대로 재생합니다.",
    },
  },
  ms: {
    playerLabel: "Pemain muzik",
    closePanel: "Tutup panel pemain",
    panelTitle: "Pemain dan baris gilir",
    panelDescription: "Pilih versi maimai untuk memainkan lagu daripada versi itu secara berterusan.",
    openPlaylist: "Buka baris gilir dan senarai main",
    play: "Main",
    pause: "Jeda",
    previous: "Lagu sebelumnya",
    next: "Lagu seterusnya",
    versionLabel: "Pilih versi",
    volume: "Kelantangan",
    mute: "Senyapkan",
    unmute: "Hidupkan bunyi",
    seek: "Kedudukan main balik",
    loading: "Memuatkan senarai main…",
    loadError: "Senarai main tidak dapat dimuatkan",
    retry: "Cuba lagi",
    noTracks: "Versi ini belum mempunyai lagu yang boleh dimainkan.",
    unknownArtist: "Artis tidak diketahui",
    pausedByOtherMedia: "Dijeda untuk pratonton carta",
    collapse: "Kecilkan pemain",
    expand: "Kembangkan pemain",
    settings: {
      title: "Pemain muzik",
      description: "Pemain muzik di penjuru kiri bawah laman dengan senarai main mengikut versi.",
      enable: "Papar",
      disable: "Sembunyi",
    },
    trackCount: (count) => `${count} lagu`,
    mode: {
      sequence: "Main mengikut turutan",
      shuffle: "Main secara rawak",
      "repeat-one": "Ulang satu lagu",
    },
    modeHint: {
      sequence: "Sedang dimainkan mengikut turutan. Klik untuk memainkan secara rawak.",
      shuffle: "Sedang dimainkan secara rawak. Klik untuk mengulang satu lagu.",
      "repeat-one": "Sedang mengulang satu lagu. Klik untuk memainkan mengikut turutan.",
    },
  },
  fil: {
    playerLabel: "Music player",
    closePanel: "Isara ang panel ng player",
    panelTitle: "Player at pila ng kanta",
    panelDescription: "Pumili ng bersyon ng maimai para tuloy-tuloy na mapakinggan ang mga kanta nito.",
    openPlaylist: "Buksan ang pila ng kanta at mga playlist",
    play: "I-play",
    pause: "I-pause",
    previous: "Nakaraang kanta",
    next: "Susunod na kanta",
    versionLabel: "Pumili ng bersyon",
    volume: "Volume",
    mute: "I-mute",
    unmute: "Ibalik ang tunog",
    seek: "Posisyon ng playback",
    loading: "Nilo-load ang playlist…",
    loadError: "Hindi ma-load ang playlist",
    retry: "Subukan ulit",
    noTracks: "Wala pang kantang puwedeng i-play sa bersyong ito.",
    unknownArtist: "Hindi kilalang artist",
    pausedByOtherMedia: "Naka-pause habang may chart preview",
    collapse: "Paliitin ang player",
    expand: "Palakihin ang player",
    settings: {
      title: "Music player",
      description: "Ang music player sa ibabang kaliwang sulok ng site, na may playlist para sa bawat bersyon.",
      enable: "Ipakita",
      disable: "Itago",
    },
    trackCount: (count) => `${count} kanta`,
    mode: {
      sequence: "I-play nang sunod-sunod",
      shuffle: "I-shuffle",
      "repeat-one": "Ulitin ang isang kanta",
    },
    modeHint: {
      sequence: "Sunod-sunod ang playback. Pindutin para i-shuffle.",
      shuffle: "Naka-shuffle. Pindutin para ulitin ang isang kanta.",
      "repeat-one": "Inuulit ang isang kanta. Pindutin para mag-play nang sunod-sunod.",
    },
  },
};

export function getMusicPlayerCopy(locale: Locale): MusicPlayerCopy {
  return copies[locale];
}
