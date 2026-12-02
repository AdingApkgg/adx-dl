import {
  Button,
  DrawerHeader,
  DrawerHeaderTitle,
  OverlayDrawer,
  useRestoreFocusSource,
  useRestoreFocusTarget,
} from "@fluentui/react-components";
import { DismissRegular } from "@fluentui/react-icons";
import {
  cloneElement,
  type ComponentProps,
  createContext,
  isValidElement,
  type MouseEventHandler,
  type ReactNode,
  useContext,
  useId,
  useState,
} from "react";

type SheetState = {
  open: boolean;
  setOpen: (open: boolean) => void;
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
  function setOpen(openNext: boolean) {
    if (open === undefined) setLocalOpen(openNext);
    onOpenChange?.(openNext);
  }
  return (
    <SheetContext.Provider value={{
      open: open ?? localOpen,
      setOpen,
      contentId: id,
      titleId: `${id}-title`,
      descriptionId: `${id}-description`,
    }}>
      {children}
    </SheetContext.Provider>
  );
}

type TriggerProps = Omit<ComponentProps<"button">, "onClick"> & {
  asChild?: boolean;
  onClick?: MouseEventHandler<HTMLElement>;
};

export function SheetTrigger({ asChild, children, onClick, ...rest }: TriggerProps) {
  const { open, setOpen, contentId } = useSheet();
  const restoreFocus = useRestoreFocusTarget();
  const props = {
    ...rest,
    ...restoreFocus,
    "aria-haspopup": "dialog" as const,
    "aria-expanded": open,
    "aria-controls": open ? contentId : undefined,
    "data-slot": "sheet-trigger",
  };
  if (asChild && isValidElement<{ onClick?: MouseEventHandler<HTMLElement> }>(children)) {
    return cloneElement(children, {
      ...props,
      onClick: event => {
        children.props.onClick?.(event);
        onClick?.(event);
        if (!event.defaultPrevented) setOpen(true);
      },
    });
  }
  return (
    <Button {...props} type="button" onClick={event => {
      onClick?.(event);
      if (!event.defaultPrevented) setOpen(true);
    }}>
      {children}
    </Button>
  );
}

export function SheetClose({ asChild, children, onClick, ...props }: TriggerProps) {
  const { setOpen } = useSheet();
  if (asChild && isValidElement<{ onClick?: MouseEventHandler<HTMLElement> }>(children)) {
    const closeProps = {
      ...props,
      "data-slot": "sheet-close",
    };
    return cloneElement(children, {
      ...closeProps,
      onClick: event => {
        children.props.onClick?.(event);
        onClick?.(event);
        if (!event.defaultPrevented && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
          setOpen(false);
        }
      },
    });
  }
  return (
    <Button {...props} appearance="subtle" data-slot="sheet-close" type="button" onClick={event => {
      onClick?.(event);
      if (!event.defaultPrevented) setOpen(false);
    }}>
      {children}
    </Button>
  );
}

export function SheetContent({ children, closeLabel, className, side = "right" }: {
  children: ReactNode;
  closeLabel: string;
  className?: string;
  side?: "right" | "left" | "bottom";
}) {
  const { open, setOpen, contentId, titleId, descriptionId } = useSheet();
  const restoreFocus = useRestoreFocusSource();
  return (
    <OverlayDrawer
      id={contentId}
      open={open}
      onOpenChange={(_, data) => setOpen(data.open)}
      position={side === "bottom" ? "bottom" : side === "left" ? "start" : "end"}
      size="medium"
      className={className}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      aria-hidden={open ? undefined : true}
      inert={!open}
      data-state={open ? "open" : "closed"}
      data-slot="sheet-content"
    >
      <div {...restoreFocus} className="community-drawer-layout">
        <Button
          type="button"
          appearance="subtle"
          className="community-drawer-close"
          data-slot="sheet-close"
          icon={<DismissRegular />}
          aria-label={closeLabel}
          title={closeLabel}
          onClick={() => setOpen(false)}
        />
        {children}
      </div>
    </OverlayDrawer>
  );
}

export function SheetHeader(props: ComponentProps<typeof DrawerHeader>) {
  return <DrawerHeader {...props} data-slot="sheet-header" />;
}

export function SheetTitle({ children, ...props }: ComponentProps<"h2">) {
  const { titleId } = useSheet();
  return (
    <DrawerHeaderTitle heading={{ ...props, id: titleId }} data-slot="sheet-title">
      {children}
    </DrawerHeaderTitle>
  );
}

export function SheetDescription(props: ComponentProps<"p">) {
  const { descriptionId } = useSheet();
  return <p {...props} id={descriptionId} data-slot="sheet-description" />;
}
