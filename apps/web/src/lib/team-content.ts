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
};

export function teamCopy(locale: Locale): TeamCopy {
  return copy[locale];
}
