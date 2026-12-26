import { type CSSProperties, type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { m } from "@/paraglide/messages.js";
import type { StudioCell, StudioTrack } from "../author/studio-analysis";
import { cellCount, type Edit, extendGrid, gridCell, type NoteTool, tools } from "../author/studio-document";
import { Button } from "./ui/button";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "./ui/icons";

const lanes = [1, 2, 3, 4, 5, 6, 7, 8];
const symbols = { Tap: "●", Hold: "▬", Break: "✦", Touch: "◆" };

export function StudioGrid({ track, cell, source, disabled, pad, edit, locate, place }: {
  track: StudioTrack;
  cell?: StudioCell;
  source: string;
  disabled: boolean;
  pad: boolean;
  edit(value: Edit): void;
  locate(cell: StudioCell, showSource?: boolean): void;
  place(index: number, lane: number, tool: NoteTool, advance: boolean): void;
}) {
  const [tool, setTool] = useState<NoteTool>("Tap");
  const [advance, setAdvance] = useState(false);
  const [size, setSize] = useState(8);
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!root.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      // Leave room for the lane labels and 44 px targets beside a landscape preview.
      if (width > 0) setSize(width < 208 ? 2 : width < 400 ? 4 : 8);
    });
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [pad]);
  const count = cellCount(source, track);
  const current = Math.max(0, Math.min(count - 1, cell ? track.cells.indexOf(cell) : 0));
  const start = Math.floor(current / size) * size;
  const columns = track.cells.slice(start, Math.min(count, start + size)).map(point => ({
    point, grid: gridCell(source, point),
  }));
  const selected = columns[current - start];
  const previous = pad ? current - 1 : start - size;
  const next = pad ? current + 1 : start + size;
  const extension = extendGrid(source, track.end);

  function move(index: number) {
    if (!disabled && index >= 0 && index < count) locate(track.cells[index]);
  }
  function keys(event: KeyboardEvent) {
    if (disabled || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
    if (event.key === "ArrowLeft") move(current - 1);
    else if (event.key === "ArrowRight") move(current + 1);
    else if (/^[1-8]$/.test(event.key) && selected?.grid) {
      if (!event.repeat) place(current, Number(event.key), tool, pad && advance);
    } else return;
    event.preventDefault();
  }
  const style = { "--columns": size } as CSSProperties;
  const timeline = <div className="simai-grid-controls">
    <Button type="button" variant="outline" size="icon-touch" disabled={disabled || previous < 0}
      aria-label={pad ? m.studio_previous_cell() : m.chart_previous()} onClick={() => move(previous)}><ChevronLeftIcon /></Button>
    <span>{count ? `${pad ? current + 1 : `${start + 1}–${start + columns.length}`} / ${count}` : "0"}</span>
    <Button type="button" variant="outline" size="icon-touch" disabled={disabled || next >= count}
      aria-label={pad ? m.studio_next_cell() : m.chart_next()} onClick={() => move(next)}><ChevronRightIcon /></Button>
    <Button type="button" variant="outline" aria-label={m.studio_append()} title={m.studio_append()} disabled={disabled || !extension}
      onClick={() => { if (extension) edit(extension); }}><PlusIcon /><span>{m.studio_append()}</span></Button>
  </div>;

  return <div className="simai-grid" role="group" aria-label={pad ? m.studio_pad() : m.studio_grid()}
    onKeyDown={keys} data-pad={pad} data-page-size={size} style={style}>
    <div className="simai-tools" role="group" aria-label={m.studio_tool()}>
      {tools.map(mode => <button type="button" key={mode} data-mode={mode}
        aria-pressed={mode === tool} onClick={() => setTool(mode)}>
        <span aria-hidden="true">{symbols[mode]}</span> {mode}
      </button>)}
    </div>
    {pad ? <>
      <div ref={root} className="simai-beats" dir="ltr">
        {columns.map(({ point, grid }, i) => <button type="button" key={start + i} data-filled={!grid || !!grid.notes.length}
          aria-pressed={current === start + i} aria-label={m.studio_select_cell({ index: start + i + 1 })}
          disabled={disabled} onClick={() => locate(point)}>{start + i + 1}</button>)}
      </div>
      <div className="simai-pad-stage">
        <div className="simai-pad" dir="ltr">
          {lanes.map(lane => {
            const note = selected?.grid?.notes.find(item => item.lane === lane);
            const angle = (lane - .5) * Math.PI / 4;
            return <button type="button" key={lane} data-mode={note?.tool} disabled={disabled || !selected?.grid}
              style={{ left: `${50 + Math.sin(angle) * 38}%`, top: `${50 - Math.cos(angle) * 38}%` }}
              aria-label={m.studio_note({ index: current + 1, lane, note: note?.text ?? tool })}
              aria-pressed={!!note} onClick={() => place(current, lane, tool, advance)}>
              {lane}{note ? <span aria-hidden="true">{symbols[note.tool]}</span> : null}
            </button>;
          })}
          <div className="simai-pad-center">
            {selected && !selected.grid
              ? <button type="button" disabled={disabled} onClick={() => locate(selected.point, true)}>{m.studio_go_source()}</button>
              : <><span>{m.studio_timing()} {count ? current + 1 : "—"}</span>
                {selected?.grid?.notes.length ? <strong>{selected.grid.notes.map(note => note.text).join("/")}</strong>
                  : <span>{m.studio_empty_pad()}</span>}</>}
          </div>
        </div>
      </div>
      <div className="simai-step">
        <label><input type="checkbox" checked={advance} onChange={event => setAdvance(event.target.checked)} />{m.studio_auto_step()}</label>
        {timeline}
      </div>
    </> : <>
      {timeline}
      <div ref={root} className="simai-matrix" dir="ltr">
        <div className="simai-lanes" aria-hidden="true"><span>#</span>{lanes.map(lane => <span key={lane}>{lane}</span>)}</div>
        {columns.map(({ point, grid }, i) => <div key={start + i} className="simai-column" data-active={current === start + i}>
          <button type="button" className="simai-column-time" title={`${point.seconds.toFixed(3)} s`}
            disabled={disabled} onClick={() => locate(point, !grid)}>{start + i + 1}</button>
          {grid ? lanes.map(lane => {
            const note = grid.notes.find(entry => entry.lane === lane);
            return <button type="button" key={lane} data-mode={note?.tool}
              disabled={disabled} aria-pressed={!!note}
              aria-label={m.studio_note({ index: start + i + 1, lane, note: note?.text ?? tool })}
              onClick={() => place(start + i, lane, tool, false)}>
              {note ? symbols[note.tool] : ""}
            </button>;
          }) : <button type="button" className="simai-complex" disabled={disabled} onClick={() => locate(point, true)}
            title={m.studio_locked()}>{source.slice(point.start, point.end).trim().slice(0, 28)}</button>}
        </div>)}
      </div>
    </>}
  </div>;
}
