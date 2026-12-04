export function safeMarkdownHref(value: string): string | undefined {
  const href = value.trim();
  if (!href || /[\\\u0000-\u0020\u007f]/u.test(href)) return;
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  try {
    const url = new URL(href);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) return url.href;
  } catch {
    // Relative destinations must start with a single slash.
  }
}
