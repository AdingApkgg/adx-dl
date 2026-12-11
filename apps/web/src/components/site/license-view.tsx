import { ArrowUpRightIcon } from "lucide-react";

import { Reveal, RevealGroup, RevealItem } from "@astrodx/ui/motion";
import { contactChannels } from "@/lib/community-links";
import type { Locale } from "@/lib/i18n";

// Transform-only cascade: legal text must stay readable pre-hydration, so the
// sections never get an opacity-hidden state — they only settle upward.
const sectionRiseVariants = {
  hidden: { y: 14 },
  visible: { y: 0 },
};

type LicenseSection = {
  title: string;
  body: string;
  /**
   * Destinations the section's text tells the reader to use. The usage-boundary
   * section asks rights holders to "contact the maintainer" — without these it
   * named no way to actually do that, which is the one thing a takedown or
   * attribution request needs to be able to find on this page.
   */
  links?: { label: string; url: string }[];
};

const contactLinks = (locale: Locale) =>
  contactChannels.map((channel) => ({ label: channel.name[locale], url: channel.url }));

export type LicenseCopy = {
  title: string;
  description: string;
  intro: string;
  sections: LicenseSection[];
  credit: {
    title: string;
    body: string;
    /** Labels for the copy-paste snippets; the snippets themselves are shared. */
    labels: { plain: string; markdown: string; html: string };
  };
};

const SITE_URL = "https://adxdls.saop.cc";
const SITE_LABEL = "INOTE 谱面资源";
const CREDIT_SNIPPETS = {
  plain: `${SITE_LABEL} — ${SITE_URL}`,
  markdown: `[${SITE_LABEL}](${SITE_URL})`,
  html: `<a href="${SITE_URL}">${SITE_LABEL}</a>`,
} as const;

// Deed suffixes are external identifiers, not site route locales. Use the
// English deed when we don't have an established localized destination.
const LICENSE_DEED = {
  zh: ["zh-hans", "zh-Hans"],
  en: ["en", "en"],
  ja: ["ja", "ja"],
  zht: ["zh-hant", "zh-Hant"],
  id: ["id", "id"],
  vi: ["vi", "vi"],
  ko: ["ko", "ko"],
  ms: ["en", "en"],
  fil: ["en", "en"],
} as const satisfies Record<Locale, readonly [suffix: string, lang: string]>;

