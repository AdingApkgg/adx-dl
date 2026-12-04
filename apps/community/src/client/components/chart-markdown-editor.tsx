import { useTheme } from "@astrodx/ui/theme";
import MDEditor, { commands, type ICommand } from "@uiw/react-md-editor/nohighlight";
import "@uiw/react-md-editor/markdown-editor.css";

import { m } from "@/paraglide/messages.js";
import { MarkdownBody } from "./markdown-body";

function named(command: ICommand, label: string): ICommand {
  return { ...command, buttonProps: { ...command.buttonProps, title: label, "aria-label": label } };
}

export default function ChartMarkdownEditor({ body, label, disabled, onChange }: {
  body: string;
  label: string;
  disabled: boolean;
  onChange(value: string): void;
}) {
  const { resolvedTheme } = useTheme();
  const toolbar = [
    named(commands.bold, m.forum_editor_bold()),
    named(commands.italic, m.forum_editor_italic()),
    named(commands.strikethrough, m.forum_editor_strike()),
    named(commands.title2, m.forum_editor_heading()),
    named(commands.link, m.forum_editor_link()),
    named(commands.quote, m.forum_editor_quote()),
    named(commands.code, m.forum_editor_code()),
    named(commands.codeBlock, m.forum_editor_code_block()),
    named(commands.unorderedListCommand, m.forum_editor_bullet()),
    named(commands.orderedListCommand, m.forum_editor_numbered()),
  ];

  return <div className="min-w-0 space-y-2">
    <p className="text-sm font-medium">{label}</p>
    <MDEditor
      data-color-mode={resolvedTheme}
      value={body}
      onChange={value => onChange(value ?? "")}
      disabled={disabled}
      preview="edit"
      enableScroll={false}
      height={176}
      visibleDragbar={false}
      textareaProps={{ "aria-label": label, maxLength: 4000 }}
      commands={toolbar}
      extraCommands={[
        named(commands.codeEdit, m.discussion_edit()),
        named(commands.codePreview, m.discussion_preview()),
      ]}
      components={{
        preview: source => <section aria-label={m.discussion_preview()}><MarkdownBody body={source} /></section>,
      }}
    />
  </div>;
}
