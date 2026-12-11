import { getLicenseCopy } from "@/components/site/license-view";
import { getLive2DCopy } from "@/components/site/live2d/live2d-copy";
import { TEAM_PATH, teamCopy } from "@/lib/team-content";
import type { Metadata } from "next";
import { chartPreviewDescription, chartPreviewSeoTitle } from "./chart-preview-copy";

import {
  buildChartDescription,
  formatEntryArtist,
  formatEntrySubcategory,
  formatEntryTitle,
  genreLabel,
  type CatalogEntry,
} from "@/lib/catalog-shared";
import {
  buildLocalePath,
  getDeploymentLocale,
  getDictionary,
  getStaticPageMetadata,
  locales,
  type Locale,
  type StaticPageMetadataKey,
} from "@/lib/i18n";
import { entrySlug } from "@/lib/route-slug";
import { buildPublishedLanguageAlternates, resolveSiteUrl } from "@/lib/site-url";

const siteUrl = resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
const openGraphImageUrl = `${siteUrl}/opengraph-image.png`;
const homeOpenGraphImageUrl = `${siteUrl}/opengraph-home-v2.png`;
/**
 * The site name is locale-owned: the title suffix, og:site_name and the header
 * lockup all read the same value, so an English page no longer suffixes a
 * Chinese brand name onto an English title.
 */
function siteName(locale: Locale): string {
  return getDictionary(locale).siteName;
}
const robots = {
  index: true,
  follow: true,
} as const;

/** For pages that exist for developers, not for search results. */
const noIndexRobots = {
  index: false,
  follow: false,
} as const;

const ogLocaleMap: Record<Locale, string> = {
  zh: "zh_CN",
  en: "en_US",
  ja: "ja_JP",
  zht: "zh_TW",
  id: "id_ID",
  vi: "vi_VN",
  ko: "ko_KR",
  ms: "ms_MY",
  fil: "fil_PH",
};

type OpenGraphType = "website" | "music.song";

type PageMetadataOptions = {
  locale: Locale;
  pathname: string;
  title: string;
  description: string;
  keywords: string[];
  image?: string;
  imageAlt?: string;
  ogType?: OpenGraphType;
  /** Defaults to indexable; pass `false` for developer-facing pages. */
  indexable?: boolean;
};

const staticSeoTitles: Partial<Record<Locale, Record<StaticPageMetadataKey, string>>> = {
  zh: {
    home: "INOTE 谱面资料站与下载入口",
    charts: "INOTE 谱面浏览与下载目录",
  },
  en: {
    home: "INOTE Chart Archive, Browser and Download Portal",
    charts: "INOTE Chart Browser and Download Catalog",
  },
  ja: {
    home: "INOTE 譜面アーカイブとダウンロード入口",
    charts: "INOTE 譜面一覧とダウンロードカタログ",
  },
};

const licensePageMetadata: Partial<Record<Locale, { title: string; description: string }>> = {
  zh: {
    title: "INOTE 谱面资源许可、来源与使用说明",
    description:
      "说明 INOTE 谱面资源的目录索引来源、谱面与媒体资源权利归属、站点代码与数据的使用边界，以及 AstroDX 和 maimai 相关内容的非官方性质。",
  },
  en: {
    title: "INOTE Chart Catalog License, Sources and Usage Notes",
    description:
      "Explains the INOTE chart catalog sources, ownership of chart and media assets, usage boundaries for site data, and the archive's unofficial relationship to AstroDX and maimai.",
  },
  ja: {
    title: "INOTE 譜面カタログのライセンス、出典、利用案内",
    description:
      "INOTE 譜面カタログの出典、譜面とメディア素材の権利帰属、サイトデータの利用範囲、AstroDX と maimai に対する非公式の位置づけを説明します。",
  },
};

function staticSeoTitle(locale: Locale, page: StaticPageMetadataKey, fallback: string): string {
  return staticSeoTitles[locale]?.[page] ?? fallback;
}

