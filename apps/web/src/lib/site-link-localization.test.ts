import { describe, expect, test } from "bun:test";

import community from "@content/community.json";
import donate from "@content/donate.json";
import links from "@content/friend-links.json";
import { communityChannels, contactChannels } from "@/lib/community-links";
import { donateMethods } from "@/lib/donate-links";
import { friendLinks } from "@/lib/friend-links";
import type { Locale } from "@/lib/i18n";
import { localizeLinkText } from "@/lib/site-link-localization";

const addedLocales = ["zht", "id", "vi", "ko", "ms", "fil"] as const satisfies readonly Locale[];
const lists = [
  ["donations", donate.methods, donateMethods],
  ["community", community.communityChannels, communityChannels],
  ["contact", community.contactChannels, contactChannels],
  ["friend links", links.links, friendLinks],
] as const;

describe("web link locales", () => {
  for (const [label, editable, rendered] of lists) {
    test(`${label} retain editor-owned URLs, order and text`, () => {
      expect(rendered.map(({ url }) => url)).toEqual(editable.map(({ url }) => url));
      editable.forEach((entry, index) => {
        expect(rendered[index]).toMatchObject(entry);
      });
    });

    test(`${label} expose all six additional locales`, () => {
      for (const entry of rendered) {
        for (const locale of addedLocales) {
          expect(entry.name).toHaveProperty(locale, expect.stringMatching(/\S/));
          if ("description" in entry) {
            expect(entry.description).toHaveProperty(locale, expect.stringMatching(/\S/));
          }
        }
      }
    });
  }

  test("site-written labels localize across contact, community and friend links", () => {
    const qqUrl = "https://qm.qq.com/q/xltNzTdL1u";
    expect(contactChannels.find(({ url }) => url === qqUrl)?.name).toMatchObject({
      zht: "QQ 交流群",
      id: "Grup QQ",
      vi: "Nhóm QQ",
      ko: "QQ 그룹",
      ms: "Kumpulan QQ",
      fil: "Grupo sa QQ",
    });
    expect(communityChannels.find(({ url }) => url === qqUrl)?.name).toEqual(
      contactChannels.find(({ url }) => url === qqUrl)?.name,
    );
    expect(friendLinks.find(({ url }) => url === "https://download.awmc.cc/")?.name).toMatchObject({
      zht: "AWMC 下載站",
      id: "Unduhan AWMC",
      vi: "Trang tải xuống AWMC",
      ko: "AWMC 다운로드",
      ms: "Muat turun AWMC",
      fil: "Mga download ng AWMC",
    });
  });

  test("curated descriptions are translated rather than falling back to English", () => {
    const descriptions = [
      donateMethods.find(({ url }) => url === "https://ko-fi.com/narusaka")?.description,
      communityChannels.find(({ url }) => url === "https://discord.gg/rYWgQJCemG")?.description,
      friendLinks.find(({ url }) => url === "https://simaihub.dev/")?.description,
    ];
    for (const description of descriptions) {
      for (const locale of addedLocales) {
        expect(description).toHaveProperty(locale, expect.stringMatching(/\S/));
        expect(description).not.toHaveProperty(locale, description?.en);
      }
    }
  });

  test("opaque names and links without an overlay keep their editor-owned English copy", () => {
    const base = { zh: "项目代号", en: "Project Codename", ja: "プロジェクト名" };
    expect(localizeLinkText(base)).toMatchObject(base);
    for (const locale of addedLocales) {
      expect(localizeLinkText(base)).toHaveProperty(locale, base.en);
      expect(localizeLinkText(base, "en")).toHaveProperty(locale, base.en);
    }
  });

  test("Liberapay keeps its brand name and locale-neutral destination", () => {
    const method = donateMethods.find(({ name }) => name.en === "Liberapay");
    expect(method?.url).toBe("https://liberapay.com/iii/");
    for (const locale of addedLocales) {
      expect(method?.name).toHaveProperty(locale, "Liberapay");
      expect(method?.description).toHaveProperty(locale, expect.stringMatching(/Liberapay/));
      expect(method?.description).not.toHaveProperty(locale, method?.description.en);
    }
  });
});
