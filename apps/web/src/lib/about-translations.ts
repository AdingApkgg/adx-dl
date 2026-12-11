import {
  QQ_COMMUNITY,
  SITE_REPOSITORY as SOURCE_REPOSITORY,
  TELEGRAM_COMMUNITY,
} from "@/lib/community-links";
import type { ContentSection } from "@/lib/content-sections";
import { ASTRODX_APP_REPOSITORY } from "@/lib/friend-links";

export const SISTER_SITE_VNS = "https://gal.saop.cc/";
const LXNS_NETWORK_URL = "https://maimai.lxns.net/";
const YUZUCHAN_ALIAS_URL = "https://github.com/Yuri-YuzuChaN/nonebot-plugin-maimaidx";

type LinkCopy = { label: string; note: string };

type AboutCopy = {
  site: { heading: string; intro: string; maintenance: string };
  contact: { heading: string; intro: string; qq: LinkCopy; telegram: LinkCopy; issuesNote: string };
  tech: { heading: string; stack: string; sourceNote: string; licenseNote: string };
  credits: { heading: string; astroDxNote: string; lxnsNote: string; yuzuChanNote: string; thanks: string; ai: string };
  sisterSites: { heading: string; vns: LinkCopy };
  disclaimer: { heading: string; text: string };
};

function defineAbout(copy: AboutCopy): ContentSection[] {
  const { site, contact, tech, credits, sisterSites, disclaimer } = copy;
  return [
    {
      id: "site",
      heading: site.heading,
      blocks: [
        { type: "p", text: site.intro },
        { type: "p", text: site.maintenance },
      ],
    },
    {
      id: "contact",
      heading: contact.heading,
      blocks: [
        { type: "p", text: contact.intro },
        {
          type: "links",
          items: [
            { ...contact.qq, url: QQ_COMMUNITY },
            { ...contact.telegram, url: TELEGRAM_COMMUNITY },
            { label: "GitHub Issues", url: `${SOURCE_REPOSITORY}/issues`, note: contact.issuesNote },
          ],
        },
      ],
    },
    {
      id: "tech",
      heading: tech.heading,
      blocks: [
        { type: "p", text: tech.stack },
        {
          type: "links",
          items: [
            { label: "AdingApkgg/adx-dl", url: SOURCE_REPOSITORY, note: tech.sourceNote },
            { label: "MIT License", url: `${SOURCE_REPOSITORY}/blob/main/LICENSE`, note: tech.licenseNote },
          ],
        },
      ],
    },
    {
      id: "credits",
      heading: credits.heading,
      blocks: [
        {
          type: "links",
          items: [
            { label: "AstroDX", url: ASTRODX_APP_REPOSITORY, note: credits.astroDxNote },
            { label: "Lxns Network", url: LXNS_NETWORK_URL, note: credits.lxnsNote },
            { label: "YuzuChaN", url: YUZUCHAN_ALIAS_URL, note: credits.yuzuChanNote },
          ],
        },
        { type: "p", text: credits.thanks },
        { type: "p", text: credits.ai },
      ],
    },
    {
      id: "sister-sites",
      heading: sisterSites.heading,
      blocks: [{ type: "links", items: [{ ...sisterSites.vns, url: SISTER_SITE_VNS }] }],
    },
    {
      id: "disclaimer",
      heading: disclaimer.heading,
      blocks: [{ type: "p", text: disclaimer.text }],
    },
  ];
}

