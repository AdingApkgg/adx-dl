import { Banner } from "@cloudflare/kumo/components/banner";
import type { ComponentProps } from "react";

type DivProps = ComponentProps<"div">;

function Alert({ variant, children, ...props }: DivProps & { variant?: "default" | "destructive" | null }) {
  // Banner's title is content, not the native tooltip. Keep the public native
  // attributes/ref on the alert container and let Banner render the message.
  return <div data-slot="alert" role="alert" {...props}>
    <Banner variant={variant === "destructive" ? "error" : "default"}
      description={<div>{children}</div>} />
  </div>;
}

function AlertTitle(props: DivProps) {
  return <div data-slot="alert-title" {...props} />;
}

function AlertDescription(props: DivProps) {
  return <div data-slot="alert-description" {...props} />;
}

export { Alert, AlertDescription, AlertTitle };
