import {
  Card as FluentCard,
  CardFooter as FluentCardFooter,
  CardHeader as FluentCardHeader,
  mergeClasses,
} from "@fluentui/react-components";
import { cloneElement, type ComponentProps, isValidElement } from "react";

type DivProps = ComponentProps<"div">;

function Card({ size = "default", ...props }: DivProps & { size?: "default" | "sm" }) {
  return <FluentCard data-slot="card" data-size={size} size={size === "sm" ? "small" : "medium"} {...props} />;
}

function CardHeader({ children, ...props }: DivProps) {
  return <FluentCardHeader data-slot="card-header" header={{ children }} {...props} />;
}

function CardFooter(props: DivProps) {
  return <FluentCardFooter data-slot="card-footer" {...props} />;
}

function CardTitle({ asChild, children, className, ...props }: DivProps & { asChild?: boolean }) {
  const attributes = { "data-slot": "card-title", ...props };
  if (asChild && isValidElement<DivProps>(children)) {
    return cloneElement(children, {
      ...attributes,
      ...children.props,
      className: mergeClasses(className, children.props.className),
    });
  }
  return <div {...attributes} className={className}>{children}</div>;
}

function CardAction(props: DivProps) {
  return <div data-slot="card-action" {...props} />;
}

function CardDescription(props: DivProps) {
  return <div data-slot="card-description" {...props} />;
}

function CardContent(props: DivProps) {
  return <div data-slot="card-content" {...props} />;
}

export { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle };
