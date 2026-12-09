import { createRef, type Ref, useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Link, RouterProvider } from "react-router";
import { renderToString } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { ACCENT_STORAGE_KEY, THEME_STORAGE_KEY, ThemeProvider } from "@astrodx/ui/theme";
import { MotionPreferenceProvider } from "@/client/components/motion-preference-provider";
import { AccentPicker, MotionPicker, ThemePicker } from "@/client/components/ui/appearance-pickers";
import { Alert, AlertDescription, AlertTitle } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/client/components/ui/card";
import { Checkbox, Select } from "@/client/components/ui/form-controls";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { Skeleton } from "@/client/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/client/components/ui/tabs";
import { Textarea } from "@/client/components/ui/textarea";

test("real Kumo Button preserves native submit, explicit reset, disabled and ref behavior", () => {
  const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  const ref = createRef<HTMLButtonElement>();
  render(<form onSubmit={onSubmit}><Input aria-label="Draft" defaultValue="saved" />
    <Button ref={ref}>Save</Button><Button type="reset">Reset</Button>
    <Button disabled>Unavailable</Button></form>);
  const save = screen.getByRole("button", { name: "Save" });
  expect(save.getAttribute("data-kumo-component")).toBe("Button");
  expect(ref.current).toBe(save);
  expect(save.getAttribute("type")).toBe("submit");
  fireEvent.click(save);
  expect(onSubmit).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "changed" } });
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));
  expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("saved");
  expect((screen.getByRole("button", { name: "Unavailable" }) as HTMLButtonElement).disabled).toBe(true);
});

test("native button title preserves disabled, form, event and ref behavior when toggled", () => {
  const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
  const click = vi.fn();
  const ref = createRef<HTMLButtonElement>();
  const button = (disabled: boolean) => <form onSubmit={submit}>
    <Button ref={ref} title="Publish this draft" disabled={disabled} onClick={click}>Publish</Button>
  </form>;
  const view = render(button(true));
  const disabled = screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;
  expect(disabled.disabled).toBe(true);
  expect(disabled.title).toBe("Publish this draft");
  expect(ref.current).toBe(disabled);
  fireEvent.click(disabled);
  expect(click).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
  view.rerender(button(false));
  const enabled = screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;
  expect(enabled).toBe(disabled);
  expect(enabled.disabled).toBe(false);
  expect(enabled.title).toBe("Publish this draft");
  expect(ref.current).toBe(enabled);
  fireEvent.click(enabled);
  expect(click).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(ref.current).toBeNull();
});

test("Kumo asChild keeps Router relative navigation, state, child props, events and both refs", async () => {
  const calls: string[] = [];
  const childRef = createRef<HTMLAnchorElement>();
  const wrapperRef = vi.fn();
  const router = createMemoryRouter([{ path: "/parent", children: [{ path: "*", element:
    <Button asChild ref={wrapperRef} onClick={() => calls.push("wrapper")} className="outer">
      <Link ref={childRef} to="../target" relative="path" state={{ from: "button" }}
        className="inner" onClick={() => calls.push("child")}>Continue</Link>
    </Button> }] }, { path: "/target", element: <p>Arrived</p> }], { initialEntries: ["/parent/current"] });
  render(<RouterProvider router={router} />);
  const link = screen.getByRole("link", { name: "Continue" });
  expect(link.getAttribute("data-kumo-component")).toBe("LinkButton");
  expect(childRef.current).toBe(link);
  expect(wrapperRef).toHaveBeenCalledWith(link);
  expect(link.classList.contains("inner")).toBe(true);
  expect(link.classList.contains("outer")).toBe(true);
  await act(async () => { fireEvent.click(link); });
  expect(calls).toEqual(["child", "wrapper"]);
  expect(router.state.location.pathname).toBe("/parent/target");
  expect(router.state.location.state).toEqual({ from: "button" });
});

test("asChild preserves React 19 callback-ref cleanup and Kumo icon dimensions", () => {
  const childCleanup = vi.fn();
  const wrapperCleanup = vi.fn();
  const childRef = vi.fn(() => childCleanup);
  const wrapperRef = vi.fn(() => wrapperCleanup);
  const view = render(<Button asChild ref={wrapperRef} size="icon" aria-label="Home">
    <a href="/" ref={childRef}><svg aria-hidden="true"><title>Home icon</title></svg><span className="sr-only">Home</span></a>
  </Button>);
  const link = screen.getByRole("link", { name: "Home" });
  expect(link.className).toContain("size-9");
  expect(link.querySelector(".relative")).not.toBeNull();
  view.unmount();
  expect(childCleanup).toHaveBeenCalledTimes(1);
  expect(wrapperCleanup).toHaveBeenCalledTimes(1);
});

