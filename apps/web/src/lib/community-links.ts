import content from "@content/community.json";

import {
  localizeLinkText,
  type LinkTextTranslation,
  type LocalizedLinkText,
} from "@/lib/site-link-localization";

export type CommunityChannel = {
  name: LocalizedLinkText;
  url: string;
  description: LocalizedLinkText;
};

// Shared community entry points — also used by the site header's Telegram
// button and the footer, so the URLs live here rather than per-component.
export const QQ_COMMUNITY = "https://qm.qq.com/q/xltNzTdL1u";
export const QQ_COMMUNITY_GROUP_NUMBER = "1037396187";
export const TELEGRAM_COMMUNITY = "https://t.me/FullDiveSAO";

// This site's own repository. Its issue tracker is the third contact route
// beside the two chat groups — and the one a rights holder or a bug reporter
// can use without joining anything — so it lives with them rather than being
// re-declared next to every surface that links it.
export const SITE_REPOSITORY = "https://github.com/AdingApkgg/adx-dl";
export const SITE_ISSUES_URL = `${SITE_REPOSITORY}/issues`;

const DISCORD_URL = "https://discord.gg/rYWgQJCemG";
const WHATSAPP_URL = "https://chat.whatsapp.com/JsI3huAe8jd3hW8zwA3Pcy";

const names: Partial<Record<string, LinkTextTranslation>> = {
  [SITE_ISSUES_URL]: {
    zht: "GitHub 問題回報",
    id: "Pelaporan masalah di GitHub",
    vi: "Báo lỗi trên GitHub",
    ko: "GitHub 이슈",
    ms: "Laporan isu di GitHub",
    fil: "Mga isyu sa GitHub",
  },
  [QQ_COMMUNITY]: {
    zht: "QQ 交流群",
    id: "Grup QQ",
    vi: "Nhóm QQ",
    ko: "QQ 그룹",
    ms: "Kumpulan QQ",
    fil: "Grupo sa QQ",
  },
  [TELEGRAM_COMMUNITY]: {
    zht: "Telegram 群組",
    id: "Grup Telegram",
    vi: "Nhóm Telegram",
    ko: "Telegram 그룹",
    ms: "Kumpulan Telegram",
    fil: "Grupo sa Telegram",
  },
  [DISCORD_URL]: {
    zht: "Discord 伺服器",
    id: "Server Discord",
    vi: "Máy chủ Discord",
    ko: "Discord 서버",
    ms: "Pelayan Discord",
    fil: "Server sa Discord",
  },
  [WHATSAPP_URL]: {
    zht: "WhatsApp 群組",
    id: "Grup WhatsApp",
    vi: "Nhóm WhatsApp",
    ko: "WhatsApp 그룹",
    ms: "Kumpulan WhatsApp",
    fil: "Grupo sa WhatsApp",
  },
};

const gameplayChat: LinkTextTranslation = {
  zht: "聊譜面，交流遊玩心得。",
  id: "Obrolkan chart dan bagikan kiat bermain.",
  vi: "Thảo luận về các chart và chia sẻ mẹo chơi.",
  ko: "채보 이야기를 나누고 플레이 팁을 공유하세요.",
  ms: "Bincangkan carta dan kongsi petua bermain.",
  fil: "Mag-usap tungkol sa mga chart at magbahagi ng mga tip sa paglalaro.",
};

const descriptions: Partial<Record<string, LinkTextTranslation>> = {
  [DISCORD_URL]: gameplayChat,
  [TELEGRAM_COMMUNITY]: gameplayChat,
  [QQ_COMMUNITY]: gameplayChat,
  [WHATSAPP_URL]: {
    zht: "在 WhatsApp 上和 AstroDX 玩家交流。",
    id: "Mengobrol dengan pemain AstroDX lain di WhatsApp.",
    vi: "Trò chuyện với những người chơi AstroDX khác trên WhatsApp.",
    ko: "WhatsApp에서 다른 AstroDX 플레이어와 이야기를 나누세요.",
    ms: "Berbual dengan pemain AstroDX lain di WhatsApp.",
    fil: "Makipag-usap sa ibang manlalaro ng AstroDX sa WhatsApp.",
  },
};

/** The three ways to reach the maintainer, in the order every page lists them. */
export const contactChannels = content.contactChannels.map((channel) => ({
  ...channel,
  name: localizeLinkText(channel.name, names[channel.url]),
}));

// Rendered on /community. Order follows editorial intent.
export const communityChannels: CommunityChannel[] = content.communityChannels.map((channel) => ({
  ...channel,
  name: localizeLinkText(channel.name, names[channel.url]),
  description: localizeLinkText(channel.description, descriptions[channel.url]),
}));
