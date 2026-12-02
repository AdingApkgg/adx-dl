import {
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  useIsomorphicLayoutEffect,
} from "@fluentui/react-components";
import { type ReactNode, useId, useRef } from "react";
import { Button } from "./button";

/** The caller owns pending state and decides when the operation can close the dialog. */
export function ConfirmationDialog({
  open, onOpenChange, title, description, confirmLabel, cancelLabel,
  pending = false, confirmDisabled = false, destructive = true, onConfirm, children, fallbackFocus,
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
  const descriptionId = useId();
  const surface = useRef<HTMLDivElement>(null);
  const fallback = useRef(fallbackFocus);
  useIsomorphicLayoutEffect(() => {
    fallback.current = fallbackFocus;
  }, [fallbackFocus]);
  useIsomorphicLayoutEffect(() => {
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
    <Dialog open={open} modalType="alert" onOpenChange={(event, next) => {
      if (pending) event.preventDefault();
      else onOpenChange(next.open);
    }}>
      <DialogSurface
        ref={surface}
        aria-busy={pending}
        aria-describedby={descriptionId}
        aria-hidden={open ? undefined : true}
        inert={!open}
        data-state={open ? "open" : "closed"}
        data-slot="confirmation-dialog"
      >
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent className="community-confirmation-content">
            <div id={descriptionId}>{description}</div>
            {children ? <div className="community-confirmation-extra">{children}</div> : null}
          </DialogContent>
          <DialogActions className="community-confirmation-actions">
            <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>{cancelLabel}</Button>
            <Button type="button" variant={destructive ? "destructive" : "default"} disabled={pending || confirmDisabled} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
