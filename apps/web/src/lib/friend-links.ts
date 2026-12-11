import content from "@content/friend-links.json";

import {
  localizeLinkText,
  type DescribedLinkTranslation,
  type LocalizedLinkText,
} from "@/lib/site-link-localization";

export type FriendLink = {
  /**
   * Localized site name. Half of these sites only have a Chinese name in the
   * wild, but the card's accessible name and the /links ItemList JSON-LD are
   * both built from this string — leaving it monolingual meant an English or
   * Japanese reader got a title they could not read, in the markup as well as
   * on screen. A romanized/translated form is used where no official one exists.
   */
  name: LocalizedLinkText;
  url: string;
  description: LocalizedLinkText;
};

// Display-friendly hostname for external-link cards (/links, /community, /donate).
export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

// The AstroDX source repository — linked from the about and community-links
// surfaces. User-facing "Get AstroDX" actions route through the Wiki instead.
export const ASTRODX_APP_REPOSITORY = "https://github.com/2394425147/astrodx";

const translations: Partial<Record<string, DescribedLinkTranslation>> = {
  [ASTRODX_APP_REPOSITORY]: {
    name: "en",
    description: {
      zht: "AstroDX 模擬器的開放原始碼儲存庫，可在這裡下載最新版。",
      id: "Repositori sumber terbuka simulator AstroDX. Unduh versi terbaru di sini.",
      vi: "Kho mã nguồn mở của trình mô phỏng AstroDX. Tải bản mới nhất tại đây.",
      ko: "AstroDX 시뮬레이터의 오픈 소스 저장소입니다. 최신 버전을 여기에서 다운로드하세요.",
      ms: "Repositori sumber terbuka simulator AstroDX. Muat turun versi terkini di sini.",
      fil: "Open-source na repository ng AstroDX simulator. Dito mada-download ang pinakabagong bersyon.",
    },
  },
  "https://download.awmc.cc/": {
    name: {
      zht: "AWMC 下載站",
      id: "Unduhan AWMC",
      vi: "Trang tải xuống AWMC",
      ko: "AWMC 다운로드",
      ms: "Muat turun AWMC",
      fil: "Mga download ng AWMC",
    },
    description: {
      zht: "AWMC 社群的譜面與資源下載站。",
      id: "Unduhan chart dan sumber daya dari komunitas AWMC.",
      vi: "Tải chart và tài nguyên từ cộng đồng AWMC.",
      ko: "AWMC 커뮤니티에서 제공하는 채보와 자료를 다운로드할 수 있습니다.",
      ms: "Muat turun carta dan sumber daripada komuniti AWMC.",
      fil: "Mga chart at iba pang resource na mada-download mula sa komunidad ng AWMC.",
    },
  },
  "https://dw.moant.cn:34225/onecat/#/official": {
    name: {
      zht: "OneCat 下載站",
      id: "Unduhan OneCat",
      vi: "Trang tải xuống OneCat",
      ko: "OneCat 다운로드",
      ms: "Muat turun OneCat",
      fil: "Mga download ng OneCat",
    },
    description: {
      zht: "OneCat 的 ADX 譜面下載站。",
      id: "Situs OneCat untuk mengunduh chart ADX.",
      vi: "Trang tải chart ADX của OneCat.",
      ko: "OneCat의 ADX 채보 다운로드 사이트입니다.",
      ms: "Laman OneCat untuk memuat turun carta ADX.",
      fil: "Site ng OneCat para sa pag-download ng mga ADX chart.",
    },
  },
  "https://simaihub.dev/": {
    name: "en",
    description: {
      zht: "新一代 maimai 譜面下載工具。",
      id: "Cara baru untuk mengunduh chart maimai.",
      vi: "Công cụ thế hệ mới để tải chart maimai.",
      ko: "차세대 maimai 채보 다운로드 도구입니다.",
      ms: "Alat generasi baharu untuk memuat turun carta maimai.",
      fil: "Bagong henerasyon ng tool para mag-download ng mga maimai chart.",
    },
  },
  "https://adx.talobot.top/": {
    name: {
      zht: "溯洌的 AstroDX 譜面下載站",
      id: "Unduhan chart AstroDX dari Sulie",
      vi: "Trang tải chart AstroDX của Sulie",
      ko: "Sulie의 AstroDX 채보 다운로드",
      ms: "Muat turun carta AstroDX daripada Sulie",
      fil: "Mga AstroDX chart ni Sulie",
    },
    description: {
      zht: "可用標題或別名模糊搜尋 AstroDX 譜面，並提供 Maichart 轉換工具。",
      id: "Situs unduhan chart AstroDX dengan pencarian judul dan alias tanpa harus sama persis, serta konverter Maichart.",
      vi: "Trang tải chart AstroDX hỗ trợ tìm theo tiêu đề hoặc tên khác gần đúng, kèm công cụ chuyển đổi Maichart.",
      ko: "제목이나 별칭으로 유사 검색할 수 있는 AstroDX 채보 다운로드 사이트입니다. Maichart 변환기도 제공합니다.",
      ms: "Laman muat turun carta AstroDX dengan carian padanan hampir bagi tajuk dan alias, serta alat penukar Maichart.",
      fil: "Dito puwedeng mag-download ng AstroDX chart, maghanap ng pamagat o alias kahit hindi eksakto, at gumamit ng Maichart converter.",
    },
  },
  "https://github.com/I21b/Maicharts-in-Zip": {
    name: "en",
    description: {
      zht: "以 Simai 格式按版本打包的 maimai 譜面合集，透過 GitHub Releases 發布。",
      id: "Kumpulan chart maimai berformat Simai, dikemas per versi dan diterbitkan lewat GitHub Releases.",
      vi: "Bộ chart maimai định dạng Simai được đóng gói theo phiên bản và phát hành qua GitHub Releases.",
      ko: "Simai 형식의 maimai 채보를 버전별로 묶어 GitHub Releases에 공개합니다.",
      ms: "Koleksi carta maimai dalam format Simai, dihimpunkan mengikut versi dan diterbitkan melalui GitHub Releases.",
      fil: "Koleksiyon ng mga maimai chart na nasa Simai format, nakapangkat ayon sa bersyon at inilalabas sa GitHub Releases.",
    },
  },
  "https://awmc.cc/": {
    name: "en",
    description: {
      zht: "maimai DX 非官方社群論壇，可和其他玩家交流、分享資源。",
      id: "Forum komunitas tidak resmi maimai DX untuk mengobrol dan berbagi sumber daya.",
      vi: "Diễn đàn không chính thức để người chơi maimai DX trò chuyện và chia sẻ tài nguyên.",
      ko: "플레이어끼리 이야기하고 자료를 공유하는 maimai DX 비공식 커뮤니티 포럼입니다.",
      ms: "Forum komuniti maimai DX tidak rasmi untuk berbual dan berkongsi sumber.",
      fil: "Hindi opisyal na forum ng maimai DX para makipag-usap at magbahagi ng mga resource.",
    },
  },
  "https://yusizhe.top/": {
    name: {
      zht: "哲零網路",
      id: "Zheling Network",
      vi: "Zheling Network",
      ko: "Zheling Network",
      ms: "Zheling Network",
      fil: "Zheling Network",
    },
    description: {
      zht: "哲零網路是一間小型獨立工作室。",
      id: "Zheling Network adalah studio independen kecil.",
      vi: "Zheling Network là một studio độc lập nhỏ.",
      ko: "Zheling Network는 소규모 독립 스튜디오입니다.",
      ms: "Zheling Network ialah sebuah studio bebas kecil.",
      fil: "Ang Zheling Network ay isang maliit na independent studio.",
    },
  },
  "https://majdata.net/": {
    name: "en",
    description: {
      zht: "分享 maimai 自製譜面的平台，支援上傳、下載、排行榜與社群交流。",
      id: "Platform berbagi chart maimai buatan penggemar, dengan unggahan, unduhan, dan papan peringkat.",
      vi: "Nền tảng chia sẻ chart maimai do người hâm mộ làm, hỗ trợ đăng tải, tải xuống và bảng xếp hạng.",
      ko: "팬이 만든 maimai 채보를 공유하는 플랫폼입니다. 업로드, 다운로드, 순위표를 지원합니다.",
      ms: "Platform perkongsian carta maimai buatan peminat dengan fungsi muat naik, muat turun dan papan kedudukan.",
      fil: "Platform para magbahagi, mag-upload at mag-download ng mga maimai chart na gawa ng fans, na may leaderboard din.",
    },
  },
  "https://maimai.diving-fish.com/": {
    name: {
      zht: "舞萌 DX 查分工具",
      id: "Pelacak skor Diving-Fish",
      vi: "Tra cứu điểm Diving-Fish",
      ko: "Diving-Fish 점수 조회",
      ms: "Penyemak skor Diving-Fish",
      fil: "Talaan ng score ng Diving-Fish",
    },
    description: {
      zht: "Diving-Fish 的舞萌 DX／中二節奏查分工具，可記錄及查詢成績。",
      id: "Alat Diving-Fish untuk mencatat dan melihat skor maimai DX dan CHUNITHM.",
      vi: "Công cụ Diving-Fish để lưu và tra cứu điểm maimai DX và CHUNITHM.",
      ko: "maimai DX와 CHUNITHM 점수를 기록하고 조회하는 Diving-Fish 도구입니다.",
      ms: "Alat Diving-Fish untuk merekod dan menyemak skor maimai DX dan CHUNITHM.",
      fil: "Tool ng Diving-Fish para itala at tingnan ang mga score sa maimai DX at CHUNITHM.",
    },
  },
  "https://maimai.lxns.net/": {
    name: {
      zht: "落雪查分工具",
      id: "Pelacak skor Lxns",
      vi: "Tra cứu điểm Lxns",
      ko: "Lxns 점수 조회",
      ms: "Penyemak skor Lxns",
      fil: "Talaan ng score ng Lxns",
    },
    description: {
      zht: "落雪（Lxns）的中國服舞萌 DX／中二節奏查分工具，並提供開放 API。",
      id: "Alat Lxns untuk mengecek skor maimai DX dan CHUNITHM versi Tiongkok, dengan API terbuka.",
      vi: "Công cụ Lxns để tra cứu điểm maimai DX và CHUNITHM bản Trung Quốc, có API mở.",
      ko: "중국판 maimai DX와 CHUNITHM 점수를 조회하는 Lxns 도구입니다. 공개 API도 제공합니다.",
      ms: "Alat Lxns untuk menyemak skor maimai DX dan CHUNITHM versi China, dengan API terbuka.",
      fil: "Tool ng Lxns para tingnan ang mga score sa China version ng maimai DX at CHUNITHM, na may bukas na API.",
    },
  },
  "https://maiviewer.net/": {
    name: "en",
    description: {
      zht: "maimai 譜面線上預覽工具，可直接在瀏覽器查看。",
      id: "Pratinjau chart maimai langsung di peramban.",
      vi: "Xem trước chart maimai ngay trong trình duyệt.",
      ko: "브라우저에서 maimai 채보를 미리 볼 수 있는 도구입니다.",
      ms: "Pratonton carta maimai terus dalam pelayar.",
      fil: "I-preview ang mga maimai chart mismo sa browser.",
    },
  },
};

// Curated maimai / AstroDX community sites and tools. External and unaffiliated;
// rendered on /links and surfaced in the sitemap. Order follows editorial intent.
export const friendLinks: FriendLink[] = content.links.map((link) => {
  const translation = translations[link.url];
  return {
    ...link,
    name: localizeLinkText(link.name, translation?.name),
    description: localizeLinkText(link.description, translation?.description),
  };
});
