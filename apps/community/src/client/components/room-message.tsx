import { useState, type FormEvent } from "react";
import { Link } from "react-router";

import { Button } from "@/client/components/ui/button";
import { ChevronRightIcon } from "@/client/components/ui/icons";
import { Textarea } from "@/client/components/ui/textarea";
import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { ROOM_MESSAGE_MAX, ROOM_REACTIONS, type RoomEmoji, type RoomMessage, type RoomQuote } from "@/shared/room";
import { Avatar } from "./avatar";
import { useDiscussionTask } from "./discussion-ui";
import { ProfileObservationDetails } from "./profile-observation-details";
import { LocalTime } from "./local-time";
import { DiscussionBody } from "./markdown-body";

export function roomMessageHref(sequence: number) {
  return `${localizeHref("/room")}?at=${sequence}#room-message-${sequence}`;
}

export function RoomQuotePreview({ quote, link = false }: { quote: RoomQuote; link?: boolean }) {
  if (!quote.sender || quote.text === null) return <p className="text-base text-muted-foreground">{m.room_quote_unavailable()}</p>;
  const excerpt = <><span className="font-semibold">{quote.sender.name}</span><span className="line-clamp-2 whitespace-pre-wrap break-words">{quote.text}</span></>;
  return link
    ? <Link className="block min-h-9 rounded border-s-2 border-primary/60 bg-background/60 px-2 py-1 text-base hover:bg-muted" to={roomMessageHref(quote.sequence)} aria-label={m.room_open_quote({ name: quote.sender.name })}>{excerpt}</Link>
    : <div className="min-w-0 flex-1 border-s-2 border-primary/60 px-2 text-base">{excerpt}</div>;
}

export function RoomMessageRow({ message, active, onReply, onMention, onDelete, onEdit, onReaction, error }: {
  message: RoomMessage; active: boolean; onReply(): void; onMention?: () => void; onDelete?: () => void;
  onEdit(text: string, revision: number): Promise<void>; onReaction(emoji: RoomEmoji, enabled: boolean): Promise<void>;
  error(error: unknown): string;
}) {
  const { sender } = message;
  const [edit, setEdit] = useState<{ text: string; revision: number } | null>(null);
  const task = useDiscussionTask(error);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (edit && await task.run(() => onEdit(edit.text, edit.revision))) setEdit(null);
  }
  const length = edit ? [...edit.text.trim()].length : 0;
  const reactions = message.reactions ?? [];
  return <li id={`room-message-${message.sequence}`} tabIndex={-1} className={active ? "rounded-lg ring-2 ring-primary" : undefined}>
    <article className="community-room-message" data-own-message={message.authoredByMe || undefined}>
      <div className="community-room-message-avatar"><Avatar id={sender.publicId} image={sender.image} name={sender.name} size={32} /></div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <Link className="break-words text-base font-semibold underline-offset-2 hover:underline" to={localizeHref(`/u/${sender.publicId}`)}>{sender.name}</Link>
          <Link className="text-base text-muted-foreground hover:underline" to={roomMessageHref(message.sequence)} aria-label={m.room_open_message()}>
            <LocalTime value={message.createdAt} />
          </Link>
          {message.editedAt ? <span className="text-base text-muted-foreground">{m.room_edited()}</span> : null}
        </div>
        {message.replyTo ? <RoomQuotePreview quote={message.replyTo} link /> : null}
        {message.mentions?.length ? <div className="flex flex-wrap gap-1">{message.mentions.map(person => <Link key={person.publicId}
          className="max-w-full break-words rounded bg-background/80 px-2 py-1 text-base font-semibold text-primary hover:underline"
          to={localizeHref(`/u/${person.publicId}`)}>@{person.name}</Link>)}</div> : null}
        <ProfileObservationDetails observation={message.profileObservation} />
        {edit ? <form className="space-y-2" onSubmit={event => { void save(event); }}>
          <Textarea aria-label={m.room_edit()} rows={2} maxLength={ROOM_MESSAGE_MAX * 2} value={edit.text} disabled={task.pending}
            onChange={event => setEdit({ ...edit, text: event.target.value })} />
          <div className="flex flex-wrap gap-2"><Button type="submit" size="sm" disabled={task.pending || length === 0 || length > ROOM_MESSAGE_MAX}>{m.room_save_edit()}</Button>
            <Button type="button" variant="ghost" size="sm" disabled={task.pending} onClick={() => setEdit(null)}>{m.dash_cancel()}</Button></div>
        </form> : <DiscussionBody body={message.text} format={message.format} />}
        <div className="community-room-message-actions">
          <Button type="button" variant="ghost" size="sm" onClick={onReply}>{m.room_reply()}</Button>
          {reactions.map(reaction => <Button key={reaction.emoji} type="button" variant={reaction.reactedByMe ? "secondary" : "outline"} size="sm"
            aria-label={m.room_reaction_count({ emoji: reaction.emoji, count: String(reaction.count) })} aria-pressed={reaction.reactedByMe} disabled={task.pending}
            onClick={() => { void task.run(() => onReaction(reaction.emoji, !reaction.reactedByMe)); }}>{reaction.emoji} {reaction.count}</Button>)}
          <details>
            <summary className="cursor-pointer rounded px-2 py-1 text-base font-medium text-primary"><ChevronRightIcon className="community-disclosure-chevron" size={10} aria-hidden="true" />{m.room_react()}</summary>
            <div className="flex flex-wrap gap-1 py-1">{ROOM_REACTIONS.map(emoji => {
              const selected = reactions.some(item => item.emoji === emoji && item.reactedByMe);
              return <Button key={emoji} type="button" size="sm" variant={selected ? "secondary" : "outline"} disabled={task.pending}
                aria-label={m.room_reaction_label({ emoji })} aria-pressed={selected}
                onClick={() => { void task.run(() => onReaction(emoji, !selected)); }}>{emoji}</Button>;
            })}</div>
          </details>
          {onMention ? <Button type="button" variant="ghost" size="sm" onClick={onMention}>{m.room_mention_person()}</Button> : null}
          {message.authoredByMe && !edit ? <Button type="button" variant="ghost" size="sm"
            onClick={() => setEdit({ text: message.text, revision: message.revision ?? 1 })}>{m.room_edit()}</Button> : null}
          {onDelete ? <Button type="button" variant="ghost" size="sm" onClick={onDelete}>{m.room_delete()}</Button> : null}
        </div>
        {task.feedback}
      </div>
    </article>
  </li>;
}
