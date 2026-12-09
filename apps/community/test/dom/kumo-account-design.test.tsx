import { dehydrate, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentType, useState } from "react";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";

import { PasswordSettingsForm } from "@/client/components/local-login-form";
import { ProfileFields } from "@/client/components/profile-fields";
import SettingsAccount from "@/client/routes/settings-account";
import SettingsProfile from "@/client/routes/settings-profile";
import { m } from "@/paraglide/messages.js";
import { DEFAULT_LIVE_PROFILE_SETTINGS } from "@/shared/live-profile";
import { makeQueryClient } from "@/shared/query-client";

function viewSettings(kind: "account" | "profile") {
  const client = makeQueryClient();
  const user = { id: "design-owner", publicId: "7", name: "Owner", status: "active", image: null };
  client.setQueryData(["me"], user);
  client.setQueryData(["me", "profile", user.id], {
    name: user.name, bio: "Biography", image: null, avatarRevision: 0,
    liveProfile: DEFAULT_LIVE_PROFILE_SETTINGS,
  });
  client.setQueryData(["me", "logins", user.id], { accounts: [], passkeys: [] });
  client.setQueryData(["me", "sessions", user.id], { sessions: [] });
  client.setQueryData(["login-options"], { turnstileSiteKey: "", qq: { available: false } });
  const Page = (kind === "account" ? SettingsAccount : SettingsProfile) as unknown as ComponentType<{
    loaderData: { userId: string; dehydratedState: ReturnType<typeof dehydrate> };
  }>;
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[`/settings/${kind}`]}>
    <Page loaderData={{ userId: user.id, dehydratedState: dehydrate(client) }} />
  </MemoryRouter></QueryClientProvider>);
}

function EditableProfile() {
  const [name, setName] = useState("阿丁");
  const [bio, setBio] = useState("  😀a  ");
  return <ProfileFields name={name} bio={bio} onNameChange={setName} onBioChange={setBio} />;
}

test("profile fields expose their visible help as accessible descriptions", async () => {
  render(<EditableProfile />);
  const person = userEvent.setup();
  const nickname = screen.getByRole("textbox", {
    name: m.profile_nickname(), description: m.profile_nickname_hint(),
  });
  const bio = screen.getByRole("textbox", {
    name: m.profile_bio(),
    description: `${m.profile_bio_hint()} ${m.profile_bio_count({ count: 2, max: 300 })}`,
  });

  await person.tab();
  expect(document.activeElement).toBe(nickname);
  expect(nickname.getAttribute("autocomplete")).toBe("nickname");
  expect(nickname.hasAttribute("required")).toBe(true);
  expect(nickname.hasAttribute("maxlength")).toBe(false);
  expect(bio.hasAttribute("maxlength")).toBe(false);

  await person.tab();
  expect(document.activeElement).toBe(bio);
  await person.clear(bio);
  await person.type(bio, "  😀😀a  ");
  expect(screen.getByRole("textbox", {
    name: m.profile_bio(),
    description: `${m.profile_bio_hint()} ${m.profile_bio_count({ count: 3, max: 300 })}`,
  })).toBe(bio);
});

test("password setup associates its constraints and mismatch error with the affected controls", async () => {
  render(<PasswordSettingsForm reauthHref="/login?reauth=1" onSaved={() => {}} />);
  const person = userEvent.setup();
  const username = screen.getByRole("textbox", {
    name: m.login_password_username(), description: m.settings_password_username_hint(),
  });
  const password = screen.getByLabelText(m.login_password_new());
  const confirmation = screen.getByLabelText(m.login_password_confirm());
  const help = document.getElementById(password.getAttribute("aria-describedby") ?? "");
  expect(help?.textContent).toBe(m.settings_password_requirements());
  await person.type(username, "example.user");
  await person.type(password, "test-only password ");
  await person.type(confirmation, "test-only password");
  await person.click(screen.getByRole("button", { name: m.settings_password_bind() }));
  expect(confirmation.getAttribute("aria-invalid")).toBe("true");
  const error = document.getElementById(confirmation.getAttribute("aria-describedby") ?? "");
  expect(error?.textContent).toBe(m.error_password_mismatch());
  expect(screen.getByRole("alert")).toBe(error);
});

test("account settings expose task sections and keep deletion controls in their own named form", () => {
  viewSettings("account");
  expect(screen.getByRole("heading", { level: 1, name: m.settings_account_title() })).toBeTruthy();
  for (const name of [m.settings_logins_heading(), m.settings_devices_heading(), m.settings_delete_heading()]) {
    const section = screen.getByRole("region", { name });
    expect(within(section).getByRole("heading", { level: 2, name })).toBeTruthy();
  }
  const danger = screen.getByRole("region", { name: m.settings_delete_heading() });
  const deletionForm = within(danger).getByRole("form", { name: m.settings_delete_heading() });
  expect(within(deletionForm).getByRole("checkbox", {
    name: m.settings_delete_content(), description: m.settings_delete_content_default(),
  })).toBeTruthy();
  expect((within(deletionForm).getByRole("button", { name: m.settings_delete_submit() }) as HTMLButtonElement).disabled).toBe(true);
});

test("profile settings expose one heading per task and describe the native privacy select", () => {
  viewSettings("profile");
  expect(screen.getByRole("heading", { level: 1, name: m.settings_profile_title() })).toBeTruthy();
  expect(screen.getAllByRole("heading", { level: 2 }).map(heading => heading.textContent)).toEqual([
    m.avatar_title(), m.ui_account_details(),
  ]);
  const details = screen.getByRole("form", { name: m.ui_account_details() });
  expect(within(details).getByRole("heading", { level: 3, name: m.profile_live_heading() })).toBeTruthy();
  const privacy = within(details).getByRole("group", {
    name: m.profile_live_heading(), description: m.profile_live_hint(),
  });
  expect(within(privacy).getByRole("combobox", {
    name: m.profile_live_precision(), description: m.profile_live_precision_hint(),
  }).tagName).toBe("SELECT");
});

test("editing one profile does not change another profile's associated counter", async () => {
  render(<><EditableProfile /><EditableProfile /></>);
  const person = userEvent.setup();
  const bios = screen.getAllByRole("textbox", { name: m.profile_bio() });
  await person.clear(bios[0]!);
  await person.type(bios[0]!, "abcde");
  expect(screen.getByRole("textbox", {
    name: m.profile_bio(),
    description: `${m.profile_bio_hint()} ${m.profile_bio_count({ count: 5, max: 300 })}`,
  })).toBe(bios[0]);
  expect(screen.getByRole("textbox", {
    name: m.profile_bio(),
    description: `${m.profile_bio_hint()} ${m.profile_bio_count({ count: 2, max: 300 })}`,
  })).toBe(bios[1]);
});
