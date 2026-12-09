import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server.edge";

import { avatarColor, compactAvatarUrl } from "@/shared/avatar";

import { Avatar } from "./avatar";

describe("Avatar", () => {
  test("Kumo 头像保留按用户区分的背景和本地化首字", () => {
    const html = renderToStaticMarkup(<Avatar id="abc2345678" name="阿丁" size={64} />);

    expect(html).toContain("community-kumo-avatar");
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain(`background-color:${avatarColor("abc2345678")}`);
    expect(html).toContain(">阿</span>");
  });

  // 昵称是用户写的：React 会转义，不会变成标签。
  test("昵称里的尖括号被转义", () => {
    const html = renderToStaticMarkup(<Avatar id="abc2345678" name="<script>" />);

    expect(html).toContain("&lt;</span>");
    expect(html).not.toContain("<script>");
  });

  test("公开 CAS 头像优先 AVIF，保留同一尺寸的 WebP 回退", () => {
    const digest = "a".repeat(64);
    const html = renderToStaticMarkup(<Avatar id="u" name="阿丁" size={80} image={compactAvatarUrl(digest)} />);

    expect(html).toContain("width:80px;height:80px");
    expect(html).toContain("<picture>");
    expect(html).toContain(`srcSet="${compactAvatarUrl(digest, "avif")}"`);
    expect(html).toContain(`src="${compactAvatarUrl(digest)}"`);
    expect(html).toContain('width="80"');
    expect(html).toContain('height="80"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('decoding="async"');
  });

  test("外部图片直接使用原 URL", () => {
    const html = renderToStaticMarkup(<Avatar id="u" name="阿丁" size={28} image="https://example.test/avatar.png" priority />);

    expect(html).toContain('src="https://example.test/avatar.png"');
    expect(html).toContain('width="28"');
    expect(html).toContain('loading="eager"');
    expect(html).not.toContain("<picture>");
  });
});
