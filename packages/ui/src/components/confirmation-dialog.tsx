"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useRef, type ReactNode } from "react";
import { Button } from "./button";

/** Labels and operation ownership stay with the caller; confirmation never closes optimistically. */
export function ConfirmationDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  pending = false,
  confirmDisabled = false,
  destructive = true,
  onConfirm,
  children,
  fallbackFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  pending?: boolean;
  confirmDisabled?: boolean;
  destructive?: boolean;
  onConfirm: () => void;
  children?: ReactNode;
  fallbackFocus?: () => HTMLElement | null;
}) {
  const returnFocus = useRef<HTMLElement | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialog.Root
      open={open}
      onOpenChange={(next, details) => {
        if (pending) {
          details.cancel();
          return;
        }
        onOpenChange(next);
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Backdrop
          data-motion-surface="backdrop"
          data-motion-sensitive=""
          className="fixed inset-0 z-[90] bg-black/32"
        />
        <AlertDialog.Popup
          aria-busy={pending}
          data-motion-surface="dialog"
          data-motion-sensitive=""
          className="fixed inset-0 z-[91] m-auto flex h-fit max-h-[88dvh] w-[calc(100vw-2rem)] max-w-lg flex-col overflow-hidden rounded-md bg-popover text-popover-foreground shadow-md2-24 outline-none"
          initialFocus={() => {
            const active = document.activeElement;
            returnFocus.current = active instanceof HTMLElement && active !== document.body ? active : null;
            return pending ? true : cancelButton.current;
          }}
          finalFocus={() => {
            // A successful deletion can remove the button that opened the dialog.
            const target = returnFocus.current;
            return target?.isConnected && !target.matches(":disabled") ? target : fallbackFocus?.() ?? true;
          }}
        >
          <div className="min-h-0 overflow-y-auto overscroll-contain px-6 pt-6 pb-5">
            <AlertDialog.Title className="break-words text-xl leading-7 font-medium tracking-[0.0125em]">
              {title}
            </AlertDialog.Title>
            <AlertDialog.Description
              render={<div />}
              className="mt-4 space-y-2 break-words text-base leading-6 text-muted-foreground"
            >
              {description}
            </AlertDialog.Description>
            {children ? <div className="mt-4 space-y-3">{children}</div> : null}
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2 p-2">
            <AlertDialog.Close
              ref={cancelButton}
              disabled={pending}
              render={<Button type="button" variant="ghost" className="h-auto min-h-9 px-2 py-2 whitespace-normal" />}
            >
              {cancelLabel}
            </AlertDialog.Close>
            <Button
              type="button"
              variant={destructive ? "destructive" : "ghost"}
              className="h-auto min-h-9 border-0 px-2 py-2 whitespace-normal"
              disabled={pending || confirmDisabled}
              onClick={() => {
                if (!pending && !confirmDisabled) onConfirm();
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
