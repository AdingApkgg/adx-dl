import { Toast } from "@cloudflare/kumo/components/toast";
import { CheckCircleIcon, InfoIcon, WarningOctagonIcon } from "@phosphor-icons/react";
import { type ComponentProps, useEffect, useRef } from "react";

import { useOverlayMotion } from "./use-overlay-motion";

type ToastIntent = "default" | "success" | "error";
type ToastEvent = { intent: ToastIntent; message: string } | { intent: "dismiss" };
const listeners = new Set<(event: ToastEvent) => void>();

function publish(event: ToastEvent) {
  for (const listener of listeners) listener(event);
}

export const toast = {
  show(message: string) { publish({ intent: "default", message }); },
  success(message: string) { publish({ intent: "success", message }); },
  error(message: string) { publish({ intent: "error", message }); },
  dismiss() { publish({ intent: "dismiss" }); },
};

function ToastItem({ item }: { item: ComponentProps<typeof Toast.Root>["toast"] }) {
  const root = useRef<HTMLLIElement>(null);
  useOverlayMotion(root, item.transitionStatus !== "ending", undefined, { enterOnMount: true, visible: !item.limited });
  const Icon = item.type === "success" ? CheckCircleIcon : item.type === "error" ? WarningOctagonIcon : InfoIcon;
  return <Toast.Root toast={item} render={<li ref={root} />} data-slot="toast" data-intent={item.type}>
    <Toast.Content className="community-toast-content">
      <Icon aria-hidden="true" size={20} />
      <Toast.Title />
    </Toast.Content>
  </Toast.Root>;
}

function ToastViewport({ containerAriaLabel }: { containerAriaLabel: string }) {
  const { add, close, toasts } = Toast.useToastManager();
  useEffect(() => {
    function onToast(event: ToastEvent) {
      if (event.intent === "dismiss") close();
      else add({ title: event.message, type: event.intent, priority: event.intent === "error" ? "high" : "low" });
    }
    listeners.add(onToast);
    return () => { listeners.delete(onToast); };
  }, [add, close]);
  return (
    <Toast.Portal>
      <Toast.Viewport aria-label={containerAriaLabel} className="community-toaster">
        {toasts.length ? <ol aria-label={containerAriaLabel}>
          {toasts.map(item => <ToastItem key={item.id} item={item} />)}
        </ol> : null}
      </Toast.Viewport>
    </Toast.Portal>
  );
}

export function Toaster(props: { containerAriaLabel: string }) {
  // Keep the provider local: callers can dispatch through the existing module
  // API, and unmounting drops old notifications rather than replaying them.
  return <Toast.Provider><ToastViewport {...props} /></Toast.Provider>;
}
