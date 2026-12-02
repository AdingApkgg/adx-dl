import { mergeClasses, Tab, TabList, useArrowNavigationGroup } from "@fluentui/react-components";
import { type ComponentProps, createContext, useContext, useId, useState } from "react";

type Orientation = "horizontal" | "vertical";
type TabsProps = ComponentProps<"div"> & {
  orientation?: Orientation;
  dir?: "ltr" | "rtl";
  activationMode?: "automatic" | "manual";
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
};

type TabsState = {
  id: string;
  value: string;
  orientation: Orientation;
  automatic: boolean;
  select: (value: string) => void;
};

const TabsContext = createContext<TabsState>({
  id: "",
  value: "",
  orientation: "horizontal",
  automatic: true,
  select: () => {},
});

function Tabs({
  activationMode = "automatic",
  orientation = "horizontal",
  className,
  value,
  defaultValue,
  onValueChange,
  ...props
}: TabsProps) {
  const id = useId();
  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue ?? "");
  const activeValue = value ?? uncontrolledValue;
  const state: TabsState = {
    id,
    value: activeValue,
    orientation,
    automatic: activationMode === "automatic",
    select(nextValue) {
      if (nextValue === activeValue) return;
      if (value === undefined) setUncontrolledValue(nextValue);
      onValueChange?.(nextValue);
    },
  };
  return (
    <TabsContext.Provider value={state}>
      <div
        data-slot="tabs"
        data-orientation={orientation}
        className={mergeClasses("group/tabs", className)}
        {...props}
      />
    </TabsContext.Provider>
  );
}

type TabsListOptions = { variant?: "default" | "line" | null };

function tabsListVariants({
  variant,
  className,
  class: extraClass,
}: TabsListOptions & { className?: string; class?: string } = {}) {
  return mergeClasses(
    "community-fluent-tabs-list",
    variant === "line" && "community-fluent-tabs-list--line",
    className,
    extraClass,
  );
}

const tabsTriggerClassName = "community-fluent-tabs-trigger";

function TabsList({
  className,
  variant = "default",
  loop = true,
  ...props
}: ComponentProps<"div"> & TabsListOptions & { loop?: boolean }) {
  const { value, orientation, automatic, select } = useContext(TabsContext);
  const navigation = useArrowNavigationGroup({
    circular: loop,
    axis: orientation,
    memorizeCurrent: false,
    unstable_hasDefault: true,
  });
  return (
    <TabList
      {...props}
      {...navigation}
      data-slot="tabs-list"
      data-variant={variant}
      data-orientation={orientation}
      className={tabsListVariants({ variant, className })}
      appearance={variant === "line" ? "transparent" : "subtle"}
      vertical={orientation === "vertical"}
      selectTabOnFocus={automatic}
      selectedValue={value}
      onTabSelect={(_, data) => { if (typeof data.value === "string") select(data.value); }}
    />
  );
}

function TabsTrigger({
  className,
  value,
  type = "button",
  ...props
}: ComponentProps<"button"> & { value: string }) {
  const { id, value: activeValue, orientation } = useContext(TabsContext);
  return (
    <Tab
      id={`${id}-tab-${value}`}
      aria-controls={`${id}-panel-${value}`}
      className={mergeClasses(tabsTriggerClassName, className)}
      {...props}
      data-slot="tabs-trigger"
      data-state={value === activeValue ? "active" : "inactive"}
      data-orientation={orientation}
      value={value}
      type={type}
    />
  );
}

function TabsContent({
  children,
  forceMount,
  value,
  ...props
}: ComponentProps<"div"> & { forceMount?: true; value: string }) {
  const { id, value: activeValue, orientation } = useContext(TabsContext);
  const active = value === activeValue;
  return (
    <div
      data-slot="tabs-content"
      data-state={active ? "active" : "inactive"}
      data-orientation={orientation}
      id={`${id}-panel-${value}`}
      aria-labelledby={`${id}-tab-${value}`}
      role="tabpanel"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: A panel can begin with content that cannot receive focus.
      tabIndex={0}
      hidden={!active && !forceMount}
      {...props}
    >
      {active || forceMount ? children : null}
    </div>
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger, tabsListVariants, tabsTriggerClassName };
