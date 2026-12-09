import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, type RefObject, useState } from "react";
import { Link, MemoryRouter, useLocation } from "react-router";
import { describe, expect, test, vi } from "vitest";

import { ConfirmationDialog } from "@/client/components/ui/confirmation-dialog";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import {
  Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger,
} from "@/client/components/ui/sheet";
import { Toaster, toast } from "@/client/components/ui/sonner";

function SheetBody() {
  return <SheetContent closeLabel="关闭面板">
    <SheetHeader><SheetTitle>测试面板</SheetTitle><SheetDescription>面板说明</SheetDescription></SheetHeader>
    <input aria-label="面板输入" />
    <SheetClose asChild><button type="button">完成</button></SheetClose>
  </SheetContent>;
}

function Location() {
  return <output aria-label="当前位置">{useLocation().pathname}</output>;
}

function CheckMenu({ change }: { change: (checked: boolean) => void }) {
  const [checked, setChecked] = useState(false);
  return <DropdownMenu><DropdownMenuTrigger>筛选菜单</DropdownMenuTrigger><DropdownMenuContent>
    <DropdownMenuCheckboxItem checked={checked} closeOnClick={false} onCheckedChange={next => {
      change(next); setChecked(next);
    }}>只看收藏</DropdownMenuCheckboxItem>
  </DropdownMenuContent></DropdownMenu>;
}

function DismissibleConfirmation() {
  const [open, setOpen] = useState(false);
  return <><button type="button" onClick={() => setOpen(true)}>打开确认</button>
    <ConfirmationDialog open={open} onOpenChange={setOpen} title="确认修改" description="更改说明"
      confirmLabel="提交" cancelLabel="取消" onConfirm={() => {}} />
  </>;
}

