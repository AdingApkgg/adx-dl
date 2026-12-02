import { Toast, Toaster as FluentToaster, ToastTitle, useToastController } from "@fluentui/react-components";
import { useEffect, useId } from "react";

type ToastEvent = { intent: "success" | "error"; message: string } | { intent: "dismiss" };
const listeners = new Set<(event: ToastEvent) => void>();

function publish(event: ToastEvent) {
  for (const listener of listeners) listener(event);
}

export const toast = {
  success(message: string) { publish({ intent: "success", message }); },
  error(message: string) { publish({ intent: "error", message }); },
  dismiss() { publish({ intent: "dismiss" }); },
};

export function Toaster({ containerAriaLabel }: { containerAriaLabel: string }) {
  const toasterId = useId();
  const { dispatchToast, dismissAllToasts } = useToastController(toasterId);
  useEffect(() => {
    function onToast(event: ToastEvent) {
      if (event.intent === "dismiss") {
        dismissAllToasts();
        return;
      }
      dispatchToast(<Toast><ToastTitle>{event.message}</ToastTitle></Toast>, { intent: event.intent });
    }
    listeners.add(onToast);
    return () => { listeners.delete(onToast); };
  }, [dismissAllToasts, dispatchToast]);
  return (
    <FluentToaster
      toasterId={toasterId}
      position="top-end"
      aria-label={containerAriaLabel}
      className="community-toaster"
    />
  );
}