function buildCanonicalUrl(pathname: string, locale: Locale) {
  const canonicalPath = buildLocalePath(pathname, locale);
  return `${siteUrl}${canonicalPath === "/" && !getDeploymentLocale() ? "" : canonicalPath}`;
}

function buildAlternateLocales(locale: Locale): string[] {
  return locales.filter((value) => value !== locale).map((value) => ogLocaleMap[value]);
}

function buildDetailKeywords(locale: Locale, entry: CatalogEntry) {
  return [
    "AstroDX",
    siteName(locale),
    formatEntryTitle(entry, locale),
    formatEntryArtist(entry, locale),
    formatEntrySubcategory(entry),
    ...(entry.genre ? [genreLabel(entry, locale)] : []),
    "maimai",
  ].filter(Boolean);
}

function buildChartDetailSeoTitle(locale: Locale, entry: CatalogEntry): string {
  const title = formatEntryTitle(entry, locale);

  if (locale === "zh") {
    return `${title} INOTE 谱面资料与下载`;
  }
  if (locale === "ja") {
    return `${title} INOTE 譜面情報とダウンロード`;
  }
  return locale === "en"
    ? `${title} INOTE Chart Details and Download`
    : `${title} — ${getDictionary(locale).detail.aboutChart}`;
}

function buildGuestbookSeoTitle(locale: Locale): string {
  if (locale === "zh") {
    return "INOTE 玩家留言板与反馈";
  }
  if (locale === "ja") {
    return "INOTE プレイヤーのゲストブックとフィードバック";
  }
  return locale === "en" ? "INOTE Player Guestbook and Feedback" : getDictionary(locale).guestbook.title;
}

function buildLinksSeoTitle(locale: Locale): string {
  if (locale === "zh") {
    return "maimai 与 AstroDX 友情链接资源";
  }
  if (locale === "ja") {
    return "maimai と AstroDX の関連リンク集";
  }
  return locale === "en" ? "maimai and AstroDX Community Links" : getDictionary(locale).links.title;
}

function buildCommunitySeoTitle(locale: Locale): string {
  if (locale === "zh") {
    return "AstroDX 玩家社区与交流群组";
  }
  if (locale === "ja") {
    return "AstroDX プレイヤーコミュニティと交流グループ";
  }
  return locale === "en" ? "AstroDX Player Community and Groups" : getDictionary(locale).community.title;
}

function buildDonateSeoTitle(locale: Locale): string {
  if (locale === "zh") {
    return "捐赠支持 INOTE 谱面资源";
  }
  if (locale === "ja") {
    return "INOTE 譜面アーカイブへの寄付・サポート";
  }
  return locale === "en" ? "Support the INOTE Chart Archive" : getDictionary(locale).donate.title;
}

function buildAboutSeoTitle(locale: Locale): string {
  if (locale === "zh") {
    return "关于 INOTE 谱面资源";
  }
  if (locale === "ja") {
    return "INOTE 譜面アーカイブについて";
  }
  return locale === "en" ? "About the INOTE Chart Archive" : getDictionary(locale).about.title;
}

function buildGuideSeoTitle(locale: Locale): string {
  if (locale === "zh") {
    return "AstroDX 安装、下载与导入谱面指南";
  }
  if (locale === "ja") {
    return "AstroDX のインストール・ダウンロード・譜面導入ガイド";
  }
  return locale === "en" ? "AstroDX Install, Download and Chart Import Guide" : getDictionary(locale).guide.title;
}

function buildMusicSeoTitle(locale: Locale): string {
  if (locale === "zh") {
    return "INOTE 谱面音乐库与版本歌单";
  }
  if (locale === "ja") {
    return "INOTE 譜面のミュージックライブラリとバージョン別プレイリスト";
  }
  return locale === "en" ? "INOTE Music Library and Version Playlists" : getDictionary(locale).music.title;
}

