import type { Metadata } from "next";

import "../globals.css";
import { getRootRouteLocale } from "@/app/root-route-locale";
import { RootLayoutShell, rootViewport } from "@/app/root-layout-shell";
import { defaultLocale, getDictionary, getHtmlLang } from "@/lib/i18n";
import { resolveSiteUrl } from "@/lib/site-url";
import { webManifestPath } from "@/lib/web-manifest";

export const viewport = rootViewport;

const siteUrl = resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);
const siteDescription =
  "INOTE 谱面资源是非官方 AstroDX 谱面资料站，提供 maimai 风格谱面的目录索引、曲目信息、封面、难度、在线预览与下载入口。";

const metadataLocale = getRootRouteLocale();
const dictionary = getDictionary(metadataLocale);
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: metadataLocale === defaultLocale ? "INOTE 谱面资源 | INOTE 谱面资料站" : dictionary.siteNameLong,
  description: metadataLocale === defaultLocale ? siteDescription : dictionary.seo.home,
  manifest: webManifestPath(metadataLocale),
};

export default async function DefaultRootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = getRootRouteLocale();
  return (
    <RootLayoutShell lang={getHtmlLang(locale)} locale={locale}>
      {children}
    </RootLayoutShell>
  );
}
