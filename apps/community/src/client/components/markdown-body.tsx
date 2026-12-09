import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { safeMarkdownHref } from "@/shared/markdown-link";
import { LimitedMarkdown } from "./limited-markdown";

const elements = ["p", "br", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "code",
  "a", "strong", "em", "del", "hr", "table", "thead", "tbody", "tr", "th", "td"];
const plugins: Parameters<typeof Markdown>[0]["remarkPlugins"] = [[remarkGfm, { singleTilde: false }]];

export function MarkdownBody({ body }: { body: string }) {
  return <div className="community-markdown min-w-0 text-base [overflow-wrap:anywhere]">
    <Markdown
      remarkPlugins={plugins}
      allowedElements={elements}
      skipHtml={false}
      urlTransform={url => safeMarkdownHref(url) ?? ""}
      components={{
        a: ({ href, children }) => href
          ? <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc">{children}</a>
          : <span>{children}</span>,
        table: ({ children }) => <div className="overflow-x-auto"><table>{children}</table></div>,
      }}
    >{body}</Markdown>
  </div>;
}

export function DiscussionBody({ body, format = "plain" }: { body: string | null; format?: "plain" | "limited_markdown" | "markdown" }) {
  if (!body) return null;
  if (format === "markdown") return <MarkdownBody body={body} />;
  if (format === "limited_markdown") return <LimitedMarkdown body={body} />;
  return <p className="whitespace-pre-wrap break-words text-base">{body}</p>;
}
