import { QQ_COMMUNITY, SITE_ISSUES_URL, TELEGRAM_COMMUNITY } from "@/lib/community-links";
import type { ContentSection } from "@/lib/content-sections";
import {
  ASTRODX_APP_ISSUES_URL,
  ASTRODX_APP_STORE_URL,
  ASTRODX_RELEASES_URL,
  CHART_IMPORT_VIDEO_URL,
  wikiInstallUrl,
  wikiUrl,
} from "@/lib/resource-links";

type LinkCopy = { label: string; note: string };
type Qa = { q: string; a: string };

type GuideCopy = {
  install: {
    heading: string;
    intro: string;
    platforms: [ios: string, android: string];
    firstLaunch: string;
    appStoreNote: string;
    githubReleasesNote: string;
    wikiNote: string;
  };
  download: {
    heading: string;
    catalog: string;
    formatIntro: string;
    formats: [adx: string, zip: string, tarGz: string];
    bga: string;
    mobileSteps: [save: string, verify: string, release: string];
    cache: string;
    mirrors: string;
  };
  import: {
    heading: string;
    archive: string;
    platformSteps: [ios: string, android: string, desktop: string];
    progress: string;
    storage: string;
    video: LinkCopy;
    wikiIos: LinkCopy;
    wikiAndroid: LinkCopy;
  };
  troubleshooting: {
    heading: string;
    items: [slow: Qa, batches: Qa, missing: Qa, corrupt: Qa, invisible: Qa, android: Qa, ios: Qa, assets: Qa];
    contact: string;
    siteIssuesNote: string;
    appIssues: LinkCopy;
    qq: LinkCopy;
    telegram: LinkCopy;
  };
};

// Site locales are not Wiki language segments. Use only translations we know
// the official Wiki offers and disclose the fallback language in the link copy.
export function defineGuide(copy: GuideCopy, wiki: "zh" | "en" | "ja"): ContentSection[] {
  const { install, download, import: chartImport, troubleshooting } = copy;
  return [
    {
      id: "install",
      heading: install.heading,
      blocks: [
        { type: "p", text: install.intro },
        { type: "list", items: install.platforms },
        { type: "p", text: install.firstLaunch },
        {
          type: "links",
          items: [
            { label: "App Store", url: ASTRODX_APP_STORE_URL, note: install.appStoreNote },
            { label: "GitHub Releases", url: ASTRODX_RELEASES_URL, note: install.githubReleasesNote },
            { label: "AstroDX Wiki", url: wikiUrl(wiki), note: install.wikiNote },
          ],
        },
      ],
    },
    {
      id: "download",
      heading: download.heading,
      blocks: [
        { type: "p", text: download.catalog },
        { type: "p", text: download.formatIntro },
        { type: "list", items: download.formats },
        { type: "p", text: download.bga },
        { type: "steps", items: download.mobileSteps },
        { type: "p", text: download.cache },
        { type: "p", text: download.mirrors },
      ],
    },
    {
      id: "import",
      heading: chartImport.heading,
      blocks: [
        { type: "p", text: chartImport.archive },
        { type: "steps", items: chartImport.platformSteps },
        { type: "p", text: chartImport.progress },
        { type: "p", text: chartImport.storage },
        {
          type: "links",
          items: [
            { ...chartImport.video, url: CHART_IMPORT_VIDEO_URL },
            { ...chartImport.wikiIos, url: wikiInstallUrl(wiki, "ios") },
            { ...chartImport.wikiAndroid, url: wikiInstallUrl(wiki, "android") },
          ],
        },
      ],
    },
    {
      id: "troubleshooting",
      heading: troubleshooting.heading,
      blocks: [
        { type: "qa", items: troubleshooting.items },
        { type: "p", text: troubleshooting.contact },
        {
          type: "links",
          items: [
            { label: "GitHub Issues", url: SITE_ISSUES_URL, note: troubleshooting.siteIssuesNote },
            { ...troubleshooting.appIssues, url: ASTRODX_APP_ISSUES_URL },
            { ...troubleshooting.qq, url: QQ_COMMUNITY },
            { ...troubleshooting.telegram, url: TELEGRAM_COMMUNITY },
          ],
        },
      ],
    },
  ];
}