function buildChangelogSeoTitle(locale: Locale): string {
  if (locale === "zh") {
    return "INOTE 谱面收录更新日志";
  }
  if (locale === "ja") {
    return "INOTE 譜面の収録更新履歴";
  }
  return locale === "en" ? "INOTE Chart Archive Changelog" : getDictionary(locale).changelog.title;
}

function buildNoticesSeoTitle(locale: Locale): string {
  if (locale === "zh") {
    return "INOTE 谱面资源站点公告";
  }
  if (locale === "ja") {
    return "INOTE 譜面アーカイブのお知らせ";
  }
  return locale === "en" ? "INOTE Chart Archive Site Notices" : getDictionary(locale).notices.title;
}

function buildVersionsSeoTitle(locale: Locale): string {
  if (locale === "zh") {
    return "maimai DX 版本谱面浏览";
  }
  if (locale === "ja") {
    return "maimai DX バージョン別譜面一覧";
  }
  return locale === "en" ? "maimai DX Version Chart Browser" : getDictionary(locale).versions.title;
}

export function buildPageMetadata({
  locale,
  pathname,
  title,
  description,
  keywords,
  image,
  imageAlt,
  ogType = "website",
  indexable = true,
}: PageMetadataOptions): Metadata {
  const canonicalUrl = buildCanonicalUrl(pathname, locale);
  const fullTitle = `${title} | ${siteName(locale)}`;
  const ogImage = { url: image ?? openGraphImageUrl, alt: imageAlt ?? fullTitle };

  return {
    metadataBase: new URL(siteUrl),
    title: fullTitle,
    description,
    keywords,
    robots: indexable ? robots : noIndexRobots,
    alternates: {
      canonical: canonicalUrl,
      languages: buildPublishedLanguageAlternates(pathname),
    },
    openGraph: {
      type: ogType,
      title: fullTitle,
      description,
      url: canonicalUrl,
      siteName: siteName(locale),
      locale: ogLocaleMap[locale],
      alternateLocale: buildAlternateLocales(locale),
      images: [ogImage],
    },
    twitter: {
      card: "summary_large_image",
      title: fullTitle,
      description,
      images: [ogImage],
    },
  };
}

export function buildLocalizedPageMetadata(
  locale: Locale,
  page: StaticPageMetadataKey
): Metadata {
  const pageMetadata = getStaticPageMetadata(locale)[page];

  return buildPageMetadata({
    locale,
    pathname: pageMetadata.pathname,
    title: staticSeoTitle(locale, page, pageMetadata.title),
    description: pageMetadata.description,
    keywords: pageMetadata.keywords,
  });
}

export function buildHomePageMetadata(locale: Locale): Metadata {
  const pageMetadata = getStaticPageMetadata(locale).home;

  return buildPageMetadata({
    locale,
    pathname: pageMetadata.pathname,
    title: staticSeoTitle(locale, "home", pageMetadata.title),
    description: pageMetadata.description,
    keywords: pageMetadata.keywords,
    image: homeOpenGraphImageUrl,
  });
}

export function buildChartsPageMetadata(locale: Locale): Metadata {
  return buildLocalizedPageMetadata(locale, "charts");
}

export function buildGuestbookPageMetadata(locale: Locale): Metadata {
  const dictionary = getDictionary(locale);
  const guestbook = dictionary.guestbook;
  return buildPageMetadata({
    locale,
    pathname: "/comments",
    title: buildGuestbookSeoTitle(locale),
    description: dictionary.seo.guestbook,
    keywords: ["AstroDX", siteName(locale), guestbook.title, "guestbook", "留言板", "comments"],
  });
}

export function buildLinksPageMetadata(locale: Locale): Metadata {
  const dictionary = getDictionary(locale);
  const links = dictionary.links;
  return buildPageMetadata({
    locale,
    pathname: "/links",
    title: buildLinksSeoTitle(locale),
    description: dictionary.seo.links,
    keywords: ["AstroDX", siteName(locale), links.title, "maimai", "友情链接", "friend links"],
  });
}

