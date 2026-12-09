import { useTheme } from "@astrodx/ui/theme";
import {
  CodeBlockIcon, CodeIcon, EyeIcon, LinkIcon, ListBulletsIcon, ListNumbersIcon,
  PencilSimpleIcon, QuotesIcon, TextBIcon, TextItalicIcon, TextStrikethroughIcon, type Icon,
} from "@phosphor-icons/react";
import MDEditor, { commands, type ICommand } from "@uiw/react-md-editor/nohighlight";
import "@uiw/react-md-editor/markdown-editor.css";

import { m } from "@/paraglide/messages.js";
import { MarkdownBody } from "./markdown-body";

function named(command: ICommand, label: string, ToolbarIcon?: Icon): ICommand {
  return {
    ...command,
    icon: ToolbarIcon ? <ToolbarIcon aria-hidden="true" size={14} /> : command.icon,
    buttonProps: { ...command.buttonProps, title: label, "aria-label": label },
  };
}

export default function ChartMarkdownEditor({ body, label, disabled, onChange }: {
  body: string;
  label: string;
  disabled: boolean;
  onChange(value: string): void;
}) {
  const { resolvedTheme } = useTheme();
  const toolbar = [
    named(commands.bold, m.forum_editor_bold(), TextBIcon),
    named(commands.italic, m.forum_editor_italic(), TextItalicIcon),
    named(commands.strikethrough, m.forum_editor_strike(), TextStrikethroughIcon),
    named(commands.title2, m.forum_editor_heading()), // This command displays a text label, not an icon.
    named(commands.link, m.forum_editor_link(), LinkIcon),
    named(commands.quote, m.forum_editor_quote(), QuotesIcon),
    named(commands.code, m.forum_editor_code(), CodeIcon),
    named(commands.codeBlock, m.forum_editor_code_block(), CodeBlockIcon),
    named(commands.unorderedListCommand, m.forum_editor_bullet(), ListBulletsIcon),
    named(commands.orderedListCommand, m.forum_editor_numbered(), ListNumbersIcon),
  ];

  return <div className="min-w-0 space-y-2">
    <p className="text-base font-medium">{label}</p>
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
        named(commands.codeEdit, m.discussion_edit(), PencilSimpleIcon),
        named(commands.codePreview, m.discussion_preview(), EyeIcon),
      ]}
      components={{
        preview: source => <section aria-label={m.discussion_preview()}><MarkdownBody body={source} /></section>,
      }}
    />
  </div>;
}
