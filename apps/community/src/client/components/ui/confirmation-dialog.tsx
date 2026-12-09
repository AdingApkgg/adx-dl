import { AlertDialog } from "@cloudflare/kumo/primitives/alert-dialog";
import { type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import { Button } from "./button";
import { useOverlayMotion } from "./use-overlay-motion";

type ConfirmationDialogProps = {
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
};

/** The caller owns pending state and decides when the operation can close the dialog. */
export function ConfirmationDialog({ fallbackFocus, ...props }: ConfirmationDialogProps) {
  const { open, onOpenChange, pending } = props;
  const surface = useRef<HTMLDivElement>(null);
  const fallback = useRef(fallbackFocus);
  useLayoutEffect(() => {
    fallback.current = fallbackFocus;
  }, [fallbackFocus]);
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    const returnFocus = active instanceof HTMLElement && active !== document.body ? active : null;
    return () => {
      const closingSurface = surface.current;
      requestAnimationFrame(() => {
        const current = document.activeElement;
        if (current !== document.body && !closingSurface?.contains(current)) return;
        const target = returnFocus?.isConnected ? returnFocus : fallback.current?.();
        target?.focus({ preventScroll: true });
      });
    };
  }, [open]);

  return (
    <AlertDialog.Root open={open} onOpenChange={(next, event) => {
      if (pending) event.cancel();
      else onOpenChange(next);
    }}>
      <AlertDialog.Portal><ConfirmationSurface {...props} surface={surface} /></AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

function ConfirmationSurface({
  open, onOpenChange, title, description, confirmLabel, cancelLabel,
  pending = false, confirmDisabled = false, destructive = true, onConfirm, children, surface,
}: Omit<ConfirmationDialogProps, "fallbackFocus"> & { surface: RefObject<HTMLDivElement | null> }) {
  const backdrop = useRef<HTMLDivElement>(null);
  useOverlayMotion(backdrop, open);
  useOverlayMotion(surface, open);
  return (
    <>
      <AlertDialog.Backdrop ref={backdrop} className="community-overlay-backdrop" data-slot="confirmation-backdrop" />
      {/* Restore the exact fallback node (including tabindex=-1 regions),
          not the primitive's first tabbable descendant. */}
      <AlertDialog.Popup
        ref={surface}
        aria-busy={pending}
        aria-hidden={open ? undefined : true}
        inert={!open}
        finalFocus={false}
        className="community-confirmation-dialog"
        data-state={open ? "open" : "closed"}
        data-slot="confirmation-dialog"
      >
        <AlertDialog.Title>{title}</AlertDialog.Title>
        <div className="community-confirmation-content">
          <AlertDialog.Description render={<div />}>{description}</AlertDialog.Description>
          {children ? <div className="community-confirmation-extra">{children}</div> : null}
        </div>
        <div className="community-confirmation-actions">
          <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>{cancelLabel}</Button>
          <Button type="button" variant={destructive ? "destructive" : "default"} disabled={pending || confirmDisabled} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </AlertDialog.Popup>
    </>
  );
}