export function buildCommunityPageMetadata(locale: Locale): Metadata {
  const dictionary = getDictionary(locale);
  const community = dictionary.community;
  return buildPageMetadata({
    locale,
    pathname: "/community",
    title: buildCommunitySeoTitle(locale),
    description: dictionary.seo.community,
    keywords: ["AstroDX", siteName(locale), community.title, "maimai", "QQ 群", "Telegram", "community"],
  });
}

export function buildDonatePageMetadata(locale: Locale): Metadata {
  const dictionary = getDictionary(locale);
  const donate = dictionary.donate;
  return buildPageMetadata({
    locale,
    pathname: "/donate",
    title: buildDonateSeoTitle(locale),
    description: dictionary.seo.donate,
    keywords: ["AstroDX", siteName(locale), donate.title, "WeChat Pay", "Alipay", "爱发电", "Patreon", "Ko-fi", "PayPal", "Liberapay", "USDT", "donate"],
  });
}

export function buildTeamPageMetadata(locale: Locale): Metadata {
  const copy = teamCopy(locale);
  return buildPageMetadata({
    locale,
    pathname: TEAM_PATH,
    title: copy.title,
    description: copy.intro,
    keywords: ["AstroDX", siteName(locale), copy.nav, copy.consensus],
  });
}

export function buildAboutPageMetadata(locale: Locale): Metadata {
  const dictionary = getDictionary(locale);
  return buildPageMetadata({
    locale,
    pathname: "/about",
    title: buildAboutSeoTitle(locale),
    description: dictionary.seo.about,
    keywords: ["AstroDX", siteName(locale), dictionary.about.title, "maimai", "关于", "about"],
  });
}

export function buildGuidePageMetadata(locale: Locale): Metadata {
  const dictionary = getDictionary(locale);
  return buildPageMetadata({
    locale,
    pathname: "/guide",
    title: buildGuideSeoTitle(locale),
    description: dictionary.seo.guide,
    keywords: [
      "AstroDX",
      siteName(locale),
      dictionary.guide.title,
      "maimai",
      "安装",
      "导入谱面",
      "install",
      "import charts",
      "troubleshooting",
    ],
  });
}

export function buildMusicPageMetadata(locale: Locale): Metadata {
  const dictionary = getDictionary(locale);
  return buildPageMetadata({
    locale,
    pathname: "/music",
    title: buildMusicSeoTitle(locale),
    description: dictionary.seo.music,
    keywords: [
      "AstroDX",
      siteName(locale),
      dictionary.music.title,
      "maimai",
      "歌单",
      "playlist",
      "music",
    ],
  });
}

export function buildChangelogPageMetadata(locale: Locale): Metadata {
  const dictionary = getDictionary(locale);
  return buildPageMetadata({
    locale,
    pathname: "/changelog",
    title: buildChangelogSeoTitle(locale),
    description: dictionary.seo.changelog,
    keywords: [
      "AstroDX",
      siteName(locale),
      dictionary.changelog.title,
      "maimai",
      "更新日志",
      "changelog",
      "new charts",
    ],
  });
}

export function buildNoticesPageMetadata(locale: Locale): Metadata {
  const dictionary = getDictionary(locale);
  return buildPageMetadata({
    locale,
    pathname: "/notices",
    title: buildNoticesSeoTitle(locale),
    description: dictionary.seo.notices,
    keywords: [
      "AstroDX",
      siteName(locale),
      dictionary.notices.title,
      "maimai",
      "公告",
      "notices",
      "announcements",
    ],
  });
}

function buildUiSeoTitle(locale: Locale): string {
  if (locale === "zh") {
    return "INOTE 谱面资源设计系统";
  }
  if (locale === "ja") {
    return "INOTE 譜面アーカイブのデザインシステム";
  }
  return locale === "en" ? "INOTE Chart Archive Design System" : getDictionary(locale).ui.title;
}