test("asChild honors child preventDefault and disabled links cannot navigate or invoke handlers", async () => {
  const onClick = vi.fn();
  const router = createMemoryRouter([{ path: "*", element: <>
    <Button asChild onClick={onClick}><Link to="/blocked" onClick={event => event.preventDefault()}>Cancelled</Link></Button>
    <Button asChild disabled onClick={onClick}><Link to="/blocked" onClick={onClick}>Disabled</Link></Button>
  </> }], { initialEntries: ["/start"] });
  render(<RouterProvider router={router} />);
  await act(async () => { fireEvent.click(screen.getByRole("link", { name: "Cancelled" })); });
  const disabled = screen.getByRole("link", { name: "Disabled" });
  expect(disabled.getAttribute("href")).toBeNull();
  expect(disabled.getAttribute("aria-disabled")).toBe("true");
  expect(disabled.tabIndex).toBe(-1);
  await act(async () => { fireEvent.click(disabled); });
  expect(onClick).not.toHaveBeenCalled();
  expect(router.state.location.pathname).toBe("/start");
});

test("Kumo inputs retain labels, DOM refs, numeric size, textarea rows and native reset", () => {
  const inputRef = createRef<HTMLInputElement>();
  const textareaRef = createRef<HTMLTextAreaElement>();
  const labelRef = createRef<HTMLLabelElement>();
  render(<form data-testid="form"><Label ref={labelRef} id="field-label" htmlFor="field" title="Hint">Email</Label>
    <Input id="field" ref={inputRef} name="email" type="email" size={28} defaultValue="old@example.com" />
    <Textarea ref={textareaRef} aria-label="Notes" name="notes" rows={5} defaultValue="Saved notes" />
  </form>);
  expect(inputRef.current).toBe(screen.getByLabelText("Email"));
  expect(labelRef.current?.htmlFor).toBe("field");
  expect(labelRef.current?.title).toBe("Hint");
  expect(inputRef.current?.className).toContain("kumo-input-placeholder");
  expect(inputRef.current?.size).toBe(28);
  expect(textareaRef.current?.getAttribute("rows")).toBe("5");
  fireEvent.change(inputRef.current as HTMLInputElement, { target: { value: "new@example.com" } });
  fireEvent.change(textareaRef.current as HTMLTextAreaElement, { target: { value: "Edited" } });
  fireEvent.reset(screen.getByTestId("form"));
  (screen.getByTestId("form") as HTMLFormElement).reset();
  expect(inputRef.current?.value).toBe("old@example.com");
  expect(textareaRef.current?.value).toBe("Saved notes");
});

function ControlledFields() {
  const [value, setValue] = useState("first");
  return <><Input aria-label="Controlled" value={value} onChange={event => setValue(event.target.value)} />
    <Textarea aria-label="Controlled notes" value={value} onChange={event => setValue(event.target.value)} />
    <Input aria-label="Upload" type="file" accept="image/*" multiple /></>;
}

test("controlled inputs and file inputs keep their native contracts", () => {
  render(<ControlledFields />);
  fireEvent.change(screen.getByRole("textbox", { name: "Controlled" }), { target: { value: "updated" } });
  expect((screen.getByRole("textbox", { name: "Controlled notes" }) as HTMLTextAreaElement).value).toBe("updated");
  const upload = screen.getByLabelText("Upload") as HTMLInputElement;
  expect(upload.type).toBe("file");
  expect(upload.accept).toBe("image/*");
  expect(upload.multiple).toBe(true);
});

test("select and checkbox preserve native events, refs, FormData values and reset", () => {
  const selectRef = createRef<HTMLSelectElement>();
  const checkRef = createRef<HTMLInputElement>();
  const changes: boolean[] = [];
  render(<form data-testid="native-form">
    <Select ref={selectRef} name="sort" aria-label="Sort" defaultValue="new"><option value="new">Newest</option><option value="old">Oldest</option></Select>
    <label><Checkbox ref={checkRef} name="enabled" value="1" defaultChecked onChange={event => changes.push(event.target.checked)} />Enabled</label>
    <Checkbox aria-label="Ignored" name="ignored" disabled defaultChecked />
  </form>);
  const form = screen.getByTestId("native-form") as HTMLFormElement;
  expect(selectRef.current).toBe(screen.getByRole("combobox"));
  expect(checkRef.current).toBe(screen.getByRole("checkbox", { name: "Enabled" }));
  expect(new FormData(form).get("enabled")).toBe("1");
  expect(new FormData(form).has("ignored")).toBe(false);
  fireEvent.change(selectRef.current as HTMLSelectElement, { target: { value: "old" } });
  fireEvent.click(checkRef.current as HTMLInputElement);
  expect(changes).toEqual([false]);
  expect(new FormData(form).has("enabled")).toBe(false);
  form.reset();
  expect(selectRef.current?.value).toBe("new");
  expect(checkRef.current?.checked).toBe(true);
});

