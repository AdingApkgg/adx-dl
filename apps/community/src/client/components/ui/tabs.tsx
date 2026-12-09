import { DirectionProvider } from "@cloudflare/kumo/primitives/direction-provider";
import { Tabs as KumoTabs } from "@cloudflare/kumo/primitives/tabs";
import { type ComponentProps, createContext, useContext, useState } from "react";

type Orientation = "horizontal" | "vertical";
type TabsProps = ComponentProps<"div"> & {
  orientation?: Orientation;
  dir?: "ltr" | "rtl";
  activationMode?: "automatic" | "manual";
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
};

const TabsContext = createContext<{ automatic: boolean; value: string | undefined }>({
  automatic: true,
  value: undefined,
});

function Tabs({ activationMode = "automatic", orientation = "horizontal", dir,
  className, value, defaultValue, onValueChange, ...props }: TabsProps) {
  // Kumo owns selection and keyboard behavior. Mirror its selected value only
  // to preserve this wrapper's synchronous inactive-child unmount contract.
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const root = <TabsContext.Provider value={{ automatic: activationMode === "automatic", value: value ?? uncontrolledValue }}>
    <KumoTabs.Root data-slot="tabs" orientation={orientation} dir={dir}
      value={value} defaultValue={defaultValue}
      className={["group/tabs", className].filter(Boolean).join(" ")}
      onValueChange={next => {
        if (value === undefined) setUncontrolledValue(typeof next === "string" ? next : undefined);
        if (typeof next === "string") onValueChange?.(next);
      }} {...props} />
  </TabsContext.Provider>;
  return dir ? <DirectionProvider direction={dir}>{root}</DirectionProvider> : root;
}

type TabsListOptions = { variant?: "default" | "line" | null };

function tabsListVariants({ variant, className, class: extraClass }:
  TabsListOptions & { className?: string; class?: string } = {}) {
  return ["community-tabs-list", variant === "line" && "community-tabs-list--line", className, extraClass].filter(Boolean).join(" ");
}

const tabsTriggerClassName = "community-tabs-trigger";

function TabsList({ className, variant = "default", loop = true, ...props }:
  ComponentProps<"div"> & TabsListOptions & { loop?: boolean }) {
  const { automatic } = useContext(TabsContext);
  return <KumoTabs.List data-slot="tabs-list" data-variant={variant} activateOnFocus={automatic}
    loopFocus={loop} className={tabsListVariants({ variant, className })} {...props} />;
}

function TabsTrigger({ className, value, type = "button", ...props }:
  ComponentProps<"button"> & { value: string }) {
  return <KumoTabs.Tab data-slot="tabs-trigger" value={value} type={type}
    className={[tabsTriggerClassName, className].filter(Boolean).join(" ")}
    render={(tabProps, state) => <button {...tabProps} data-state={state.active ? "active" : "inactive"} />}
    {...props} />;
}

function TabsContent({ forceMount, value, ...props }:
  ComponentProps<"div"> & { forceMount?: true; value: string }) {
  const { value: activeValue } = useContext(TabsContext);
  const active = value === activeValue;
  return <KumoTabs.Panel data-slot="tabs-content" value={value} keepMounted={forceMount}
    render={panelProps => <div {...panelProps} hidden={!active} data-state={active ? "active" : "inactive"}>
      {active || forceMount ? panelProps.children : null}
    </div>}
    {...props} />;
}

export { Tabs, TabsContent, TabsList, TabsTrigger, tabsListVariants, tabsTriggerClassName };
