import { LayerCard } from "@cloudflare/kumo/components/layer-card";
import { cloneElement, type ComponentProps, isValidElement } from "react";

type DivProps = ComponentProps<"div">;

function Card({ size = "default", className, ...props }: DivProps & { size?: "default" | "sm" }) {
  return <LayerCard data-slot="card" data-size={size}
    className={["community-card", className].filter(Boolean).join(" ")} {...props} />;
}

function CardHeader(props: DivProps) {
  return <div data-slot="card-header" {...props} />;
}

function CardFooter(props: DivProps) {
  return <div data-slot="card-footer" {...props} />;
}

function CardTitle({ asChild, children, className, ...props }: DivProps & { asChild?: boolean }) {
  const attributes = { "data-slot": "card-title", ...props };
  if (asChild && isValidElement<DivProps>(children)) {
    return cloneElement(children, {
      ...attributes,
      ...children.props,
      className: [className, children.props.className].filter(Boolean).join(" "),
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