function ControlledConsent() {
  const [checked, setChecked] = useState(false);
  return <Checkbox aria-label="Consent" form="external" name="consent" required value="yes" checked={checked} onChange={event => setChecked(event.target.checked)} />;
}

test("native controls support controlled checked, associated external forms and required validation", () => {
  render(<><form id="external" data-testid="external" /><ControlledConsent /></>);
  const form = screen.getByTestId("external") as HTMLFormElement;
  expect(form.checkValidity()).toBe(false);
  fireEvent.click(screen.getByRole("checkbox"));
  expect(new FormData(form).get("consent")).toBe("yes");
  expect(form.checkValidity()).toBe(true);
});

test("Kumo card, banner and skeleton preserve readable SSR, semantic props and refs", () => {
  const cardRef = createRef<HTMLDivElement>();
  const alertRef = createRef<HTMLDivElement>();
  const skeletonRef = createRef<HTMLDivElement>();
  const content = <><Card ref={cardRef}><CardHeader><CardTitle asChild><h2>Panel title</h2></CardTitle></CardHeader>
    <CardContent>Body</CardContent><CardFooter>Actions</CardFooter></Card>
    <Alert ref={alertRef} variant="destructive" aria-labelledby="alert-title" title="Native title">
      <AlertTitle id="alert-title">Failure</AlertTitle><AlertDescription>Try again</AlertDescription>
    </Alert><Skeleton ref={skeletonRef} data-testid="placeholder" className="h-8" /></>;
  const html = renderToString(content);
  expect(html).toContain("Panel title");
  expect(html).toContain("Try again");
  render(content);
  expect(cardRef.current?.getAttribute("data-slot")).toBe("card");
  expect(screen.getByRole("heading", { name: "Panel title" }).getAttribute("data-slot")).toBe("card-title");
  expect(alertRef.current).toBe(screen.getByRole("alert", { name: "Failure" }));
  expect(alertRef.current?.title).toBe("Native title");
  expect(skeletonRef.current?.getAttribute("aria-hidden")).toBe("true");
  expect(skeletonRef.current?.querySelector(".skeleton-line")).not.toBeNull();
});

function TabExample({ manual = false, vertical = false, loop = true, forceMount = false }: { manual?: boolean; vertical?: boolean; loop?: boolean; forceMount?: boolean }) {
  return <Tabs defaultValue="one" activationMode={manual ? "manual" : "automatic"} orientation={vertical ? "vertical" : "horizontal"}>
    <TabsList aria-label="Sections" loop={loop}><TabsTrigger value="one">One</TabsTrigger><TabsTrigger value="disabled" disabled>Disabled tab</TabsTrigger><TabsTrigger value="two">Two</TabsTrigger></TabsList>
    <TabsContent value="one"><Input aria-label="Panel input" defaultValue="initial" /></TabsContent>
    <TabsContent value="two" forceMount={forceMount ? true : undefined}>Second panel</TabsContent>
  </Tabs>;
}

test("Kumo Tabs implements roving focus, non-activating disabled tabs, linked panels and inactive unmount", async () => {
  const user = userEvent.setup();
  render(<TabExample />);
  const first = screen.getByRole("tab", { name: "One" });
  const second = screen.getByRole("tab", { name: "Two" });
  expect(first.getAttribute("aria-controls")).toBe(screen.getByRole("tabpanel").id);
  expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(first.id);
  act(() => first.focus());
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Disabled tab" }));
  expect(first.getAttribute("aria-selected")).toBe("true");
  await user.keyboard("{Enter}");
  expect(first.getAttribute("aria-selected")).toBe("true");
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(second);
  expect(second.getAttribute("aria-selected")).toBe("true");
  expect(screen.queryByLabelText("Panel input")).toBeNull();
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(first);
});

test("tab switches synchronously unmount inactive form fields before exit animation completes", () => {
  render(<TabExample />);
  expect(screen.getByLabelText("Panel input")).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: "Two" }));
  expect(screen.queryByLabelText("Panel input")).toBeNull();
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
  fireEvent.click(screen.getByRole("tab", { name: "One" }));
  expect((screen.getByLabelText("Panel input") as HTMLInputElement).value).toBe("initial");
});