/**
 * The /ui showcase. Deliberately not indexed, not in the sitemap and not in the
 * nav: it documents the design system for whoever maintains the site, and a
 * chart archive's search presence should not be diluted with a component list.
 */
const live2dPageMetadata: Partial<Record<Locale, { title: string; description: string }>> = {
  zh: {
    title: "Live2D 看板娘",
    description: "INOTE 谱面资源的 Live2D 看板娘：换装、换人、一言与拍照，手机和触屏设备也能使用。",
  },
  en: {
    title: "Live2D Mascot",
    description:
      "The INOTE Chart Archive's Live2D mascot: outfits, characters, random quotes and photos, on phones and touch screens too.",
  },
  ja: {
    title: "Live2D 看板娘",
    description:
      "INOTE 譜面アーカイブの Live2D 看板娘。着替え・キャラ切替・ひとこと・撮影ができ、スマホやタッチ端末でも使えます。",
  },
};

// A plaything rather than content: kept out of the index like /ui.
export function buildLive2DPageMetadata(locale: Locale): Metadata {
  const page = live2dPageMetadata[locale] ?? getLive2DCopy(locale).page;
  return buildPageMetadata({
    locale,
    pathname: "/live2d",
    title: page.title,
    description: page.description,
    keywords: ["AstroDX", siteName(locale), "Live2D", "看板娘", "mascot"],
    indexable: false,
  });
}

export function buildUiPageMetadata(locale: Locale): Metadata {
  const dictionary = getDictionary(locale);
  return buildPageMetadata({
    locale,
    pathname: "/ui",
    title: buildUiSeoTitle(locale),
    description: dictionary.ui.description,
    keywords: ["AstroDX", siteName(locale), dictionary.ui.title, "design system", "UI"],
    indexable: false,
  });
}

export function buildChartDetailMetadata(locale: Locale, entry: CatalogEntry): Metadata {
  return buildPageMetadata({
    locale,
    pathname: `/charts/${entrySlug(entry)}`,
    title: buildChartDetailSeoTitle(locale, entry),
    description: buildChartDescription(entry, locale),
    keywords: buildDetailKeywords(locale, entry),
    image: entry.media.cover_url || openGraphImageUrl,
    imageAlt: formatEntryTitle(entry, locale),
    ogType: "music.song",
  });
}

export function buildVersionsPageMetadata(locale: Locale): Metadata {
  const dictionary = getDictionary(locale);
  const versions = dictionary.versions;
  return buildPageMetadata({
    locale,
    pathname: "/versions",
    title: buildVersionsSeoTitle(locale),
    description: dictionary.seo.versions,
    keywords: ["AstroDX", siteName(locale), versions.title, "maimai DX"],
  });
}

export function buildLicensePageMetadata(locale: Locale): Metadata {
  const meta = licensePageMetadata[locale] ?? getLicenseCopy(locale);

  return buildPageMetadata({
    locale,
    pathname: "/license",
    title: meta.title,
    description: meta.description,
    keywords: [
      "AstroDX",
      siteName(locale),
      "license",
      "usage notes",
      meta.title,
      "maimai",
    ],
  });
}


export function buildChartPreviewMetadata(locale: Locale, entry: CatalogEntry): Metadata {
  return buildPageMetadata({
    locale,
    pathname: `/preview/${encodeURIComponent(entrySlug(entry))}`,
    title: chartPreviewSeoTitle(entry, locale),
    description: chartPreviewDescription(entry, locale),
    keywords: [...buildDetailKeywords(locale, entry), "Chart Preview", getDictionary(locale).detail.chartPreview],
    image: entry.media.cover_url || openGraphImageUrl,
    imageAlt: formatEntryTitle(entry, locale),
  });
}
