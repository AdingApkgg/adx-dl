import type { Locale } from "@/lib/i18n";

export const TEAM_PATH = "/teams";
export const GOVERNANCE_REFERENCE = "https://asahilinux.org/governance/";

export const teamMembers = [
  { id: "asuna", name: "Asuna", group: "people", avatar: "/team/asuna.png", href: "https://saop.cc/", link: "saop.cc" },
  { id: "tsumugi", name: "羽濑川 纺希", group: "people", avatar: "/team/tsumugi.jpg", href: "https://github.com/hasegawa-tsumugi", link: "GitHub · hasegawa-tsumugi" },
  { id: "yuki", name: "Yuki1536", group: "people", avatar: "/team/yuki.jpg", href: "https://github.com/Yuki1536", link: "GitHub · Yuki1536" },
  { id: "claude", name: "Claude", group: "assistants", avatar: "/team/claude.png", href: "https://claude.ai/", link: "claude.ai" },
  { id: "gpt", name: "GPT", group: "assistants", avatar: "/team/gpt.webp", href: "https://chatgpt.com/", link: "chatgpt.com" },
  { id: "deepseek", name: "DeepSeek", group: "assistants", avatar: "/team/deepseek.png", href: "https://www.deepseek.com/", link: "deepseek.com" },
] as const;

type TeamCopy = {
  nav: string;
  title: string;
  intro: string;
  join: string;
  members: string;
  groups: Record<typeof teamMembers[number]["group"], string>;
  profiles: Record<typeof teamMembers[number]["id"], string>;
  governance: string;
  consensus: string;
  consent: string;
  opposition: string;
  operations: string;
  rules: readonly [string, string, string];
  attribution: string;
};

