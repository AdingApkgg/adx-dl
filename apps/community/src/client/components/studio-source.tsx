import { type RefObject, useMemo, useRef } from "react";
import { m } from "@/paraglide/messages.js";
import type { Edit } from "../author/studio-document";
import { Button } from "./ui/button";

const snippets = ["(120)", "{4}", "{8}", "{16}", "1/5", "1b", "1h[4:1]", "1-5[4:1]", "B1", "C", ",", ",,,,"];

function highlight(source: string) {
  if (source.length > 65_536) return;
  const fragments = source.split(/(&[\w \t]+?=|\|\|[^\n]*|\([\d.]+\)|\{[\d.]+\}|\[[\d.#:]+\]|[,/]+)/g);
  if (fragments.length > 12_000) return;
  return fragments.map((text, index) => index % 2
    ? <span key={index} data-token={text[0]}>{text}</span> : text);
}

export function StudioSource({ source, textarea, edit, onCursor, disabled }: {
  source: string;
  textarea: RefObject<HTMLTextAreaElement | null>;
  edit(value: Edit, typed?: boolean): void;
  onCursor(offset: number): void;
  disabled: boolean;
}) {
  const numbers = useRef<HTMLDivElement>(null);
  const tokens = useRef<HTMLPreElement>(null);
  const lines = useMemo(() => {
    const count = source.split("\n", 5001).length;
    return count > 5000 ? "" : Array.from({ length: count }, (_, i) => i + 1).join("\n");
  }, [source]);
  const formatted = useMemo(() => highlight(source), [source]);
  function insert(text: string) {
    const field = textarea.current!;
    edit({ source: source.slice(0, field.selectionStart) + text + source.slice(field.selectionEnd),
      offset: field.selectionStart + text.length });
  }
  return <>
    <div className="simai-code" dir="ltr" data-highlight={Boolean(formatted)}>
      {lines && <div className="simai-lines" ref={numbers} aria-hidden="true">{lines}</div>}
      <div className="simai-text">
        {formatted && <pre aria-hidden="true" ref={tokens}>{formatted}{"\n"}</pre>}
        <textarea ref={textarea} value={source} readOnly={disabled} spellCheck={false} autoCapitalize="off"
          aria-label={m.studio_source()} wrap="off" autoCorrect="off" autoComplete="off"
          onScroll={({ currentTarget }) => {
            if (numbers.current) numbers.current.scrollTop = currentTarget.scrollTop;
            if (tokens.current) {
              tokens.current.scrollTop = currentTarget.scrollTop;
              tokens.current.scrollLeft = currentTarget.scrollLeft;
            }
          }}
          onSelect={event => onCursor(event.currentTarget.selectionStart)}
          onChange={({ currentTarget }) => edit({ source: currentTarget.value, offset: currentTarget.selectionStart }, true)}
        />
      </div>
    </div>
    <div className="simai-snippets" role="group" aria-label={m.studio_insert()}>
      {snippets.map(text => <Button key={text} type="button" variant="secondary" size="sm" disabled={disabled}
        onClick={() => insert(text)}>{text}</Button>)}
    </div>
  </>;
}