test("manual vertical Tabs waits for Enter and honors loop=false", async () => {
  const user = userEvent.setup();
  render(<TabExample manual vertical loop={false} />);
  const first = screen.getByRole("tab", { name: "One" });
  const second = screen.getByRole("tab", { name: "Two" });
  expect(screen.getByRole("tablist").getAttribute("aria-orientation")).toBe("vertical");
  act(() => first.focus());
  await user.keyboard("{ArrowDown}{ArrowDown}");
  expect(document.activeElement).toBe(second);
  expect(first.getAttribute("aria-selected")).toBe("true");
  await user.keyboard("{Enter}{ArrowDown}");
  expect(second.getAttribute("aria-selected")).toBe("true");
  expect(document.activeElement).toBe(second);
});

function ControlledRtlTabs({ onChange, rootRef, listRef, triggerRef, panelRef }: {
  onChange: (value: string) => void; rootRef: Ref<HTMLDivElement>; listRef: Ref<HTMLDivElement>;
  triggerRef: Ref<HTMLButtonElement>; panelRef: Ref<HTMLDivElement>;
}) {
  const [value, setValue] = useState("one");
  return <Tabs value={value} dir="rtl" ref={rootRef} onValueChange={next => { onChange(next); setValue(next); }}>
    <TabsList ref={listRef} aria-label="RTL tabs"><TabsTrigger ref={triggerRef} value="one">First RTL</TabsTrigger><TabsTrigger value="two">Second RTL</TabsTrigger></TabsList>
    <TabsContent value="one" ref={panelRef}>First RTL panel</TabsContent><TabsContent value="two">Second RTL panel</TabsContent>
  </Tabs>;
}

test("controlled RTL Tabs retain native refs and report only activated values", async () => {
  const user = userEvent.setup();
  const changes = vi.fn();
  const rootRef = createRef<HTMLDivElement>();
  const listRef = createRef<HTMLDivElement>();
  const triggerRef = createRef<HTMLButtonElement>();
  const panelRef = createRef<HTMLDivElement>();
  render(<ControlledRtlTabs onChange={changes} rootRef={rootRef} listRef={listRef} triggerRef={triggerRef} panelRef={panelRef} />);
  expect(rootRef.current?.dir).toBe("rtl");
  expect(listRef.current).toBe(screen.getByRole("tablist"));
  expect(panelRef.current).toBe(screen.getByRole("tabpanel"));
  act(() => triggerRef.current?.focus());
  await user.keyboard("{ArrowLeft}");
  expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Second RTL" }));
  expect(changes).toHaveBeenCalledExactlyOnceWith("two");
  expect(screen.getByRole("tabpanel").textContent).toBe("Second RTL panel");
});

test("forceMount keeps inactive panel content mounted but hidden", () => {
  render(<TabExample forceMount />);
  const panel = screen.getByText("Second panel").closest('[role="tabpanel"]');
  expect(panel).not.toBeNull();
  expect(panel?.hasAttribute("hidden")).toBe(true);
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
});

test("appearance pickers use Kumo toggles with pressed states, no form submission and persistent preferences", () => {
  const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(<ThemeProvider><MotionPreferenceProvider><form onSubmit={onSubmit}>
    <ThemePicker labels={{ system: "System", light: "Light", dark: "Dark" }} />
    <AccentPicker labels={{ blue: "Blue", violet: "Violet", teal: "Teal", orange: "Orange", rose: "Rose" }} />
    <MotionPicker labels={{ modes: { system: "Follow OS", on: "Motion on", off: "Motion off" }, hints: { system: "OS hint", on: "Enabled hint", off: "Disabled hint" } }} />
  </form></MotionPreferenceProvider></ThemeProvider>);
  const dark = screen.getByRole("button", { name: "Dark" });
  expect(dark.className).toContain("community-appearance-toggle");
  fireEvent.click(dark);
  expect(dark.getAttribute("aria-pressed")).toBe("true");
  expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
  fireEvent.click(screen.getByRole("button", { name: "Motion off" }));
  expect(screen.getByText("Disabled hint")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Violet" }));
  expect(screen.getByRole("button", { name: "Violet" }).getAttribute("aria-pressed")).toBe("true");
  expect(localStorage.getItem(ACCENT_STORAGE_KEY)).toBe("violet");
  expect(onSubmit).not.toHaveBeenCalled();
});
