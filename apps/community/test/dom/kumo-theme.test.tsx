import { useTheme } from "@astrodx/ui/theme";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import { AppProviders } from "@/client/components/app-providers";
import { ThemeBootScript } from "@/client/components/theme-boot-script";

function Preferences() {
  const { setTheme, setAccent } = useTheme();
  return <><button type="button" onClick={() => setTheme("light")}>Light</button><button type="button" onClick={() => setTheme("dark")}>Dark</button><button type="button" onClick={() => setAccent("teal")}>Teal</button></>;
}

test("Kumo follows persisted mode and runtime theme/accent changes on the portal ancestor", async () => {
  localStorage.setItem("theme", "dark");
  render(<AppProviders><Preferences /></AppProviders>);
  await waitFor(() => expect(document.documentElement.dataset.mode).toBe("dark"));
  expect(document.documentElement.dataset.theme).toBe("kumo");
  fireEvent.click(screen.getByRole("button", { name: "Light" }));
  await waitFor(() => expect(document.documentElement.dataset.mode).toBe("light"));
  expect(document.documentElement.classList.contains("dark")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Teal" }));
  expect(document.documentElement.dataset.accent).toBe("teal");
  fireEvent.click(screen.getByRole("button", { name: "Dark" }));
  await waitFor(() => expect(document.documentElement.dataset.mode).toBe("dark"));
});

test.each(["light", "dark"])("the pre-hydration boot script resolves Kumo %s before paint", mode => {
  localStorage.setItem("theme", mode);
  const { container } = render(<ThemeBootScript />);
  const source = container.querySelector("script")!.textContent!;
  // Execute the exact fixed script emitted by SSR, not a reimplementation of it.
  new Function(source)();
  expect(document.documentElement.dataset.theme).toBe("kumo");
  expect(document.documentElement.dataset.mode).toBe(mode);
});