export const aboutTranslations = {
  zht: defineAbout({
    site: {
      heading: "關於本站",
      intro: "「ADX 譜面資源」是非官方的 AstroDX 譜面資料站。本站依遠端 AstroDX 目錄建立索引，收錄許多 maimai 風格譜面，提供曲目中繼資料、封面、難度定數、別名搜尋、線上譜面預覽與一鍵下載。",
      maintenance: "站長會以最低成本維護本站，讓網站能長期穩定運作。譜面目錄會隨上游資料持續更新。",
    },
    contact: {
      heading: "聯絡方式",
      intro: "無論是回報問題、投稿譜面，還是單純想聊聊，都歡迎透過下列管道聯絡我們：",
      qq: { label: "QQ 群組", note: "中國大陸玩家的主要交流群組" },
      telegram: { label: "Telegram 群組", note: "各地玩家交流與網站消息" },
      issuesNote: "錯誤回報與功能建議",
    },
    tech: {
      heading: "開放原始碼與技術",
      stack: "本站採開放原始碼，以 Next.js 靜態匯出建置，託管於 GitHub Pages。封面等媒體資源由 Cloudflare R2 提供，留言系統使用自行架設的 Artalk，並支援透過 PWA 離線瀏覽。",
      sourceNote: "本站的原始碼儲存庫",
      licenseNote: "本站原始碼採用 MIT 授權條款（© 2026 Asuna）",
    },
    credits: {
      heading: "致謝",
      astroDxNote: "由社群開發的 maimai 風格模擬器",
      lxnsNote: "譜面預覽引擎與別名資料",
      yuzuChanNote: "別名資料來源之一",
      thanks: "也感謝每一位譜面作者和社群貢獻者。這份目錄因為有你們才得以存在。",
      ai: "本專案由 Claude 與 GPT 共同開發。所有內容皆由人工智慧生成。",
    },
    sisterSites: {
      heading: "姊妹網站",
      vns: { label: "VNS 視覺小說資料站", note: "由同一位站長維護的 Galgame 資料站" },
    },
    disclaimer: {
      heading: "免責聲明",
      text: "本站是由愛好者維護的非官方資料站，與 SEGA 或 AstroDX 開發團隊均無隸屬關係。AstroDX 與 maimai 的相關權利歸各自的權利人所有。譜面和媒體資源來自社群，如有權利相關問題，請透過上方管道聯絡我們。",
    },
  }),
  id: defineAbout({
    site: {
      heading: "Tentang Situs Ini",
      intro: "Arsip Chart ADX adalah arsip chart AstroDX tidak resmi. Kami mengindeks direktori AstroDX jarak jauh dan menyediakan koleksi besar chart bergaya maimai, lengkap dengan metadata lagu, gambar sampul, konstanta tingkat kesulitan, pencarian berdasarkan alias, pratinjau chart di browser, dan unduhan sekali klik.",
      maintenance: "Pengelola menjaga biaya operasional serendah mungkin agar situs ini tetap stabil dan bisa bertahan lama. Katalog terus diperbarui mengikuti perubahan pada direktori sumber.",
    },
    contact: {
      heading: "Kontak",
      intro: "Ingin melaporkan masalah, mengirim atau merekomendasikan chart, atau sekadar mengobrol? Hubungi kami lewat saluran berikut:",
      qq: { label: "Grup QQ", note: "grup utama pemain di Tiongkok" },
      telegram: { label: "Grup Telegram", note: "pemain internasional dan kabar situs" },
      issuesNote: "laporan bug dan usulan fitur",
    },
    tech: {
      heading: "Sumber Terbuka dan Teknologi",
      stack: "Situs ini bersumber terbuka. Situs dibuat dengan ekspor statis Next.js dan dihosting di GitHub Pages. Gambar sampul dan media lain disajikan melalui Cloudflare R2. Sistem komentar memakai Artalk yang dihosting sendiri, dan PWA mendukung akses luring.",
      sourceNote: "repositori kode sumber situs ini",
      licenseNote: "kode sumber situs ini menggunakan lisensi MIT (© 2026 Asuna)",
    },
    credits: {
      heading: "Ucapan Terima Kasih",
      astroDxNote: "simulator bergaya maimai yang dikembangkan oleh komunitas",
      lxnsNote: "mesin pratinjau chart dan data alias",
      yuzuChanNote: "salah satu sumber data alias",
      thanks: "Terima kasih juga kepada semua pembuat chart dan kontributor komunitas. Katalog ini ada berkat kalian.",
      ai: "Proyek ini dikembangkan bersama oleh Claude dan GPT. Semua konten dihasilkan oleh AI.",
    },
    sisterSites: {
      heading: "Situs Terkait",
      vns: { label: "VNS", note: "arsip novel visual yang dirawat oleh pengelola yang sama" },
    },
    disclaimer: {
      heading: "Penafian",
      text: "Ini arsip tidak resmi yang dikelola penggemar dan tidak berafiliasi dengan SEGA ataupun tim pengembang AstroDX. Semua hak atas AstroDX dan maimai dimiliki oleh pemegang hak masing-masing. Chart dan media berasal dari komunitas. Jika ada persoalan terkait hak, hubungi kami melalui saluran di atas.",
    },
  }),
  vi: defineAbout({
    site: {
      heading: "Giới thiệu trang web",
      intro: "Kho chart ADX là kho chart AstroDX không chính thức. Trang lập chỉ mục từ một thư mục AstroDX trên máy chủ từ xa, tập hợp nhiều chart theo phong cách maimai và cung cấp thông tin bài hát, ảnh bìa, hằng số độ khó, tìm kiếm theo tên gọi khác, xem trước chart ngay trong trình duyệt và tải xuống chỉ với một lần nhấp.",
      maintenance: "Người quản trị duy trì trang với chi phí tối thiểu để trang hoạt động ổn định và lâu dài. Danh mục chart được cập nhật liên tục theo dữ liệu nguồn.",
    },
    contact: {
      heading: "Liên hệ",
      intro: "Để báo lỗi, gửi hoặc giới thiệu chart, hay chỉ đơn giản là trò chuyện, bạn có thể liên hệ qua các kênh sau:",
      qq: { label: "Nhóm QQ", note: "nhóm chính của người chơi tại Trung Quốc" },
      telegram: { label: "Nhóm Telegram", note: "người chơi quốc tế và tin tức của trang" },
      issuesNote: "báo lỗi và đề xuất tính năng",
    },
    tech: {
      heading: "Mã nguồn mở và công nghệ",
      stack: "Trang web dùng mã nguồn mở, được tạo bằng tính năng xuất tĩnh của Next.js và lưu trữ trên GitHub Pages. Ảnh bìa và các tệp đa phương tiện khác được phân phối qua Cloudflare R2. Bình luận do Artalk tự lưu trữ cung cấp, và PWA hỗ trợ truy cập ngoại tuyến.",
      sourceNote: "kho mã nguồn của trang này",
      licenseNote: "mã nguồn của trang được phát hành theo giấy phép MIT (© 2026 Asuna)",
    },
    credits: {
      heading: "Lời cảm ơn",
      astroDxNote: "trình mô phỏng theo phong cách maimai do cộng đồng phát triển",
      lxnsNote: "công cụ xem trước chart và dữ liệu tên gọi khác",
      yuzuChanNote: "một trong những nguồn dữ liệu tên gọi khác",
      thanks: "Cảm ơn tất cả những người tạo chart và đóng góp cho cộng đồng. Danh mục này có được là nhờ các bạn.",
      ai: "Dự án do Claude và GPT cùng phát triển. Toàn bộ nội dung do AI tạo ra.",
    },
    sisterSites: {
      heading: "Trang web cùng quản trị",
      vns: { label: "VNS", note: "kho visual novel do cùng người quản trị duy trì" },
    },
    disclaimer: {
      heading: "Tuyên bố miễn trừ trách nhiệm",
      text: "Đây là kho tư liệu không chính thức do người hâm mộ duy trì, không liên kết với SEGA hay nhóm phát triển AstroDX. Mọi quyền liên quan đến AstroDX và maimai thuộc về các chủ sở hữu tương ứng. Chart và nội dung đa phương tiện đến từ cộng đồng. Nếu có vấn đề về quyền, vui lòng liên hệ qua các kênh ở trên.",
    },
  }),
  ko: defineAbout({
    site: {
      heading: "사이트 소개",
      intro: "ADX 채보 아카이브는 비공식 AstroDX 채보 자료실입니다. 원격 AstroDX 디렉터리를 색인해 다양한 maimai 스타일의 채보를 모으고, 곡 메타데이터, 커버 이미지, 채보 정수, 별칭 검색, 브라우저에서 보는 채보 미리보기, 원클릭 다운로드를 제공합니다.",
      maintenance: "운영자는 비용을 최소화해 이 사이트를 오래 안정적으로 운영하고자 합니다. 채보 목록은 원본 디렉터리의 데이터가 바뀔 때마다 계속 갱신됩니다.",
    },
    contact: {
      heading: "연락처",
      intro: "오류를 신고하거나 채보를 제보·추천하고 싶을 때, 또는 가볍게 이야기를 나누고 싶을 때 아래 채널로 연락해 주세요.",
      qq: { label: "QQ 그룹", note: "중국 플레이어를 위한 주요 그룹" },
      telegram: { label: "Telegram 그룹", note: "해외 플레이어 교류 및 사이트 소식" },
      issuesNote: "버그 신고 및 기능 제안",
    },
    tech: {
      heading: "오픈 소스와 기술",
      stack: "이 사이트는 오픈 소스입니다. Next.js의 정적 내보내기로 빌드해 GitHub Pages에서 호스팅합니다. 커버 이미지 등 미디어는 Cloudflare R2에서 제공하고, 댓글은 자체 호스팅한 Artalk를 사용합니다. PWA로 오프라인 접근도 지원합니다.",
      sourceNote: "이 사이트의 소스 코드 저장소",
      licenseNote: "이 사이트의 소스 코드는 MIT 라이선스로 공개됩니다(© 2026 Asuna)",
    },
    credits: {
      heading: "도움을 주신 분들",
      astroDxNote: "커뮤니티에서 개발한 maimai 스타일의 시뮬레이터",
      lxnsNote: "채보 미리보기 엔진과 별칭 데이터",
      yuzuChanNote: "별칭 데이터 출처 중 하나",
      thanks: "모든 채보 제작자와 커뮤니티 기여자에게도 감사드립니다. 여러분 덕분에 이 목록을 만들 수 있었습니다.",
      ai: "이 프로젝트는 Claude와 GPT가 공동 개발했습니다. 모든 콘텐츠는 AI가 생성했습니다.",
    },
    sisterSites: {
      heading: "자매 사이트",
      vns: { label: "VNS", note: "같은 운영자가 관리하는 비주얼 노벨 아카이브" },
    },
    disclaimer: {
      heading: "면책 조항",
      text: "이 사이트는 팬이 운영하는 비공식 아카이브로, SEGA 및 AstroDX 개발팀과 아무런 제휴 관계가 없습니다. AstroDX와 maimai에 관한 권리는 각 권리자에게 있습니다. 채보와 미디어는 커뮤니티에서 제공한 자료입니다. 권리 관련 문의는 위 연락처를 이용해 주세요.",
    },
  }),
  ms: defineAbout({
    site: {
      heading: "Tentang Laman Ini",
      intro: "Arkib Carta ADX ialah arkib carta AstroDX tidak rasmi. Laman ini mengindeks direktori AstroDX pada pelayan jauh dan menyediakan banyak carta gaya maimai, berserta metadata lagu, imej kulit, pemalar kesukaran, carian mengikut nama lain, pratonton carta dalam pelayar dan muat turun satu klik.",
      maintenance: "Pengendali mengekalkan kos serendah mungkin supaya laman ini dapat beroperasi dengan stabil untuk jangka masa panjang. Katalog sentiasa dikemas kini mengikut perubahan pada direktori sumber.",
    },
    contact: {
      heading: "Hubungi Kami",
      intro: "Untuk melaporkan masalah, menghantar atau mencadangkan carta, atau sekadar bersembang, hubungi kami melalui saluran berikut:",
      qq: { label: "Kumpulan QQ", note: "kumpulan utama pemain di China" },
      telegram: { label: "Kumpulan Telegram", note: "pemain antarabangsa dan berita laman" },
      issuesNote: "laporan pepijat dan cadangan ciri",
    },
    tech: {
      heading: "Sumber Terbuka dan Teknologi",
      stack: "Laman ini bersumber terbuka. Laman dibina menerusi eksport statik Next.js dan dihoskan pada GitHub Pages. Imej kulit dan media lain disampaikan melalui Cloudflare R2. Sistem komen menggunakan Artalk yang dihoskan sendiri, dan PWA menyokong capaian luar talian.",
      sourceNote: "repositori kod sumber laman ini",
      licenseNote: "kod sumber laman ini dikeluarkan di bawah lesen MIT (© 2026 Asuna)",
    },
    credits: {
      heading: "Penghargaan",
      astroDxNote: "simulator gaya maimai yang dibangunkan oleh komuniti",
      lxnsNote: "enjin pratonton carta dan data nama lain",
      yuzuChanNote: "salah satu sumber data nama lain",
      thanks: "Terima kasih juga kepada setiap pencipta carta dan penyumbang komuniti. Katalog ini wujud berkat sumbangan anda semua.",
      ai: "Projek ini dibangunkan bersama oleh Claude dan GPT. Semua kandungan dijana oleh AI.",
    },
    sisterSites: {
      heading: "Laman Berkaitan",
      vns: { label: "VNS", note: "arkib novel visual yang diselenggara oleh pengendali yang sama" },
    },
    disclaimer: {
      heading: "Penafian",
      text: "Ini ialah arkib tidak rasmi yang diselenggara oleh peminat dan tidak bergabung dengan SEGA atau pasukan pembangun AstroDX. Semua hak berkaitan AstroDX dan maimai dimiliki oleh pemegang hak masing-masing. Carta dan media berasal daripada komuniti. Jika ada isu berkaitan hak, sila hubungi kami melalui saluran di atas.",
    },
  }),
  fil: defineAbout({
    site: {
      heading: "Tungkol sa Site na Ito",
      intro: "Ang ADX Chart Archive ay isang hindi opisyal na koleksiyon ng mga chart para sa AstroDX. Ini-index nito ang isang AstroDX directory sa malayong server para magbigay ng malaking koleksiyon ng mga chart na istilong maimai. Kasama rito ang metadata ng bawat kanta, cover art, mga constant ng kahirapan, paghahanap gamit ang ibang pangalan ng kanta, preview ng chart sa browser, at pag-download sa isang click.",
      maintenance: "Pinananatiling mababa ang gastos sa pagpapatakbo para manatiling maaasahan ang site at magtagal ito. Patuloy na ina-update ang katalogo kasabay ng pinagkukunan nitong directory.",
    },
    contact: {
      heading: "Makipag-ugnayan",
      intro: "Kung may problema kang gustong iulat, chart na gustong isumite o irekomenda, o gusto mo lang makipagkuwentuhan, narito kami sa mga channel na ito:",
      qq: { label: "Grupo sa QQ", note: "pangunahing grupo ng mga manlalaro sa Tsina" },
      telegram: { label: "Grupo sa Telegram", note: "mga manlalaro sa iba't ibang bansa at balita sa site" },
      issuesNote: "pag-uulat ng mga bug at pagmumungkahi ng mga feature",
    },
    tech: {
      heading: "Open Source at Teknolohiya",
      stack: "Open source ang site na ito. Ginawa ito gamit ang static export ng Next.js at naka-host sa GitHub Pages. Sa Cloudflare R2 nanggagaling ang cover art at iba pang media. May sarili itong Artalk server para sa mga komento, at puwedeng gamitin nang offline sa pamamagitan ng PWA.",
      sourceNote: "repository ng source code ng site na ito",
      licenseNote: "inilabas ang source code ng site sa ilalim ng lisensiyang MIT (© 2026 Asuna)",
    },
    credits: {
      heading: "Mga Pagkilala",
      astroDxNote: "simulator na istilong maimai na binuo ng komunidad",
      lxnsNote: "engine para sa preview ng chart at data ng mga alternatibong pangalan",
      yuzuChanNote: "isa sa mga pinagkukunan ng data ng mga alternatibong pangalan",
      thanks: "Salamat din sa bawat gumawa ng chart at nag-ambag sa komunidad. Kung wala kayo, wala rin ang katalogong ito.",
      ai: "Magkasamang binuo nina Claude at GPT ang proyektong ito. AI ang bumuo ng lahat ng nilalaman.",
    },
    sisterSites: {
      heading: "Mga Kaugnay na Site",
      vns: { label: "VNS", note: "archive ng mga visual novel na pinapanatili ng parehong tagapangasiwa" },
    },
    disclaimer: {
      heading: "Paunawa",
      text: "Hindi opisyal ang archive na ito at pinapanatili ito ng mga tagahanga. Hindi ito kaakibat ng SEGA o ng AstroDX development team. Ang lahat ng karapatan sa AstroDX at maimai ay pag-aari ng kani-kanilang may-ari. Mula sa komunidad ang mga chart at media. Kung may usapin tungkol sa mga karapatan, makipag-ugnayan gamit ang mga channel sa itaas.",
    },
  }),
};
