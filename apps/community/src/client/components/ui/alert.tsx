import { MessageBar, MessageBarBody } from "@fluentui/react-components";
import type { ComponentProps } from "react";

type DivProps = ComponentProps<"div">;

function Alert({ variant, children, ...props }: DivProps & { variant?: "default" | "destructive" | null }) {
  return (
    <MessageBar
      data-slot="alert"
      role="alert"
      aria-labelledby={props["aria-labelledby"]}
      intent={variant === "destructive" ? "error" : "info"}
      {...props}
    >
      <MessageBarBody>{children}</MessageBarBody>
    </MessageBar>
  );
}

function AlertTitle(props: DivProps) {
  return <div data-slot="alert-title" {...props} />;
}

function AlertDescription(props: DivProps) {
  return <div data-slot="alert-description" {...props} />;
}

export { Alert, AlertDescription, AlertTitle };