const copy: Record<Locale, LicenseCopy> = {
  zh: {
    title: "许可、来源与使用说明",
    description: "关于 INOTE 谱面资源目录索引、下载文件与相关权利归属的说明。",
    intro:
      "INOTE 谱面资源是非官方 AstroDX 谱面索引与下载入口。本站整理远端目录中的公开元数据、封面、谱面文件与媒体链接，方便玩家搜索、预览和导入 AstroDX。",
    sections: [
      {
        title: "数据许可（CC BY 4.0）",
        body:
          "本站整理的目录数据与站点文案（曲目元数据、别名、难度、/llms.txt、/llms-full.txt、/feed.xml 等）以 CC BY 4.0 发布：可自由取用、二次分发、修改和商用，唯一条件是署名「INOTE 谱面资源」并保留本站链接。自动化程序、AI 模型或下游服务在复用、摘要或据此作答时同样适用——请让署名和链接跟着数据一起走。",
      },
      {
        title: "目录索引",
        body:
          "本站展示的曲名、曲师、版本、分类、难度、BPM、别名与资源状态来自构建期对远端 AstroDX 谱面目录的扫描与 maidata 解析，并会随远端目录更新。",
      },
      {
        title: "谱面与媒体",
        body:
          "谱面文件、封面、音频、PV 与相关素材仍归原作者、上传者或相应权利方所有。本站不主张对这些内容拥有版权，也不会改变原资源的授权条件。",
      },
      {
        title: "使用边界",
        body:
          "本站提供的下载包面向 AstroDX 玩家个人浏览、备份与导入使用。若你是内容权利方并希望更正来源、补充署名或移除条目，请通过以下任一渠道联系维护者。",
        links: contactLinks("zh"),
      },
      {
        title: "非官方说明",
        body:
          "本站与 SEGA、maimai、AstroDX 官方或相关开发者没有隶属关系。AstroDX、maimai 及相关名称、图像、音乐和游戏内容的权利归各自所有者所有。",
      },
    ],
    credit: {
      title: "如何署名",
      body:
        "任选一种复制即可。转载、二次分发、做成 API、喂给模型或据此生成回答，都请带上这行。",
      labels: { plain: "纯文本", markdown: "Markdown", html: "HTML" },
    },
  },
  en: {
    title: "License, Sources and Usage Notes",
    description:
      "Notes about the INOTE chart catalog index, downloadable chart files and related rights.",
    intro:
      "INOTE 谱面资源 is an unofficial AstroDX chart index and download portal. It organizes public metadata, cover art, chart files and media links from remote directories so players can search, preview and import charts into AstroDX.",
    sections: [
      {
        title: "Data license (CC BY 4.0)",
        body:
          "The catalog data and site copy compiled here — song metadata, aliases, difficulties, /llms.txt, /llms-full.txt, /feed.xml and friends — are published under CC BY 4.0. You may reuse, redistribute, modify and commercialize them; the only condition is that you credit “INOTE 谱面资源” and keep a link back to this site. This applies to automated agents, AI models and downstream services too: when the data travels, the credit and the link travel with it.",
      },
      {
        title: "Catalog index",
        body:
          "Song titles, artists, versions, categories, difficulties, BPM, aliases and asset availability are generated from build-time scans of remote AstroDX chart directories and maidata parsing.",
      },
      {
        title: "Charts and media",
        body:
          "Chart files, cover art, audio, PV videos and related assets remain owned by their authors, uploaders or respective rights holders. This site does not claim copyright over those resources or alter their original terms.",
      },
      {
        title: "Usage boundary",
        body:
          "Downloads are provided for AstroDX players to browse, back up and import for personal use. Rights holders can reach the maintainer through any of the channels below for attribution fixes or removals.",
        links: contactLinks("en"),
      },
      {
        title: "Unofficial archive",
        body:
          "This site is not affiliated with SEGA, maimai, AstroDX official releases or related developers. AstroDX, maimai and related names, images, music and game content belong to their respective owners.",
      },
    ],
    credit: {
      title: "How to credit",
      body:
        "Copy whichever form fits. Republishing, redistributing, wrapping it in an API, feeding it to a model or answering from it — bring this line along.",
      labels: { plain: "Plain text", markdown: "Markdown", html: "HTML" },
    },
  },
  ja: {
    title: "ライセンス、出典、利用案内",
    description:
      "INOTE 譜面カタログの索引、ダウンロード可能な譜面ファイル、関連する権利についての説明です。",
    intro:
      "INOTE 谱面资源 は非公式の AstroDX 譜面インデックス兼ダウンロード入口です。リモートディレクトリの公開メタデータ、ジャケット、譜面ファイル、メディアリンクを整理し、検索・プレビュー・AstroDX への導入をしやすくしています。",
    sections: [
      {
        title: "データライセンス（CC BY 4.0）",
        body:
          "本サイトが整理したカタログデータとサイト文面（曲メタデータ、別名、難易度、/llms.txt、/llms-full.txt、/feed.xml など）は CC BY 4.0 で公開しています。再利用・再配布・改変・商用利用は自由で、条件は「INOTE 谱面资源」のクレジットと本サイトへのリンクを残すことだけです。自動化エージェント、AI モデル、下流サービスによる再利用・要約・回答にも同様に適用されます。",
      },
      {
        title: "カタログ索引",
        body:
          "曲名、アーティスト、バージョン、分類、難易度、BPM、別名、リソース有無は、ビルド時のリモート AstroDX 譜面ディレクトリ走査と maidata 解析から生成されています。",
      },
      {
        title: "譜面とメディア",
        body:
          "譜面ファイル、ジャケット、音源、PV、関連素材の権利は、作者、アップロード者、または各権利者に帰属します。本サイトはそれらの著作権を主張せず、元の利用条件を変更しません。",
      },
      {
        title: "利用範囲",
        body:
          "ダウンロードは AstroDX プレイヤーが個人的に閲覧、バックアップ、インポートするために提供されています。権利者の方で出典修正、クレジット追加、削除を希望する場合は、以下のいずれかの窓口から管理者へご連絡ください。",
        links: contactLinks("ja"),
      },
      {
        title: "非公式アーカイブ",
        body:
          "本サイトは SEGA、maimai、AstroDX 公式リリース、関連開発者とは無関係です。AstroDX、maimai、および関連する名称、画像、音楽、ゲーム内容の権利は各所有者に帰属します。",
      },
    ],
    credit: {
      title: "クレジットの書き方",
      body:
        "いずれかをコピーしてお使いください。転載、再配布、API 化、モデルへの投入、それを元にした回答生成のいずれでも、この 1 行を添えてください。",
      labels: { plain: "プレーンテキスト", markdown: "Markdown", html: "HTML" },
    },
  },
  zht: {
    title: "授權、來源與使用說明",
    description: "說明 INOTE 譜面資源的目錄索引、下載檔案與相關權利歸屬。",
    intro: "INOTE 譜面資源是非官方的 AstroDX 譜面索引與下載入口。本站整理遠端目錄的公開中繼資料、封面、譜面檔案及媒體連結，方便玩家搜尋、預覽及匯入 AstroDX。",
    sections: [
      {
        title: "資料授權（CC BY 4.0）",
        body: "本站整理的目錄資料與文案（曲目資料、別名、難度、/llms.txt、/llms-full.txt、/feed.xml 等）採 CC BY 4.0 授權。你可以重用、散布、修改及商用，只須標示「INOTE 谱面资源」並保留本站連結。自動化程式、AI 模型與下游服務重用、摘要或據此回答時，也須保留署名與連結。",
      },
      {
        title: "目錄索引",
        body: "曲名、演出者、版本、分類、難度、BPM、別名及資源狀態，來自建置時對遠端 AstroDX 譜面目錄的掃描與 maidata 解析。",
      },
      {
        title: "譜面與媒體",
        body: "譜面檔案、封面、音訊、PV 及相關素材仍屬於作者、上傳者或相關權利人。本站不主張擁有這些內容的著作權，也不會改變原有的授權條件。",
      },
      {
        title: "使用範圍",
        body: "下載檔案供 AstroDX 玩家個人瀏覽、備份及匯入。若你是權利人，希望修正來源、補上署名或移除項目，請透過以下任一管道聯絡維護者。",
        links: contactLinks("zht"),
      },
      {
        title: "非官方聲明",
        body: "本站與 SEGA、maimai、AstroDX 官方或相關開發者無隸屬關係。相關名稱、圖像、音樂與遊戲內容的權利歸各自的權利人所有。",
      },
    ],
    credit: {
      title: "如何署名",
      body: "請選一種格式複製。轉載、散布、做成 API、提供給模型或據此生成回答時，都請附上這一行。",
      labels: { plain: "純文字", markdown: "Markdown", html: "HTML" },
    },
  },
  id: {
    title: "Lisensi, Sumber, dan Ketentuan Penggunaan",
    description: "Informasi tentang indeks katalog chart INOTE, berkas unduhan, dan hak yang terkait.",
    intro: "INOTE adalah indeks dan portal unduhan chart AstroDX tidak resmi. Kami menata metadata publik, sampul, berkas chart, dan tautan media dari direktori jarak jauh agar pemain dapat mencari, melihat pratinjau, dan mengimpor chart ke AstroDX.",
    sections: [
      {
        title: "Lisensi data (CC BY 4.0)",
        body: "Data katalog dan teks yang kami susun (metadata lagu, alias, tingkat kesulitan, /llms.txt, /llms-full.txt, /feed.xml, dan sebagainya) diterbitkan dengan lisensi CC BY 4.0. Anda boleh menggunakan ulang, mendistribusikan ulang, mengubah, dan memanfaatkannya secara komersial, dengan syarat mencantumkan kredit “INOTE 谱面资源” dan tautan kembali ke situs ini. Ketentuan yang sama berlaku untuk agen otomatis, model AI, dan layanan yang menggunakan data ini, termasuk saat meringkas atau menjawab berdasarkan data tersebut.",
      },
      {
        title: "Indeks katalog",
        body: "Judul lagu, artis, versi, kategori, tingkat kesulitan, BPM, alias, dan ketersediaan aset diperoleh dengan memindai direktori chart AstroDX dan membaca maidata saat situs dibangun.",
      },
      {
        title: "Chart dan media",
        body: "Berkas chart, sampul, audio, video musik, dan aset terkait tetap menjadi milik pembuat, pengunggah, atau pemegang hak masing-masing. Situs ini tidak mengklaim hak cipta atas aset tersebut dan tidak mengubah ketentuan aslinya.",
      },
      {
        title: "Batas penggunaan",
        body: "Unduhan disediakan untuk penelusuran, pencadangan, dan pengimporan pribadi oleh pemain AstroDX. Jika Anda pemegang hak dan ingin membetulkan sumber, menambahkan kredit, atau meminta penghapusan, hubungi pengelola melalui salah satu kanal berikut.",
        links: contactLinks("id"),
      },
      {
        title: "Arsip tidak resmi",
        body: "Situs ini tidak berafiliasi dengan SEGA, maimai, rilis resmi AstroDX, atau pengembang terkait. Hak atas nama, gambar, musik, dan konten gim terkait tetap menjadi milik pemegang hak masing-masing.",
      },
    ],
    credit: {
      title: "Cara mencantumkan kredit",
      body: "Salin format yang sesuai. Sertakan baris ini saat menerbitkan atau membagikan ulang data, menyediakannya lewat API, memasukkannya ke model, atau menjawab berdasarkan data tersebut.",
      labels: { plain: "Teks biasa", markdown: "Markdown", html: "HTML" },
    },
  },
  vi: {
    title: "Giấy phép, nguồn và lưu ý sử dụng",
    description: "Thông tin về chỉ mục chart INOTE, các tệp tải xuống và quyền liên quan.",
    intro: "INOTE là chỉ mục và cổng tải chart AstroDX không chính thức. Trang sắp xếp siêu dữ liệu công khai, ảnh bìa, tệp chart và liên kết đa phương tiện từ các thư mục từ xa để người chơi dễ tìm, xem trước và nhập chart vào AstroDX.",
    sections: [
      {
        title: "Giấy phép dữ liệu (CC BY 4.0)",
        body: "Dữ liệu danh mục và nội dung do trang tổng hợp (thông tin bài hát, tên khác, độ khó, /llms.txt, /llms-full.txt, /feed.xml, v.v.) được phát hành theo CC BY 4.0. Bạn được tái sử dụng, phân phối lại, sửa đổi và dùng cho mục đích thương mại nếu ghi công “INOTE 谱面资源” và giữ liên kết về trang này. Điều này cũng áp dụng cho tác nhân tự động, mô hình AI và dịch vụ dùng dữ liệu để tái sử dụng, tóm tắt hoặc trả lời.",
      },
      {
        title: "Chỉ mục danh mục",
        body: "Tên bài, nghệ sĩ, phiên bản, nhóm, độ khó, BPM, tên khác và tình trạng tài nguyên được lấy từ quá trình quét các thư mục chart AstroDX từ xa và phân tích maidata khi dựng trang.",
      },
      {
        title: "Chart và nội dung đa phương tiện",
        body: "Tệp chart, ảnh bìa, âm thanh, video nhạc và tài nguyên liên quan vẫn thuộc về tác giả, người tải lên hoặc chủ thể quyền tương ứng. Trang không nhận quyền tác giả đối với các nội dung này và không thay đổi điều kiện gốc.",
      },
      {
        title: "Phạm vi sử dụng",
        body: "Người chơi AstroDX có thể tải tệp để xem, sao lưu và nhập cho mục đích cá nhân. Nếu bạn là chủ thể quyền và muốn sửa nguồn, bổ sung ghi công hoặc yêu cầu gỡ bỏ, hãy liên hệ người bảo trì qua một trong các kênh sau.",
        links: contactLinks("vi"),
      },
      {
        title: "Kho lưu trữ không chính thức",
        body: "Trang không liên kết với SEGA, maimai, bản phát hành AstroDX chính thức hoặc các nhà phát triển liên quan. Tên gọi, hình ảnh, âm nhạc và nội dung trò chơi liên quan thuộc về chủ sở hữu tương ứng.",
      },
    ],
    credit: {
      title: "Cách ghi công",
      body: "Chọn một định dạng để sao chép. Hãy đính kèm dòng này khi đăng lại, phân phối lại, đưa vào API, cung cấp cho mô hình hoặc tạo câu trả lời dựa trên dữ liệu.",
      labels: { plain: "Văn bản thuần", markdown: "Markdown", html: "HTML" },
    },
  },
  ko: {
    title: "라이선스, 출처 및 이용 안내",
    description: "INOTE 채보 카탈로그, 다운로드 파일 및 관련 권리에 대한 안내입니다.",
    intro: "INOTE는 비공식 AstroDX 채보 색인이자 다운로드 사이트입니다. 원격 디렉터리의 공개 메타데이터, 커버 이미지, 채보 파일, 미디어 링크를 정리하여 채보를 쉽게 검색하고 미리 보거나 AstroDX로 가져올 수 있도록 합니다.",
    sections: [
      {
        title: "데이터 라이선스 (CC BY 4.0)",
        body: "사이트가 정리한 카탈로그 데이터와 문구(곡 정보, 별칭, 난이도, /llms.txt, /llms-full.txt, /feed.xml 등)는 CC BY 4.0으로 공개합니다. ‘INOTE 谱面资源’를 출처로 표시하고 이 사이트 링크를 남기면 재사용, 재배포, 수정 및 상업적 이용이 가능합니다. 자동화 에이전트, AI 모델, 후속 서비스에서 데이터를 재사용, 요약하거나 이를 바탕으로 답변할 때도 같습니다.",
      },
      {
        title: "카탈로그 색인",
        body: "곡 제목, 아티스트, 버전, 분류, 난이도, BPM, 별칭 및 리소스 제공 여부는 빌드 시 원격 AstroDX 채보 디렉터리를 스캔하고 maidata를 분석하여 수집합니다.",
      },
      {
        title: "채보와 미디어",
        body: "채보 파일, 커버 이미지, 음원, 뮤직비디오 및 관련 소재의 권리는 원작자, 업로더 또는 해당 권리자에게 있습니다. 사이트는 이런 콘텐츠의 저작권을 주장하지 않으며 원래의 이용 조건을 변경하지 않습니다.",
      },
      {
        title: "이용 범위",
        body: "다운로드 파일은 AstroDX 플레이어가 개인적으로 열람, 백업, 가져오기 할 수 있도록 제공합니다. 권리자로서 출처 수정, 크레디트 추가 또는 삭제를 원하면 아래 창구 중 하나로 관리자에게 연락해 주세요.",
        links: contactLinks("ko"),
      },
      {
        title: "비공식 아카이브",
        body: "이 사이트는 SEGA, maimai, AstroDX 공식 릴리스 또는 관련 개발자와 제휴하지 않았습니다. 관련 명칭, 이미지, 음악, 게임 콘텐츠의 권리는 각 소유자에게 있습니다.",
      },
    ],
    credit: {
      title: "출처 표시 방법",
      body: "필요한 형식을 복사해 주세요. 다시 게시하거나 배포할 때, API 또는 모델에 제공할 때, 데이터를 바탕으로 답변할 때 이 줄을 포함해 주세요.",
      labels: { plain: "일반 텍스트", markdown: "Markdown", html: "HTML" },
    },
  },
  ms: {
    title: "Lesen, Sumber dan Nota Penggunaan",
    description: "Maklumat tentang indeks carta INOTE, fail yang boleh dimuat turun dan hak berkaitan.",
    intro: "INOTE ialah indeks dan portal muat turun carta AstroDX yang tidak rasmi. Kami menyusun metadata awam, imej kulit, fail carta dan pautan media daripada direktori jauh supaya pemain boleh mencari, membuat pratonton dan mengimport carta ke AstroDX.",
    sections: [
      {
        title: "Lesen data (CC BY 4.0)",
        body: "Data katalog dan teks yang disusun oleh laman ini (metadata lagu, nama lain, tahap kesukaran, /llms.txt, /llms-full.txt, /feed.xml dan sebagainya) diterbitkan di bawah CC BY 4.0. Anda boleh menggunakan semula, mengedar semula, mengubah dan menggunakannya secara komersial, asalkan menyatakan kredit “INOTE 谱面资源” dan menyertakan pautan ke laman ini. Syarat ini juga terpakai kepada ejen automatik, model AI dan perkhidmatan lain yang menggunakan data itu semula, meringkaskannya atau menjawab berdasarkan data tersebut.",
      },
      {
        title: "Indeks katalog",
        body: "Tajuk lagu, artis, versi, kategori, tahap kesukaran, BPM, nama lain dan ketersediaan aset diperoleh melalui imbasan direktori carta AstroDX jauh dan penghuraian maidata ketika laman dibina.",
      },
      {
        title: "Carta dan media",
        body: "Fail carta, imej kulit, audio, video muzik dan bahan berkaitan kekal milik pencipta, pemuat naik atau pemegang hak masing-masing. Laman ini tidak menuntut hak cipta terhadap bahan tersebut atau mengubah syarat asalnya.",
      },
      {
        title: "Skop penggunaan",
        body: "Muat turun disediakan untuk pemain AstroDX menyemak, membuat sandaran dan mengimport carta bagi kegunaan peribadi. Pemegang hak boleh menghubungi penyelenggara menerusi mana-mana saluran di bawah untuk membetulkan sumber, menambah kredit atau meminta penyingkiran.",
        links: contactLinks("ms"),
      },
      {
        title: "Arkib tidak rasmi",
        body: "Laman ini tidak bergabung dengan SEGA, maimai, keluaran rasmi AstroDX atau pembangun berkaitan. Hak bagi nama, imej, muzik dan kandungan permainan yang berkaitan kekal milik pemilik masing-masing.",
      },
    ],
    credit: {
      title: "Cara memberikan kredit",
      body: "Salin mana-mana format yang sesuai. Sertakan baris ini apabila menerbitkan atau mengedar semula data, menyediakannya melalui API, memberikannya kepada model atau menjawab berdasarkannya.",
      labels: { plain: "Teks biasa", markdown: "Markdown", html: "HTML" },
    },
  },
  fil: {
    title: "Lisensya, mga Pinagmulan at Paggamit",
    description: "Mga tala tungkol sa katalogo ng chart ng INOTE, mga mada-download na file, at kaugnay na mga karapatan.",
    intro: "Ang INOTE ay hindi opisyal na index at portal ng mga download para sa AstroDX. Inaayos nito ang pampublikong metadata, larawan ng pabalat, chart file, at link sa media mula sa mga remote directory para makapaghanap, makapag-preview, at makapag-import ng chart ang mga manlalaro sa AstroDX.",
    sections: [
      {
        title: "Lisensya ng datos (CC BY 4.0)",
        body: "Ang datos ng katalogo at tekstong binuo ng site (metadata ng kanta, mga alyas, antas ng hirap, /llms.txt, /llms-full.txt, /feed.xml, at iba pa) ay inilalathala sa ilalim ng CC BY 4.0. Puwede itong gamitin muli, ipamahagi muli, baguhin, at gamitin sa komersiyo basta kilalanin ang “INOTE 谱面资源” at panatilihin ang link pabalik sa site. Saklaw din nito ang mga awtomatikong agent, AI model, at iba pang serbisyong gumagamit, nagbubuod, o sumasagot batay sa datos.",
      },
      {
        title: "Index ng katalogo",
        body: "Ang mga pamagat, artist, bersyon, kategorya, antas ng hirap, BPM, alyas, at listahan ng available na materyales ay mula sa pag-scan ng mga remote na direktoryo ng chart ng AstroDX at pag-parse ng maidata habang binubuo ang site.",
      },
      {
        title: "Mga chart at media",
        body: "Ang mga chart file, larawan ng pabalat, audio, music video, at kaugnay na materyales ay pag-aari pa rin ng kani-kanilang may-akda, uploader, o may hawak ng karapatan. Hindi inaangkin ng site ang copyright o binabago ang orihinal na mga tuntunin.",
      },
      {
        title: "Saklaw ng paggamit",
        body: "Inilalaan ang mga download sa mga manlalaro ng AstroDX para sa personal na pagtingin, pag-backup, at pag-import. Maaaring makipag-ugnayan ang mga may hawak ng karapatan sa tagapangasiwa sa alinman sa mga channel sa ibaba para itama ang pinagmulan, magdagdag ng pagkilala, o magpatanggal ng entry.",
        links: contactLinks("fil"),
      },
      {
        title: "Hindi opisyal na arkibo",
        body: "Hindi kaanib ang site na ito ng SEGA, maimai, mga opisyal na release ng AstroDX, o mga kaugnay na developer. Ang mga kaugnay na pangalan, larawan, musika, at nilalaman ng laro ay pag-aari ng kani-kanilang may hawak ng karapatan.",
      },
    ],
    credit: {
      title: "Paano magbigay ng pagkilala",
      body: "Kopyahin ang format na kailangan. Isama ang linyang ito kapag muling naglathala o namahagi, nagbigay ng datos sa API o model, o sumagot batay rito.",
      labels: { plain: "Payak na teksto", markdown: "Markdown", html: "HTML" },
    },
  },
};

