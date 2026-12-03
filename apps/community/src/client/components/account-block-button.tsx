import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/client/components/ui/button";
import { ConfirmationDialog } from "@/client/components/ui/confirmation-dialog";
import { m } from "@/paraglide/messages.js";

import { getBrowserApi } from "../lib/browser";
import { chatKey } from "../queries/chat";
import { followingApi } from "../queries/following";
import { useDiscussionTask } from "./discussion-ui";

export function AccountBlockButton({ account, blocked, userId, onChanged }: {
  account: { publicId: string; name: string };
  blocked: boolean;
  userId: string;
  onChanged?: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const task = useDiscussionTask();
  const client = useQueryClient();
  const label = blocked ? m.social_unblock() : m.social_block();

  async function save() {
    if (!await task.run(() => followingApi(getBrowserApi()).setBlock(account.publicId, !blocked, userId))) return;
    setOpen(false);
    await Promise.all([
      client.invalidateQueries({ queryKey: ["following"] }),
      client.invalidateQueries({ queryKey: chatKey(userId) }),
      client.invalidateQueries({ queryKey: ["me", "notifications", "count"] }),
      onChanged?.(),
    ]);
  }

  return <div>
    <Button type="button" variant="outline" className="min-h-11" disabled={task.pending} onClick={() => setOpen(true)}>{label}</Button>
    <ConfirmationDialog open={open} onOpenChange={setOpen} title={label}
      description={blocked ? m.social_unblock_hint({ name: account.name }) : m.social_block_hint({ name: account.name })}
      confirmLabel={label} cancelLabel={m.dash_cancel()} pending={task.pending} destructive={!blocked} onConfirm={() => void save()}>
      {task.feedback}
    </ConfirmationDialog>
  </div>;
}