const copy: Record<Locale, TeamCopy> = {
  zh: {
    nav: "团队",
    title: "团队与治理",
    intro: "认识维护 INOTE 谱面资源的人、参与协作的 AI 助手，以及本站如何做决定。",
    join: "加入我们",
    members: "团队成员",
    groups: { people: "维护者与协作者", assistants: "AI 协作助手" },
    profiles: {
      asuna: "本站维护者，负责站点开发、发布与基础设施。",
      tsumugi: "项目协作者。公开代码和项目见 GitHub。",
      yuki: "项目协作者，在 GitHub 分享 Linux 工具和个人项目。",
      claude: "Anthropic 的 AI 助手，协助梳理需求、审阅代码和整理文档。",
      gpt: "OpenAI 的 AI 助手，协助开发、排障和验收。",
      deepseek: "深度求索的 AI 助手，协助分析代码和讨论技术方案。",
    },
    governance: "项目如何运作",
    consensus: "惰性共识",
    consent: "日常改动",
    opposition: "遇到异议",
    operations: "涉及站务",
    rules: [
      "小范围、可回退的改动，可以先在 Issue 或 PR 里说明做法和影响，给相关成员留出合理的回应时间。期间没有异议，就可以推进。",
      "有人提出具体异议时，先暂停相关改动，说明各自顾虑，再一起决定怎么做。最终做法和理由留在讨论记录里。",
      "生产发布、基础设施、权限和开支由站点维护者明确确认。维护者对项目决定和发布结果负责，AI 助手提供分析、代码和文档方面的协助。",
    ],
    attribution: "治理方式参考 Asahi Linux",
  },
  en: {
    nav: "Team",
    title: "Team and governance",
    intro: "Meet the people and AI assistants behind the INOTE chart archive, and see how the project makes decisions.",
    join: "Join us",
    members: "Team members",
    groups: { people: "Maintainers and contributors", assistants: "AI assistants" },
    profiles: {
      asuna: "Maintains the site, its releases, and the infrastructure it runs on.",
      tsumugi: "Project contributor. Find public code and projects on GitHub.",
      yuki: "Project contributor who shares Linux tools and personal projects on GitHub.",
      claude: "Anthropic’s AI assistant, used to refine requirements, review code, and organize documentation.",
      gpt: "OpenAI’s AI assistant, used for development, troubleshooting, and verification.",
      deepseek: "DeepSeek’s AI assistant, used to analyze code and discuss technical approaches.",
    },
    governance: "How the project works",
    consensus: "Lazy consensus",
    consent: "Everyday changes",
    opposition: "When someone objects",
    operations: "Site operations",
    rules: [
      "For small, reversible changes, describe the work and its impact in an issue or pull request. Give affected contributors a reasonable chance to respond. If nobody raises an objection, the work can proceed.",
      "A concrete objection pauses the change. Discuss the concern, decide how to proceed together, and record the outcome and its rationale in the discussion.",
      "The site maintainer explicitly approves releases, infrastructure changes, access, and spending. The maintainer is accountable for decisions and releases. AI assistants help with analysis, code, and documentation.",
    ],
    attribution: "Governance inspired by Asahi Linux",
  },
  ja: {
    nav: "チーム",
    title: "チームと運営方針",
    intro: "INOTE 譜面アーカイブを支えるメンバーと AI アシスタント、プロジェクトの意思決定の進め方を紹介します。",
    join: "参加する",
    members: "チームメンバー",
    groups: { people: "運営・協力メンバー", assistants: "AI アシスタント" },
    profiles: {
      asuna: "サイトの開発、リリース、インフラを担当するメンテナー。",
      tsumugi: "プロジェクトの協力メンバー。公開コードやプロジェクトは GitHub で見られます。",
      yuki: "プロジェクトの協力メンバー。GitHub で Linux ツールや個人プロジェクトを公開。",
      claude: "Anthropic の AI アシスタント。要件整理、コードレビュー、ドキュメント作成を支援。",
      gpt: "OpenAI の AI アシスタント。開発、トラブルシューティング、動作検証を支援。",
      deepseek: "DeepSeek の AI アシスタント。コード分析や技術的な方針の検討を支援。",
    },
    governance: "運営の進め方",
    consensus: "レイジーコンセンサス（惰性共識）",
    consent: "日常的な変更",
    opposition: "異議がある場合",
    operations: "サイト運営",
    rules: [
      "小規模で元に戻せる変更は、Issue や PR に内容と影響を記し、関係者が返答できる時間を設けます。その間に異議がなければ、作業を進められます。",
      "具体的な異議があれば、関係する変更をいったん止め、懸念点を話し合って進め方を決めます。結論と理由は議論の記録に残します。",
      "本番リリース、インフラ、権限、支出はサイトのメンテナーが明示的に承認します。プロジェクトの判断とリリースに責任を持つのはメンテナーです。AI アシスタントは分析、実装、文書作成を支援します。",
    ],
    attribution: "Asahi Linux のガバナンスを参考にしています",
  },
  zht: {
    nav: "團隊",
    title: "團隊與治理",
    intro: "認識維護 INOTE 譜面資源的成員、參與協作的 AI 助理，以及本站如何做決定。",
    join: "加入我們",
    members: "團隊成員",
    groups: { people: "維護者與協作者", assistants: "AI 協作助理" },
    profiles: {
      asuna: "本站維護者，負責網站開發、發布與基礎設施。",
      tsumugi: "專案協作者。公開程式碼與專案可在 GitHub 查看。",
      yuki: "專案協作者，在 GitHub 分享 Linux 工具及個人專案。",
      claude: "Anthropic 的 AI 助理，協助整理需求、審查程式碼及整理文件。",
      gpt: "OpenAI 的 AI 助理，協助開發、排除問題及驗證。",
      deepseek: "DeepSeek 的 AI 助理，協助分析程式碼及討論技術方案。",
    },
    governance: "專案如何運作",
    consensus: "惰性共識",
    consent: "日常變更",
    opposition: "有人提出異議時",
    operations: "網站營運",
    rules: [
      "小規模且可復原的變更，可以先在 Issue 或 PR 說明內容及影響，給相關成員合理的回應時間。期間沒有異議，就可以繼續。",
      "有人提出具體異議時，先暫停相關變更，討論疑慮，再一起決定後續做法。結論及理由都應留在討論記錄中。",
      "正式環境的發布、基礎設施變更、權限及支出，須由網站維護者明確核准。維護者對決策和發布結果負責；AI 助理協助分析、實作及撰寫文件。",
    ],
    attribution: "治理方式參考 Asahi Linux",
  },
  id: {
    nav: "Tim",
    title: "Tim dan tata kelola",
    intro: "Kenali pengelola dan asisten AI di balik arsip chart INOTE serta cara proyek ini mengambil keputusan.",
    join: "Bergabunglah dengan kami",
    members: "Anggota tim",
    groups: { people: "Pengelola dan kontributor", assistants: "Asisten AI" },
    profiles: {
      asuna: "Mengelola situs, rilis, dan infrastruktur yang menjalankannya.",
      tsumugi: "Kontributor proyek. Kode dan proyek publiknya tersedia di GitHub.",
      yuki: "Kontributor proyek yang membagikan perangkat Linux dan proyek pribadi di GitHub.",
      claude: "Asisten AI dari Anthropic yang membantu merumuskan kebutuhan, meninjau kode, dan menata dokumentasi.",
      gpt: "Asisten AI dari OpenAI yang membantu pengembangan, pemecahan masalah, dan verifikasi.",
      deepseek: "Asisten AI dari DeepSeek yang membantu menganalisis kode dan membahas pendekatan teknis.",
    },
    governance: "Cara kerja proyek",
    consensus: "Konsensus tanpa keberatan",
    consent: "Perubahan sehari-hari",
    opposition: "Jika ada keberatan",
    operations: "Operasional situs",
    rules: [
      "Untuk perubahan kecil yang dapat dibatalkan, jelaskan rencana dan dampaknya dalam issue atau pull request. Beri kontributor yang terdampak waktu yang wajar untuk menanggapi. Jika tidak ada keberatan, perubahan dapat diteruskan.",
      "Jika ada keberatan yang konkret, hentikan sementara perubahan terkait. Bahas keberatannya, putuskan langkah selanjutnya bersama, lalu catat keputusan dan alasannya dalam diskusi.",
      "Pengelola situs harus menyetujui secara tegas rilis produksi, perubahan infrastruktur, akses, dan pengeluaran. Pengelola bertanggung jawab atas keputusan dan rilis. Asisten AI membantu analisis, kode, dan dokumentasi.",
    ],
    attribution: "Tata kelola terinspirasi oleh Asahi Linux",
  },
  vi: {
    nav: "Đội ngũ",
    title: "Đội ngũ và cách quản trị",
    intro: "Gặp gỡ những người và trợ lý AI đứng sau kho chart INOTE, đồng thời tìm hiểu cách dự án ra quyết định.",
    join: "Tham gia cùng chúng tôi",
    members: "Thành viên",
    groups: { people: "Người bảo trì và người đóng góp", assistants: "Trợ lý AI" },
    profiles: {
      asuna: "Phụ trách bảo trì trang, phát hành và vận hành hạ tầng.",
      tsumugi: "Người đóng góp cho dự án. Xem mã nguồn và các dự án công khai trên GitHub.",
      yuki: "Người đóng góp cho dự án, chia sẻ công cụ Linux và dự án cá nhân trên GitHub.",
      claude: "Trợ lý AI của Anthropic, hỗ trợ làm rõ yêu cầu, rà soát mã và sắp xếp tài liệu.",
      gpt: "Trợ lý AI của OpenAI, hỗ trợ phát triển, xử lý sự cố và kiểm chứng.",
      deepseek: "Trợ lý AI của DeepSeek, hỗ trợ phân tích mã và thảo luận phương án kỹ thuật.",
    },
    governance: "Dự án vận hành thế nào",
    consensus: "Đồng thuận khi không có phản đối",
    consent: "Thay đổi thường ngày",
    opposition: "Khi có ý kiến phản đối",
    operations: "Vận hành trang",
    rules: [
      "Với thay đổi nhỏ có thể hoàn tác, hãy mô tả cách làm và tác động trong issue hoặc pull request. Cho những người liên quan đủ thời gian phản hồi. Nếu không ai phản đối, có thể tiếp tục.",
      "Khi có phản đối cụ thể, tạm dừng thay đổi liên quan. Cùng thảo luận mối lo, thống nhất bước tiếp theo rồi ghi lại kết quả và lý do trong cuộc thảo luận.",
      "Người bảo trì trang phải phê duyệt rõ ràng việc phát hành lên môi trường chính thức, thay đổi hạ tầng, quyền truy cập và chi tiêu. Người bảo trì chịu trách nhiệm về quyết định và bản phát hành. Trợ lý AI hỗ trợ phân tích, viết mã và tài liệu.",
    ],
    attribution: "Cách quản trị tham khảo Asahi Linux",
  },
  ko: {
    nav: "팀",
    title: "팀과 운영 원칙",
    intro: "INOTE 채보 아카이브를 만드는 사람과 AI 어시스턴트, 그리고 프로젝트가 결정을 내리는 방식을 소개합니다.",
    join: "함께하기",
    members: "팀 구성원",
    groups: { people: "관리자와 기여자", assistants: "AI 어시스턴트" },
    profiles: {
      asuna: "사이트 유지보수, 배포, 인프라를 담당합니다.",
      tsumugi: "프로젝트 기여자입니다. 공개 코드와 프로젝트는 GitHub에서 볼 수 있습니다.",
      yuki: "GitHub에서 Linux 도구와 개인 프로젝트를 공유하는 프로젝트 기여자입니다.",
      claude: "요구 사항 정리, 코드 검토, 문서 정리를 돕는 Anthropic의 AI 어시스턴트입니다.",
      gpt: "개발, 문제 해결, 검증을 돕는 OpenAI의 AI 어시스턴트입니다.",
      deepseek: "코드 분석과 기술 방안 논의를 돕는 DeepSeek의 AI 어시스턴트입니다.",
    },
    governance: "프로젝트 운영 방식",
    consensus: "이의가 없으면 합의로 간주",
    consent: "일상적인 변경",
    opposition: "이의가 제기된 경우",
    operations: "사이트 운영",
    rules: [
      "작고 되돌릴 수 있는 변경은 이슈나 풀 리퀘스트에 작업 내용과 영향을 적습니다. 관련 기여자가 답할 시간을 충분히 주고, 이의가 없으면 진행할 수 있습니다.",
      "구체적인 이의가 제기되면 해당 변경을 잠시 멈춥니다. 우려 사항을 논의하고 함께 방향을 정한 뒤, 결과와 이유를 논의 기록에 남깁니다.",
      "실서비스 배포, 인프라 변경, 접근 권한, 지출은 사이트 관리자의 명시적인 승인이 필요합니다. 결정과 배포의 책임은 관리자에게 있으며 AI 어시스턴트는 분석, 코드, 문서 작업을 돕습니다.",
    ],
    attribution: "Asahi Linux의 운영 방식을 참고했습니다",
  },
  ms: {
    nav: "Pasukan",
    title: "Pasukan dan tadbir urus",
    intro: "Kenali orang dan pembantu AI di sebalik arkib carta INOTE serta cara projek ini membuat keputusan.",
    join: "Sertai kami",
    members: "Ahli pasukan",
    groups: { people: "Penyelenggara dan penyumbang", assistants: "Pembantu AI" },
    profiles: {
      asuna: "Menyelenggara laman, keluaran dan infrastruktur yang menyokongnya.",
      tsumugi: "Penyumbang projek. Kod dan projek awamnya boleh didapati di GitHub.",
      yuki: "Penyumbang projek yang berkongsi alat Linux dan projek peribadi di GitHub.",
      claude: "Pembantu AI Anthropic yang membantu memperjelas keperluan, menyemak kod dan menyusun dokumentasi.",
      gpt: "Pembantu AI OpenAI yang membantu pembangunan, penyelesaian masalah dan pengesahan.",
      deepseek: "Pembantu AI DeepSeek yang membantu menganalisis kod dan membincangkan pendekatan teknikal.",
    },
    governance: "Cara projek ini berjalan",
    consensus: "Persetujuan tanpa bantahan",
    consent: "Perubahan harian",
    opposition: "Apabila ada bantahan",
    operations: "Operasi laman",
    rules: [
      "Untuk perubahan kecil yang boleh dibuat asal, huraikan kerja dan kesannya dalam isu atau pull request. Beri penyumbang yang terkesan masa yang munasabah untuk menjawab. Jika tiada bantahan, kerja boleh diteruskan.",
      "Bantahan yang khusus menghentikan sementara perubahan berkaitan. Bincangkan kebimbangan itu, putuskan langkah seterusnya bersama-sama, kemudian catat keputusan dan alasannya dalam perbincangan.",
      "Penyelenggara laman mesti meluluskan secara jelas pelancaran ke persekitaran produksi, perubahan infrastruktur, akses dan perbelanjaan. Penyelenggara bertanggungjawab terhadap keputusan dan keluaran. Pembantu AI membantu dengan analisis, kod dan dokumentasi.",
    ],
    attribution: "Tadbir urus diilhamkan oleh Asahi Linux",
  },
  fil: {
    nav: "Koponan",
    title: "Koponan at pamamahala",
    intro: "Kilalanin ang mga tao at AI assistant sa likod ng arkibo ng chart ng INOTE, at alamin kung paano nagpapasya ang proyekto.",
    join: "Sumali sa amin",
    members: "Mga miyembro ng koponan",
    groups: { people: "Mga tagapangasiwa at contributor", assistants: "Mga AI assistant" },
    profiles: {
      asuna: "Nangangasiwa sa site, mga release, at imprastraktura nito.",
      tsumugi: "Contributor ng proyekto. Makikita sa GitHub ang mga pampublikong code at proyekto niya.",
      yuki: "Contributor ng proyekto na nagbabahagi ng mga Linux tool at personal na proyekto sa GitHub.",
      claude: "AI assistant ng Anthropic na tumutulong linawin ang mga kailangan, suriin ang code, at ayusin ang dokumentasyon.",
      gpt: "AI assistant ng OpenAI na tumutulong sa pag-develop, pagresolba ng problema, at pag-verify.",
      deepseek: "AI assistant ng DeepSeek na tumutulong sa pagsusuri ng code at pagtalakay ng mga teknikal na paraan.",
    },
    governance: "Paano tumatakbo ang proyekto",
    consensus: "Pagkakasundo kapag walang tutol",
    consent: "Pang-araw-araw na pagbabago",
    opposition: "Kapag may tumutol",
    operations: "Pagpapatakbo ng site",
    rules: [
      "Para sa maliliit na pagbabagong puwedeng bawiin, ilarawan ang gagawin at epekto nito sa isang issue o pull request. Bigyan ng sapat na panahon ang mga apektadong contributor na tumugon. Kung walang tutol, puwedeng magpatuloy.",
      "Kapag may tiyak na pagtutol, ihinto muna ang kaugnay na pagbabago. Pag-usapan ang alalahanin, magpasya nang magkakasama, at itala sa talakayan ang resulta at dahilan.",
      "Kailangan ang malinaw na pahintulot ng tagapangasiwa para sa mga production release, pagbabago sa imprastraktura, access, at gastusin. Siya ang may pananagutan sa mga desisyon at release. Tumutulong ang mga AI assistant sa pagsusuri, code, at dokumentasyon.",
    ],
    attribution: "Hango sa pamamahala ng Asahi Linux",
  },
};

export function teamCopy(locale: Locale): TeamCopy {
  return copy[locale];
}
