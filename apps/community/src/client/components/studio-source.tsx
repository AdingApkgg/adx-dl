import { type CSSProperties, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { m } from "@/paraglide/messages.js";
import type { Edit } from "../author/studio-document";
import { Button } from "./ui/button";
import { ChevronDownIcon } from "./ui/icons";

const snippets = [",", "/", ",,,,", "{8}", "{16}", "{4}", "(120)", "1/5", "1b", "1h[4:1]", "1-5[4:1]", "B1", "C"];

function highlight(source: string) {
  if (source.length > 65_536) return;
  const fragments = source.split(/(&[\w \t]+?=|\|\|[^\n]*|\([\d.]+\)|\{[\d.]+\}|\[[\d.#:]+\]|[,/]+)/g);
  if (fragments.length > 12_000) return;
  return fragments.map((text, index) => index % 2
    ? <span key={index} data-token={text[0]}>{text}</span> : text);
}

export function revealCaret(field: HTMLTextAreaElement) {
  const style = getComputedStyle(field);
  const lineHeight = parseFloat(style.lineHeight);
  const line = field.value.slice(0, field.selectionStart).split("\n").length - 1;
  const top = line * lineHeight + parseFloat(style.paddingTop);
  if (top < field.scrollTop || top + lineHeight > field.scrollTop + field.clientHeight) {
    field.scrollTop = Math.max(0, top - field.clientHeight / 3);
  }
}

export function StudioSource({ source, offset, textarea, edit, onCursor, disabled }: {
  source: string;
  offset: number;
  textarea: RefObject<HTMLTextAreaElement | null>;
  edit(value: Edit, typed?: boolean): void;
  onCursor(offset: number): void;
  disabled: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const field = textarea.current;
    if (!field || typeof ResizeObserver === "undefined") return;
    // A keyboard or an expanded toolbar can shrink the text area after focus.
    const observer = new ResizeObserver(() => {
      if (field.clientHeight && document.activeElement === field) revealCaret(field);
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [textarea]);
  const activeLine = useMemo(() => {
    if (source.length > 65_536) return -1;
    let line = 0;
    for (let i = 0; i < offset; i++) if (source[i] === "\n") line++;
    return line;
  }, [source, offset]);
  const code = useRef<HTMLDivElement>(null);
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
  return <div className="simai-source-pane">
    <div className="simai-code" ref={code} dir="ltr" data-highlight={Boolean(formatted)}
      style={{ "--active-line": activeLine } as CSSProperties}>
      {lines && <div className="simai-lines" ref={numbers} aria-hidden="true">{lines}</div>}
      <div className="simai-text">
        {formatted && <pre aria-hidden="true" ref={tokens}>{formatted}{"\n"}</pre>}
        <textarea ref={textarea} value={source} readOnly={disabled} spellCheck={false} autoCapitalize="off"
          aria-label={m.studio_source()} wrap="off" autoCorrect="off" autoComplete="off"
          onScroll={({ currentTarget }) => {
            code.current?.style.setProperty("--source-scroll", `${currentTarget.scrollTop}px`);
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
    <div className="simai-symbols" data-expanded={expanded}>
      <div className="simai-snippets" role="group" aria-label={m.studio_insert()}>
        {snippets.map(text => <Button key={text} type="button" variant="secondary" size="sm" disabled={disabled}
          onMouseDown={event => event.preventDefault()} onClick={() => { insert(text); setExpanded(false); }}>{text}</Button>)}
      </div>
      <Button type="button" variant="ghost" size="icon" aria-expanded={expanded}
        onMouseDown={event => event.preventDefault()} onClick={() => setExpanded(!expanded)}
        aria-label={expanded ? m.studio_collapse_symbols() : m.studio_expand_symbols()}
        title={expanded ? m.studio_collapse_symbols() : m.studio_expand_symbols()}><ChevronDownIcon /></Button>
    </div>
  </div>;
}
