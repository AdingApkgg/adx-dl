import { type CSSProperties, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { m } from "@/paraglide/messages.js";
import type { Edit } from "../author/studio-document";
import { Button } from "./ui/button";
import { ChevronDownIcon, FileIcon } from "./ui/icons";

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
  const prefix = field.value.slice(field.value.lastIndexOf("\n", field.selectionStart - 1) + 1, field.selectionStart);
  if (field.scrollWidth > field.clientWidth) {
    const measure = document.createElement("canvas").getContext("2d");
    if (measure) {
      measure.font = style.font;
      const x = measure.measureText(prefix.replaceAll("\t", "    ")).width + parseFloat(style.paddingLeft);
      if (x < field.scrollLeft || x + 24 > field.scrollLeft + field.clientWidth) {
        field.scrollLeft = Math.max(0, x - field.clientWidth / 3);
      }
    }
  }
  if (top < field.scrollTop || top + lineHeight > field.scrollTop + field.clientHeight) {
    field.scrollTop = Math.max(0, top - field.clientHeight / 3);
  }
}

export function StudioSource({ source, offset, textarea, edit, onCursor, onSeek, onInteract, disabled, raw, toggleRaw, following, empty, importSource }: {
  importSource(file: File): void;
  empty: boolean;
  raw: boolean;
  toggleRaw?(): void;
  following: boolean;
  onSeek(offset: number): void;
  onInteract(): void;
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
  const prefix = source.slice(source.lastIndexOf("\n", offset - 1) + 1, offset);
  const mark = following && activeLine >= 0 && /^[\x20-\x7e]*$/.test(prefix);
  const length = mark ? Math.min(36, source.slice(offset, offset + 36).split(/[,\n]/, 1)[0].length || 1) : 1;
  // A pointer release outside an unfocused textarea can restore its last
  // native selection. Reconcile it with the note chosen on the timeline
  // before the next keyboard or snippet input. A real selection stays intact.
  function restoreCaret(field: HTMLTextAreaElement) {
    if (field.selectionStart !== offset) field.setSelectionRange(offset, offset);
  }
  function insert(text: string) {
    const field = textarea.current!;
    if (document.activeElement !== field) restoreCaret(field);
    edit({ source: source.slice(0, field.selectionStart) + text + source.slice(field.selectionEnd),
      offset: field.selectionStart + text.length });
  }
  return <div className="simai-source-pane">
    <div className="simai-code" ref={code} dir="ltr" data-highlight={Boolean(formatted)}
      data-following={following} style={{ "--active-line": activeLine } as CSSProperties}>
      {empty && <p className="simai-hint">{m.studio_empty()}</p>}
      {lines && <div className="simai-lines" ref={numbers} aria-hidden="true">{lines}</div>}
      <div className="simai-text">
        {formatted && <pre aria-hidden="true" ref={tokens}>{formatted}{"\n"}</pre>}
        {mark && <span className="simai-current-note" aria-hidden="true"
          style={{ "--note-column": prefix.length, "--note-length": length } as CSSProperties} />}
        <textarea ref={textarea} value={source} readOnly={disabled} spellCheck={false} autoCapitalize="off"
          aria-label={m.studio_source()} wrap="off" autoCorrect="off" autoComplete="off"
          onScroll={({ currentTarget }) => {
            code.current?.style.setProperty("--source-scroll-x", `${currentTarget.scrollLeft}px`);
            code.current?.style.setProperty("--source-scroll", `${currentTarget.scrollTop}px`);
            if (numbers.current) numbers.current.scrollTop = currentTarget.scrollTop;
            if (tokens.current) {
              tokens.current.scrollTop = currentTarget.scrollTop;
              tokens.current.scrollLeft = currentTarget.scrollLeft;
            }
          }}
          onPaste={event => {
            if (raw || disabled) return;
            const text = event.clipboardData.getData("text/plain");
            if (!/^[ \t]*&[ \t]*inote_[1-7][ \t]*=/im.test(text)) return;
            // A complete document must never be nested inside &inote_N=.
            event.preventDefault();
            importSource(new File([text], "maidata.txt", { type: "text/plain" }));
          }}
          onFocus={event => restoreCaret(event.currentTarget)}
          onPointerDown={onInteract} onWheel={onInteract} onCompositionStart={onInteract}
          onClick={event => { if (event.ctrlKey || event.metaKey) onSeek(event.currentTarget.selectionStart); }}
          onKeyDown={event => { if (/^(Arrow|Page|Home|End)/.test(event.key)) onInteract(); }}
          onKeyUp={event => {
            if ((event.ctrlKey || event.metaKey) && event.key.startsWith("Arrow")) onSeek(event.currentTarget.selectionStart);
          }}
          onSelect={event => onCursor(event.currentTarget.selectionStart)}
          onChange={({ currentTarget }) => edit({ source: currentTarget.value, offset: currentTarget.selectionStart }, true)}
        />
      </div>
    </div>
    <div className="simai-symbols" data-expanded={expanded}>
      <div className="simai-snippets" role="group" aria-label={m.studio_insert()}>
        {toggleRaw && <Button type="button" variant={raw ? "default" : "outline"} size="sm" className="simai-file-mode"
          aria-pressed={raw} aria-label={m.studio_raw()} title={raw ? m.studio_body() : m.studio_raw()}
          onMouseDown={event => event.preventDefault()} onClick={toggleRaw}><FileIcon /><span>{m.studio_raw()}</span></Button>}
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
