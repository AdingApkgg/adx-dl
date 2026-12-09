import { lazy, Suspense } from "react";

import { m } from "@/paraglide/messages.js";

const ForumEditor = lazy(() => import("./forum-rich-editor"));

export type ForumRichFieldProps = {
  body: string;
  mode: "markdown" | "plain";
  label: string;
  disabled: boolean;
  onChange(value: string): void;
};

export function ForumRichField(props: ForumRichFieldProps) {
  return <Suspense fallback={<p className="rounded-lg border p-3 text-base text-muted-foreground" role="status">{m.forum_editor_loading()}</p>}>
    <ForumEditor {...props} />
  </Suspense>;
}
