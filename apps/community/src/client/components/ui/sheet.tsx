import { Button } from "@cloudflare/kumo/components/button";
import { Dialog } from "@cloudflare/kumo/primitives/dialog";
import { XIcon } from "@phosphor-icons/react";
import {
  cloneElement,
  type ComponentProps,
  createContext,
  isValidElement,
  type MouseEvent,
  type MouseEventHandler,
  type ReactNode,
  useContext,
  useId,
  useRef,
  useState,
} from "react";

import { useOverlayMotion } from "./use-overlay-motion";

type SheetState = {
  open: boolean;
  contentId: string;
  titleId: string;
  descriptionId: string;
};

const SheetContext = createContext<SheetState | null>(null);

function useSheet() {
  const sheet = useContext(SheetContext);
  if (!sheet) throw new Error("Sheet components require a Sheet parent");
  return sheet;
}

export function Sheet({ open, defaultOpen = false, onOpenChange, children }: {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const id = useId();
  const isOpen = open ?? localOpen;
  return (
    <SheetContext.Provider value={{
      open: isOpen,
      contentId: id,
      titleId: `${id}-title`,
      descriptionId: `${id}-description`,
    }}>
      <Dialog.Root open={isOpen} onOpenChange={next => {
        if (open === undefined) setLocalOpen(next);
        onOpenChange?.(next);
      }}>
        {children}
      </Dialog.Root>
    </SheetContext.Provider>
  );
}

type TriggerProps = Omit<ComponentProps<"button">, "onClick"> & {
  asChild?: boolean;
  onClick?: MouseEventHandler<HTMLElement>;
};

type ChildProps = { onClick?: MouseEventHandler<HTMLElement>; role?: string; href?: string; to?: unknown };
type PreventableClick = MouseEvent<HTMLElement> & { preventBaseUIHandler?: () => void };

// Base UI separates browser default prevention from primitive handlers. Preserve
// the wrappers' existing preventDefault contract before forwarding to the primitive.
function preventPrimitive(event: PreventableClick) {
  event.preventBaseUIHandler?.();
}

export function SheetTrigger({ asChild, children, onClick, ...props }: TriggerProps) {
  useSheet();
  const child = asChild && isValidElement<ChildProps>(children) ? children : null;
  return (
    <Dialog.Trigger
      {...props}
      data-slot="sheet-trigger"
      nativeButton={!(child && (child.type === "a" || "href" in child.props || "to" in child.props))}
      role={child?.props.role ?? (child && ("href" in child.props || "to" in child.props) ? "link" : undefined)}
      render={child ? cloneElement(child, {
        onClick: event => {
          child.props.onClick?.(event);
          onClick?.(event);
          if (event.defaultPrevented) preventPrimitive(event);
        },
      }) : <Button type="button" variant="secondary">{children}</Button>}
      onClick={child ? undefined : event => {
        onClick?.(event);
        if (event.defaultPrevented) preventPrimitive(event);
      }}
    />
  );
}

export function SheetClose({ asChild, children, onClick, ...props }: TriggerProps) {
  useSheet();
  const child = asChild && isValidElement<ChildProps>(children) ? children : null;
  return (
    <Dialog.Close
      {...props}
      data-slot="sheet-close"
      nativeButton={!(child && (child.type === "a" || "href" in child.props || "to" in child.props))}
      role={child?.props.role ?? (child && ("href" in child.props || "to" in child.props) ? "link" : undefined)}
      render={child ? cloneElement(child, {
        onClick: event => {
          child.props.onClick?.(event);
          onClick?.(event);
          if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
            preventPrimitive(event);
          }
        },
      }) : <Button type="button" variant="ghost">{children}</Button>}
      onClick={child ? undefined : event => {
        onClick?.(event);
        if (event.defaultPrevented) preventPrimitive(event);
      }}
    />
  );
}

const sheetOffset = {
  right: "translateX(100%)",
  left: "translateX(-100%)",
  bottom: "translateY(100%)",
};

type SheetContentProps = {
  children: ReactNode;
  closeLabel: string;
  className?: string;
  side?: keyof typeof sheetOffset;
};

export function SheetContent(props: SheetContentProps) {
  return <Dialog.Portal><SheetSurface {...props} /></Dialog.Portal>;
}

function SheetSurface({ children, closeLabel, className, side = "right" }: SheetContentProps) {
  const { open, contentId } = useSheet();
  const backdrop = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  useOverlayMotion(backdrop, open);
  useOverlayMotion(popup, open, { property: "transform", shown: "none", hidden: sheetOffset[side], duration: 0.18 });
  return (
    <>
      <Dialog.Backdrop ref={backdrop} className="community-overlay-backdrop" data-slot="sheet-backdrop" />
      <Dialog.Popup
        ref={popup}
        id={contentId}
        aria-hidden={open ? undefined : true}
        inert={!open}
        className={["community-sheet", className].filter(Boolean).join(" ")}
        data-side={side}
        data-state={open ? "open" : "closed"}
        data-slot="sheet-content"
      >
        <div className="community-drawer-layout">
          <Dialog.Close
            data-slot="sheet-close"
            render={<Button type="button" variant="ghost" shape="square" className="community-drawer-close"
              aria-label={closeLabel}><XIcon aria-hidden="true" /></Button>}
          />
          {children}
        </div>
      </Dialog.Popup>
    </>
  );
}

export function SheetHeader(props: ComponentProps<"div">) {
  return <div {...props} data-slot="sheet-header" />;
}

export function SheetTitle(props: ComponentProps<"h2">) {
  const { titleId } = useSheet();
  return <Dialog.Title {...props} id={titleId} data-slot="sheet-title" />;
}

export function SheetDescription(props: ComponentProps<"p">) {
  const { descriptionId } = useSheet();
  return <Dialog.Description {...props} id={descriptionId} data-slot="sheet-description" />;
}
