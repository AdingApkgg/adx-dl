import { useState } from "react";
import { m } from "@/paraglide/messages.js";
import type { StudioCell, StudioTrack } from "../author/studio-analysis";
import { type Edit, extendGrid, gridCell, type NoteTool, openingClock, setOpeningClock, toggleNote, tools } from "../author/studio-document";
import { Input } from "./ui/input";
import { Button } from "./ui/button";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "./ui/icons";

const lanes = [1, 2, 3, 4, 5, 6, 7, 8];
const symbols = { Tap: "●", Hold: "▬", Break: "✦", Touch: "◆" };

export function StudioGrid({ track, cell, source, disabled, edit, locate }: {
  track: StudioTrack;
  cell?: StudioCell;
  source: string;
  disabled: boolean;
  edit(value: Edit): void;
  locate(cell: StudioCell, showSource?: boolean): void;
}) {
  const [tool, setTool] = useState<NoteTool>("Tap");
  const last = track.cells.at(-1);
  const count = track.cells.length - (last && /^E,?$/.test(source.slice(last.start, last.end).trim()) ? 1 : 0);
  const current = cell ? Math.min(count - 1, track.cells.indexOf(cell)) : 0;
  const start = Math.floor(Math.max(0, current) / 8) * 8;
  const columns = track.cells.slice(start, Math.min(count, start + 8)).map(point => ({
    point, grid: gridCell(source, point),
  }));
  const clock = openingClock(source, track.start);
  const extension = extendGrid(source, track.end);
  return <div className="simai-grid">
    {clock && <form className="simai-clock simai-row" key={`${track.difficulty}-${clock.bpm}-${clock.divisor}`}
      onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const next = setOpeningClock(source, clock, String(fields.get("bpm")), String(fields.get("divisor")));
        if (!disabled && next) edit(next);
      }}>
      <label>{m.studio_bpm()}<Input name="bpm" type="number" required min="0.001" step="any" defaultValue={clock.bpm} /></label>
      <label>{m.studio_division()}<Input name="divisor" type="number" required min="1" step="1" defaultValue={clock.divisor} /></label>
      <Button type="submit" variant="outline" disabled={disabled}>{m.studio_clock_apply()}</Button>
    </form>}
    <div className="simai-row">
      {tools.map(mode => <button type="button" key={mode} data-mode={mode}
        aria-pressed={mode === tool} onClick={() => setTool(mode)}>
        <span aria-hidden="true">{symbols[mode]}</span> {mode}
      </button>)}
    </div>
    <div className="simai-grid-controls">
      <Button type="button" variant="ghost" disabled={disabled || !start} aria-label={m.chart_previous()}
        onClick={() => locate(track.cells[start - 8])}><ChevronLeftIcon /></Button>
      <span>{count ? `${start + 1}–${start + columns.length} / ${count}` : "0"}</span>
      <Button type="button" variant="ghost" disabled={disabled || start + 8 >= count} aria-label={m.chart_next()}
        onClick={() => locate(track.cells[start + 8])}><ChevronRightIcon /></Button>
      <Button type="button" variant="outline" disabled={disabled || !extension}
        onClick={() => { if (extension) edit(extension); }}><PlusIcon />{m.studio_append()}</Button>
    </div>
    <div className="simai-matrix" dir="ltr">
      <div className="simai-lanes" aria-hidden="true"><span>#</span>{lanes.map(lane => <span key={lane}>{lane}</span>)}</div>
      {columns.map(({ point, grid }, i) => <div key={start + i} className="simai-column" data-active={current === start + i}>
        <button type="button" className="simai-column-time" title={`${point.seconds.toFixed(3)} s`}
          disabled={disabled} onClick={() => locate(point, !grid)}>{start + i + 1}</button>
        {grid ? lanes.map(lane => {
          const note = grid.notes.find(entry => entry.lane === lane);
          return <button type="button" key={lane} data-mode={note?.tool}
            disabled={disabled} aria-pressed={!!note}
            aria-label={m.studio_note({ index: start + i + 1, lane, note: note?.text ?? tool })}
            onClick={() => edit(toggleNote(source, grid, lane, tool))}>
            {note ? symbols[note.tool] : ""}
          </button>;
        }) : <button type="button" className="simai-complex" disabled={disabled} onClick={() => locate(point, true)}
          title={m.studio_locked()}>{source.slice(point.start, point.end).trim().slice(0, 28)}</button>}
      </div>)}
    </div>
    <p className="simai-hint">{m.studio_grid_hint()}</p>
    {columns.some(column => !column.grid) ? <p className="simai-hint">{m.studio_locked()}</p> : null}
  </div>;
}
