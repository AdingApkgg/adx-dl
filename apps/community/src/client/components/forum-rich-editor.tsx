import { Markdown } from "@tiptap/markdown";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { m } from "@/paraglide/messages.js";
import { safeMarkdownHref } from "@/shared/markdown-link";
import type { ForumRichFieldProps } from "./forum-rich-field";

const extensions = [
  StarterKit.configure({
    underline: false,
    heading: { levels: [2, 3] },
    link: { openOnClick: false, autolink: false, linkOnPaste: false, isAllowedUri: value => !!safeMarkdownHref(value) },
  }),
  Markdown.configure({ markedOptions: { gfm: true } }),
];

function plainDocument(body: string) {
  return {
    type: "doc",
    content: body.replace(/\r\n?/gu, "\n").split("\n").map(text => ({
      type: "paragraph",
      ...(text ? { content: [{ type: "text", text }] } : {}),
    })),
  };
}

function content(body: string, mode: ForumRichFieldProps["mode"]) {
  return mode === "plain" ? plainDocument(body) : body;
}

export default function ForumRichEditor({ body, mode, label, disabled, onChange }: ForumRichFieldProps) {
  const [link, setLink] = useState<string | null>(null);
  const current = useRef({ body, mode });
  const editor = useEditor({
    extensions,
    content: content(body, mode),
    contentType: mode === "markdown" ? "markdown" : "json",
    editable: !disabled,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class: "community-markdown community-forum-rich-content w-full px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
        role: "textbox",
        "aria-label": label,
        "aria-multiline": "true",
      },
    },
    onUpdate({ editor }) {
      const next = editor.getMarkdown();
      current.current = { body: next, mode: "markdown" };
      onChange(next);
    },
  });
  useEffect(() => { editor?.setEditable(!disabled, false); }, [disabled, editor]);
  useEffect(() => {
    if (!editor || (current.current.body === body && current.current.mode === mode)) return;
    current.current = { body, mode };
    editor.commands.setContent(content(body, mode), {
      contentType: mode === "markdown" ? "markdown" : "json",
      emitUpdate: false,
    });
  }, [editor, body, mode]);
  const selections = useEditorState({
    editor,
    selector: ({ editor }) => editor ? {
      active: Object.fromEntries(tools().map(item => [item.key, item.active?.(editor) ?? false])),
      undo: editor.can().undo(),
      redo: editor.can().redo(),
      link: editor.isActive("link"),
    } : null,
  });
  if (!editor) return <p className="rounded-lg border p-3 text-base text-muted-foreground" role="status">{m.forum_editor_loading()}</p>;

  const href = link === null ? undefined : safeMarkdownHref(link);
  function applyLink() {
    if (!editor || !href) return;
    if (editor.state.selection.empty && !editor.isActive("link")) {
      editor.chain().focus().insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    }
    setLink(null);
  }
  return <div className="community-forum-rich overflow-hidden rounded-lg border bg-background">
    <div className="community-forum-rich-toolbar" role="group" aria-label={m.forum_editor_toolbar()}>
      {tools().map(item => <Button key={item.key} type="button" variant="ghost" size="sm" disabled={disabled}
        aria-pressed={selections?.active[item.key] ?? false} onClick={() => item.run(editor)}>{item.label}</Button>)}
      <Button type="button" variant="ghost" size="sm" disabled={disabled} aria-expanded={link !== null}
        onClick={() => setLink(link === null ? editor.getAttributes("link").href ?? "" : null)}>{m.forum_editor_link()}</Button>
      <Button type="button" variant="ghost" size="sm" disabled={disabled || !selections?.undo} onClick={() => editor.chain().focus().undo().run()}>{m.forum_editor_undo()}</Button>
      <Button type="button" variant="ghost" size="sm" disabled={disabled || !selections?.redo} onClick={() => editor.chain().focus().redo().run()}>{m.forum_editor_redo()}</Button>
    </div>
    {link !== null ? <div className="flex flex-wrap items-end gap-2 border-b p-2">
      <label className="grid min-w-0 flex-1 gap-1 text-base">{m.forum_editor_link_url()}<Input type="text" value={link}
        disabled={disabled} onChange={event => setLink(event.target.value)} onKeyDown={event => {
          if (event.key === "Enter") { event.preventDefault(); applyLink(); }
          if (event.key === "Escape") { event.preventDefault(); setLink(null); editor.commands.focus(); }
        }} /></label>
      <Button type="button" size="sm" disabled={disabled || !href} onClick={applyLink}>{m.forum_editor_apply_link()}</Button>
      {selections?.link ? <Button type="button" variant="outline" size="sm" disabled={disabled}
        onClick={() => { editor.chain().focus().extendMarkRange("link").unsetLink().run(); setLink(null); }}>{m.forum_editor_remove_link()}</Button> : null}
    </div> : null}
    <EditorContent editor={editor} />
  </div>;
}

function tools(): { key: string; label: string; active?: (editor: Editor) => boolean; run: (editor: Editor) => void }[] {
  return [
    { key: "bold", label: m.forum_editor_bold(), active: e => e.isActive("bold"), run: e => { e.chain().focus().toggleBold().run(); } },
    { key: "italic", label: m.forum_editor_italic(), active: e => e.isActive("italic"), run: e => { e.chain().focus().toggleItalic().run(); } },
    { key: "strike", label: m.forum_editor_strike(), active: e => e.isActive("strike"), run: e => { e.chain().focus().toggleStrike().run(); } },
    { key: "heading", label: m.forum_editor_heading(), active: e => e.isActive("heading", { level: 2 }), run: e => { e.chain().focus().toggleHeading({ level: 2 }).run(); } },
    { key: "bulletList", label: m.forum_editor_bullet(), active: e => e.isActive("bulletList"), run: e => { e.chain().focus().toggleBulletList().run(); } },
    { key: "orderedList", label: m.forum_editor_numbered(), active: e => e.isActive("orderedList"), run: e => { e.chain().focus().toggleOrderedList().run(); } },
    { key: "blockquote", label: m.forum_editor_quote(), active: e => e.isActive("blockquote"), run: e => { e.chain().focus().toggleBlockquote().run(); } },
    { key: "code", label: m.forum_editor_code(), active: e => e.isActive("code"), run: e => { e.chain().focus().toggleCode().run(); } },
    { key: "codeBlock", label: m.forum_editor_code_block(), active: e => e.isActive("codeBlock"), run: e => { e.chain().focus().toggleCodeBlock().run(); } },
  ];
}
