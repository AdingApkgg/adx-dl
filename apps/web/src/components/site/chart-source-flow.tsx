"use client";

import { ExternalLinkIcon } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { Handle, MarkerType, Position, ReactFlow, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { SourceStep } from "@/lib/chart-source";
import { sourceCopy } from "@/lib/chart-source-copy";
import type { Locale } from "@/lib/i18n";
import { cn } from "@astrodx/ui/lib/utils";

type StepNode = Node<SourceStep & { label: string; horizontal: boolean }, "step">;

function Step({ data }: NodeProps<StepNode>) {
  return (
    <div
      className={cn(
        "flex h-full flex-col items-center justify-center gap-1 rounded-xl border border-border bg-card px-2 text-center text-card-foreground",
        data.href && "relative transition-colors hover:border-primary hover:bg-primary/5 focus-within:ring-2 focus-within:ring-inset focus-within:ring-primary",
        data.role === "site" && "border-primary/40 bg-primary/10 text-primary",
        data.role === "unknown" && "border-dashed text-muted-foreground"
      )}
    >
      <Handle type="target" position={data.horizontal ? Position.Left : Position.Top} style={{ opacity: 0 }} />
      <span className="text-xs text-muted-foreground">{data.label}</span>
      {data.contributors ? (
        <strong className="text-sm leading-tight [overflow-wrap:anywhere]">
          {data.contributors.map(({ name, href }, index) => (
            <Fragment key={name}>
              {index > 0 && " · "}
              {href ? (
                <a href={href} target="_blank" rel="noopener noreferrer" className="nodrag nopan pointer-events-auto cursor-pointer text-primary underline underline-offset-2">{name}</a>
              ) : name}
            </Fragment>
          ))}
        </strong>
      ) : data.name && <strong className={cn("text-sm leading-tight [overflow-wrap:anywhere]", data.horizontal && data.name.length >= 15 && "text-xs")}>{data.name}</strong>}
      {data.detail && <span className="text-xs text-muted-foreground">{data.detail}</span>}
      {data.href && (
        <a
          className="nodrag nopan pointer-events-auto absolute inset-0 cursor-pointer rounded-xl focus-visible:outline-none"
          href={data.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${data.label} ${data.name}`}
        >
          <ExternalLinkIcon className="absolute right-2 top-2 size-3.5 text-primary" aria-hidden="true" />
        </a>
      )}
      <Handle type="source" position={data.horizontal ? Position.Right : Position.Bottom} style={{ opacity: 0 }} />
    </div>
  );
}

const nodeTypes = { step: Step };

export default function ChartSourceFlow({ steps, locale }: { steps: SourceStep[]; locale: Locale }) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const copy = sourceCopy[locale];
  const gap = 32;
  const horizontal = width >= steps.length * (136 + gap) - gap;
  const nodeWidth = horizontal ? Math.floor((width + gap) / steps.length) - gap : Math.min(width, 320);
  const nodeHeight = horizontal ? 116 : 84;
  const nodes: StepNode[] = steps.map((step, i) => ({
    id: step.role,
    type: "step",
    position: {
      x: horizontal ? i * (nodeWidth + gap) : (width - nodeWidth) / 2,
      y: horizontal ? 0 : i * (nodeHeight + gap),
    },
    style: { width: nodeWidth, height: nodeHeight },
    data: { ...step, horizontal, label: copy[step.role] },
  }));
  const edges = nodes.slice(1).map((node, i) => ({
    id: `${nodes[i].id}-${node.id}`,
    source: nodes[i].id,
    target: node.id,
    type: "straight",
    style: { stroke: "var(--muted-foreground)", strokeWidth: 1.5 },
    markerEnd: { type: MarkerType.ArrowClosed, color: "var(--muted-foreground)", width: 10, height: 10 },
  }));

  return (
    <div ref={container}>
      <ol className="space-y-2" hidden={width > 0} aria-label={copy.title}>
        {steps.map(({ role, name, detail }) => <li key={role}>{copy[role]} {name} {detail}</li>)}
      </ol>
      {width > 0 && (
        <div style={{ height: (horizontal ? nodeHeight : steps.length * (nodeHeight + gap) - gap) + 24 }}>
          <ReactFlow
            aria-label={copy.title}
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            nodesConnectable={false}
            nodesDraggable={false}
            nodesFocusable={false}
            edgesFocusable={false}
            elementsSelectable={false}
            panOnDrag={false}
            zoomOnScroll={false}
            zoomOnPinch={false}
            zoomOnDoubleClick={false}
            preventScrolling={false}
            disableKeyboardA11y
          />
        </div>
      )}
    </div>
  );
}
