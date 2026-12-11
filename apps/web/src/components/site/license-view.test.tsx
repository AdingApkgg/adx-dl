import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { getLicenseCopy, LicenseView } from "@/components/site/license-view";
import { contactChannels } from "@/lib/community-links";

test("translated license text preserves attribution and uses supported deed languages", () => {
  for (const [locale, title, deedCode, lang] of [
    ["zht", "授權、來源與使用說明", "zh-hant", "zh-Hant"],
    ["id", "Lisensi, Sumber, dan Ketentuan Penggunaan", "id", "id"],
    ["vi", "Giấy phép, nguồn và lưu ý sử dụng", "vi", "vi"],
    ["ko", "라이선스, 출처 및 이용 안내", "ko", "ko"],
    ["ms", "Lesen, Sumber dan Nota Penggunaan", "en", "en"],
    ["fil", "Lisensya, mga Pinagmulan at Paggamit", "en", "en"],
  ] as const) {
    const copy = getLicenseCopy(locale);
    expect(copy.title).toBe(title);
    expect(copy.description).not.toBe(getLicenseCopy("en").description);
    expect(copy.description).toBeTruthy();
    const html = renderToStaticMarkup(<LicenseView locale={locale} />);
    expect(html).toContain(`${title}</h1>`);
    expect(html).toContain(copy.intro);
    expect(html.match(/<h2\b/g)).toHaveLength(6);
    expect(html).toContain("INOTE 谱面资源 — https://adxdls.saop.cc");
    for (const channel of contactChannels) {
      expect(html).toContain(`href="${channel.url}"`);
    }
    const deed = (html.match(/<a\b[^>]*>/g) ?? []).find((tag) => tag.includes("creativecommons.org"));
    expect(deed).toContain(`href="https://creativecommons.org/licenses/by/4.0/deed.${deedCode}"`);
    expect(deed).toContain(`hrefLang="${lang}"`);
  }
});