function AsyncConfirmation({ confirm }: { confirm: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  return <><button type="button" onClick={() => setOpen(true)}>执行删除</button>
    <ConfirmationDialog open={open} onOpenChange={setOpen} title="删除资源" description="不可撤销"
      confirmLabel="确认删除" cancelLabel="取消删除" pending={pending} onConfirm={async () => {
        setPending(true);
        await confirm();
        setPending(false);
        setOpen(false);
      }} />
  </>;
}

function RemovedTriggerConfirmation({ fallback }: { fallback: RefObject<HTMLElement | null> }) {
  const [open, setOpen] = useState(false);
  const [removed, setRemoved] = useState(false);
  return <><section ref={fallback} tabIndex={-1} aria-label="资源列表"><h2>资源列表</h2><button type="button">列表操作</button></section>
    {!removed && <button type="button" onClick={() => setOpen(true)}>删除触发器</button>}
    <ConfirmationDialog open={open} onOpenChange={setOpen} title="移除资源" description="描述"
      confirmLabel="移除" cancelLabel="取消" fallbackFocus={() => fallback.current} onConfirm={() => {
        setRemoved(true); setOpen(false);
      }} />
  </>;
}

function UnmountedConfirmation({ fallback }: { fallback: RefObject<HTMLHeadingElement | null> }) {
  const [open, setOpen] = useState(false);
  const [removed, setRemoved] = useState(false);
  return <><h2 ref={fallback} tabIndex={-1}>保留的列表</h2>
    {!removed && <><button type="button" onClick={() => setOpen(true)}>打开后卸载</button>
      <ConfirmationDialog open={open} onOpenChange={setOpen} title="卸载确认" description="说明"
        confirmLabel="确认卸载" cancelLabel="取消" fallbackFocus={() => fallback.current}
        onConfirm={() => setRemoved(true)} />
    </>}
  </>;
}

describe("Kumo 弹层适配", () => {
  test("Sheet asChild 不嵌套按钮，保留 ref、事件，Escape 恢复触发器焦点", async () => {
    const user = userEvent.setup();
    const ref = createRef<HTMLButtonElement>();
    const childClick = vi.fn();
    const wrapperClick = vi.fn();
    render(<Sheet><SheetTrigger asChild onClick={wrapperClick}>
      <button type="button" ref={ref} onClick={childClick}>打开面板</button>
    </SheetTrigger><SheetBody /></Sheet>);
    const trigger = screen.getByRole("button", { name: "打开面板" });
    expect(ref.current).toBe(trigger);
    expect(trigger.querySelector("button")).toBeNull();
    await user.click(trigger);
    expect(childClick).toHaveBeenCalledTimes(1);
    expect(wrapperClick).toHaveBeenCalledTimes(1);
    const dialog = screen.getByRole("dialog", { name: "测试面板" });
    expect(document.getElementById(dialog.getAttribute("aria-describedby") ?? "")?.textContent).toBe("面板说明");
    expect(dialog.className).not.toContain("fui-");
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  test("Sheet 尊重子元素 preventDefault", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(<Sheet onOpenChange={change}><SheetTrigger asChild>
      <button type="button" onClick={event => event.preventDefault()}>不要打开</button>
    </SheetTrigger><SheetBody /></Sheet>);
    await user.click(screen.getByRole("button", { name: "不要打开" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(change).not.toHaveBeenCalled();
  });

  test("Sheet defaultOpen、Tab 焦点约束、外部点击与重新打开", async () => {
    const user = userEvent.setup();
    render(<><button type="button">外部按钮</button><Sheet defaultOpen>
      <SheetTrigger>打开面板</SheetTrigger><SheetBody />
    </Sheet></>);
    const dialog = screen.getByRole("dialog", { name: "测试面板" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    for (let index = 0; index < 5; index++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    const backdrop = document.querySelector('[data-slot="sheet-backdrop"]');
    expect(backdrop).not.toBeNull();
    await user.click(backdrop as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "打开面板" }));
    expect(screen.getByRole("dialog", { name: "测试面板" })).toBeTruthy();
  });

  test("受控 Sheet 只请求父级变更，不擅自关闭", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    const { rerender } = render(<Sheet open onOpenChange={change}><SheetBody /></Sheet>);
    await user.click(screen.getByRole("button", { name: "完成" }));
    expect(change).toHaveBeenCalledWith(false);
    expect(screen.getByRole("dialog")).toBeTruthy();
    rerender(<Sheet open={false} onOpenChange={change}><SheetBody /></Sheet>);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("SheetClose asChild 保留 ref/事件，修饰点击和取消事件不关闭", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    const child = vi.fn();
    const wrapper = vi.fn();
    const ref = createRef<HTMLAnchorElement>();
    render(<Sheet defaultOpen onOpenChange={change}><SheetContent closeLabel="关闭">
      <SheetTitle>链接面板</SheetTitle><SheetDescription>链接说明</SheetDescription>
      <SheetClose asChild onClick={wrapper}><a href="/next" ref={ref} onClick={child}>下一页</a></SheetClose>
      <SheetClose asChild><button type="button" onClick={event => event.preventDefault()}>保持打开</button></SheetClose>
    </SheetContent></Sheet>);
    const link = screen.getByRole("link", { name: "下一页" });
    expect(ref.current).toBe(link);
    fireEvent.click(link, { ctrlKey: true, button: 0 });
    expect(child).toHaveBeenCalledTimes(1);
    expect(wrapper).toHaveBeenCalledTimes(1);
    expect(change).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "保持打开" }));
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(link, { button: 0 });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("Dropdown 保留触发器 ref/事件、禁用项不可激活、键盘选择并恢复焦点", async () => {
    const user = userEvent.setup();
    const select = vi.fn();
    const click = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(<DropdownMenu><DropdownMenuTrigger asChild>
      <button type="button" ref={ref} onClick={click}>操作菜单</button>
    </DropdownMenuTrigger><DropdownMenuContent instant>
      <DropdownMenuLabel>操作</DropdownMenuLabel><DropdownMenuSeparator />
      <DropdownMenuItem disabled>不可选择</DropdownMenuItem>
      <DropdownMenuItem onSelect={select}>选择项目</DropdownMenuItem>
    </DropdownMenuContent></DropdownMenu>);
    const trigger = screen.getByRole("button", { name: "操作菜单" });
    expect(ref.current).toBe(trigger);
    await user.click(trigger);
    expect(click).toHaveBeenCalledTimes(1);
    const menu = screen.getByRole("menu");
    expect(menu.getAttribute("data-kumo-component")).toBe("DropdownMenu");
    await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
    await user.keyboard("{Home}{Enter}");
    expect(select).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeTruthy();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(select).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  test("Dropdown 子触发器取消点击时不打开", async () => {
    const user = userEvent.setup();
    render(<DropdownMenu><DropdownMenuTrigger asChild>
      <button type="button" onClick={event => event.preventDefault()}>不打开菜单</button>
    </DropdownMenuTrigger><DropdownMenuContent><DropdownMenuItem>项目</DropdownMenuItem></DropdownMenuContent></DropdownMenu>);
    await user.click(screen.getByRole("button", { name: "不打开菜单" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  test("Dropdown asChild 路由链接保持 ref、事件与客户端导航", async () => {
    const user = userEvent.setup();
    const click = vi.fn();
    const selected = vi.fn();
    const ref = createRef<HTMLAnchorElement>();
    render(<MemoryRouter><Location /><DropdownMenu><DropdownMenuTrigger>导航菜单</DropdownMenuTrigger>
      <DropdownMenuContent><DropdownMenuItem asChild onSelect={selected}>
        <Link to="/next" ref={ref} onClick={click}>前往页面</Link>
      </DropdownMenuItem></DropdownMenuContent></DropdownMenu></MemoryRouter>);
    await user.click(screen.getByRole("button", { name: "导航菜单" }));
    const link = screen.getByRole("menuitem", { name: "前往页面" });
    expect(ref.current).toBe(link);
    expect(link.getAttribute("href")).toBe("/next");
    await user.click(link);
    expect(click).toHaveBeenCalledTimes(1);
    expect(selected).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("当前位置").textContent).toBe("/next");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  test("Dropdown checkbox 键盘切换、受控值更新且可保持菜单打开", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    render(<CheckMenu change={change} />);
    const trigger = screen.getByRole("button", { name: "筛选菜单" });
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    const item = await screen.findByRole("menuitemcheckbox", { name: "只看收藏" });
    await waitFor(() => expect(document.activeElement).toBe(item));
    expect(item.getAttribute("aria-checked")).toBe("false");
    await user.keyboard(" ");
    expect(change).toHaveBeenCalledWith(true);
    expect(item.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("menu")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  test("Dropdown 取消和禁用的链接不选择、不导航、不关闭", async () => {
    const user = userEvent.setup();
    const selected = vi.fn();
    render(<MemoryRouter><Location /><DropdownMenu><DropdownMenuTrigger>链接菜单</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem asChild onSelect={selected}><Link to="/cancelled" onClick={event => event.preventDefault()}>取消导航</Link></DropdownMenuItem>
        <DropdownMenuItem asChild disabled onSelect={selected}><Link to="/disabled">禁用导航</Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu></MemoryRouter>);
    await user.click(screen.getByRole("button", { name: "链接菜单" }));
    await user.click(screen.getByRole("menuitem", { name: "取消导航" }));
    expect(screen.getByLabelText("当前位置").textContent).toBe("/");
    expect(screen.getByRole("menu")).toBeTruthy();
    await user.click(screen.getByRole("menuitem", { name: "禁用导航" }));
    expect(screen.getByLabelText("当前位置").textContent).toBe("/");
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(selected).not.toHaveBeenCalled();
  });

  test("确认框约束 Tab 焦点、阻止外部点击且空闲时 Escape 关闭", async () => {
    const user = userEvent.setup();
    render(<DismissibleConfirmation />);
    const trigger = screen.getByRole("button", { name: "打开确认" });
    await user.click(trigger);
    const dialog = screen.getByRole("alertdialog", { name: "确认修改" });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    for (let index = 0; index < 4; index++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    const backdrop = document.querySelector<HTMLElement>('[data-slot="confirmation-backdrop"]');
    expect(backdrop).not.toBeNull();
    if (backdrop) await user.click(backdrop);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  test("确认框 pending 时等待 Promise，由调用者决定关闭，不重复执行", async () => {
    const user = userEvent.setup();
    let finish = () => {};
    const promise = new Promise<void>(resolve => { finish = resolve; });
    const confirm = vi.fn(() => promise);
    render(<AsyncConfirmation confirm={confirm} />);
    const trigger = screen.getByRole("button", { name: "执行删除" });
    await user.click(trigger);
    const dialog = screen.getByRole("alertdialog", { name: "删除资源" });
    expect(document.getElementById(dialog.getAttribute("aria-describedby") ?? "")?.textContent).toBe("不可撤销");
    expect(dialog.className).not.toContain("fui-");
    await user.click(within(dialog).getByRole("button", { name: "确认删除" }));
    expect(dialog.getAttribute("aria-busy")).toBe("true");
    expect(within(dialog).getByRole("button", { name: "取消删除" }).hasAttribute("disabled")).toBe(true);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "确认删除" }));
    expect(confirm).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); await promise; });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  test("确认框触发器移除时恢复到调用方指定焦点", async () => {
    const user = userEvent.setup();
    const fallback = createRef<HTMLElement>();
    render(<RemovedTriggerConfirmation fallback={fallback} />);
    await user.click(screen.getByRole("button", { name: "删除触发器" }));
    await user.click(screen.getByRole("button", { name: "移除" }));
    await waitFor(() => expect(document.activeElement).toBe(fallback.current));
  });

  test("确认框连同触发器一起卸载后仍恢复 fallback 焦点", async () => {
    const user = userEvent.setup();
    const fallback = createRef<HTMLHeadingElement>();
    render(<UnmountedConfirmation fallback={fallback} />);
    await user.click(screen.getByRole("button", { name: "打开后卸载" }));
    await user.click(screen.getByRole("button", { name: "确认卸载" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(fallback.current));
  });

  test("toast show/success/error/dismiss 不依赖外层 Provider，重新挂载不重放", async () => {
    const { unmount } = render(<Toaster containerAriaLabel="通知" />);
    act(() => {
      toast.show("普通消息");
      toast.success("保存成功");
      toast.error("保存失败");
    });
    const list = await screen.findByRole("list", { name: "通知" });
    for (const message of ["普通消息", "保存成功", "保存失败"]) {
      expect(within(list).getByText(message)).toBeTruthy();
    }
    expect(list.querySelector('[data-slot="toast"][data-intent="error"]')).toBeTruthy();
    act(() => { toast.dismiss(); });
    await waitFor(() => expect(screen.queryByRole("list", { name: "通知" })).toBeNull());
    act(() => { toast.success("旧消息"); });
    await screen.findByText("旧消息");
    unmount();
    act(() => { toast.success("离线消息"); });
    render(<Toaster containerAriaLabel="通知" />);
    expect(screen.queryByText("旧消息")).toBeNull();
    expect(screen.queryByText("离线消息")).toBeNull();
  });
});