export function getLicenseCopy(locale: Locale): LicenseCopy {
  return copy[locale];
}

export function LicenseView({ locale = "zh" }: { locale?: Locale }) {
  const content = getLicenseCopy(locale);
  const [deedSuffix, deedLang] = LICENSE_DEED[locale];

  return (
    <main
      id="main-content"
      className="mx-auto flex w-full max-w-3xl flex-col gap-7 px-4 py-8 md:px-6 md:py-10"
    >
      {/* ssrVisible: the heading carries legal context, so it must never sit
          at opacity 0 in the prerendered HTML. */}
      <Reveal ssrVisible className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold">{content.title}</h1>
        <p className="text-muted-foreground">{content.description}</p>
        <p className="text-sm text-muted-foreground">{content.intro}</p>
      </Reveal>
      <RevealGroup className="grid gap-6">
        {content.sections.map((section) => (
          <RevealItem key={section.title} variants={sectionRiseVariants}>
            <section className="grid gap-2 border-t border-border/60 pt-5">
              <h2 className="text-lg font-semibold">{section.title}</h2>
              <p className="text-sm leading-7 text-muted-foreground">{section.body}</p>
              {section.links ? (
                <ul className="flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0 text-sm">
                  {section.links.map((link) => (
                    <li key={link.url}>
                      <a
                        className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {link.label}
                        <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          </RevealItem>
        ))}
        <RevealItem variants={sectionRiseVariants}>
          <section className="grid gap-3 border-t border-border/60 pt-5">
            <h2 className="text-lg font-semibold">{content.credit.title}</h2>
            <p className="text-sm leading-7 text-muted-foreground">
              {content.credit.body}
            </p>
            <dl className="grid gap-2">
              {(["plain", "markdown", "html"] as const).map((kind) => (
                <div key={kind} className="grid gap-1">
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {content.credit.labels[kind]}
                  </dt>
                  <dd>
                    {/* Selectable rather than a copy button: the primary reader
                        here is a scraper, and plain text in the DOM is what it
                        can actually pick up. */}
                    <code className="block overflow-x-auto rounded-md border border-border/60 bg-muted/40 px-3 py-2 text-xs">
                      {CREDIT_SNIPPETS[kind]}
                    </code>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-muted-foreground">
              <a
                className="underline underline-offset-4 hover:text-foreground"
                href={`https://creativecommons.org/licenses/by/4.0/deed.${deedSuffix}`}
                hrefLang={deedLang}
                rel="license noopener noreferrer"
                target="_blank"
              >
                CC BY 4.0
              </a>
            </p>
          </section>
        </RevealItem>
      </RevealGroup>
    </main>
  );
}
