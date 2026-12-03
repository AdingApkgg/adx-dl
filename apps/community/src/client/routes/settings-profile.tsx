import { MotionSurface } from "../components/motion-ui";
import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { CardContent, CardFooter, CardHeader, CardTitle, CardDescription } from "@/client/components/ui/card";
import { Checkbox } from "@/client/components/ui/form-controls";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { toast } from "@/client/components/ui/sonner";
import { dehydrate, HydrationBoundary, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router";

import { m } from "@/paraglide/messages.js";
import { localizeHref } from "@/paraglide/runtime.js";
import { okJson } from "@/shared/api-client";
import { parseBio } from "@/shared/bio";
import { COUNTRY_REGION_MAX, parseCountryRegion } from "@/shared/country-region";
import { parseNickname } from "@/shared/nickname";
import { apiContext, queryClientContext } from "@/shared/router-context";

import { AvatarUpload } from "../components/avatar-upload";
import { Avatar } from "../components/avatar";
import { PageTitle } from "../components/page-title";
import { SettingsNavigation } from "../components/settings-navigation";
import { ProfileFields } from "../components/profile-fields";
import { accountErrorRedirect } from "../lib/account-errors";
import { errorMessage } from "../lib/auth-errors";
import { getBrowserApi, getRenderApi } from "../lib/browser";
import { LocationPermissionDenied, type ProfileLocationMethod, suggestProfileLocation } from "../lib/profile-location";
import { requireUser } from "../lib/require-user";
import { meQuery } from "../queries/me";
import { profileQuery } from "../queries/profile";
import type { Route } from "./+types/settings-profile";

export async function loader({ context, url }: Route.LoaderArgs) {
  const user = await requireUser(context, url);
  const queryClient = context.get(queryClientContext);
  await queryClient.query(profileQuery(context.get(apiContext), user.id));
  return { userId: user.id, dehydratedState: dehydrate(queryClient) };
}

export function meta() {
  return [
    { title: `${m.settings_profile_title()} - ${m.site_name()}` },
    { name: "robots", content: "noindex" },
  ];
}

export default function SettingsProfile({ loaderData }: Route.ComponentProps) {
  return (
    <HydrationBoundary state={loaderData.dehydratedState}>
      <ProfileContent key={loaderData.userId} userId={loaderData.userId} />
    </HydrationBoundary>
  );
}

function ProfileContent({ userId }: { userId: string }) {
  const api = getRenderApi();
  const { data: me } = useQuery(meQuery(api));
  const { data: profile } = useQuery({ ...profileQuery(api, userId), enabled: me?.id === userId && me.status === "active" });
  if (!me || me.id !== userId || me.status !== "active" || !profile) {
    return null;
  }
  return (
    <main className="community-settings-page space-y-6">
      <div className="community-page-heading"><PageTitle description={m.ui_account_profile_hint()}>{m.settings_profile_title()}</PageTitle><Button asChild variant="outline" className="min-h-11"><Link to={localizeHref(`/u/${me.publicId ?? me.id}`)}>{m.profile_view_page()}</Link></Button></div>
      <SettingsNavigation view="profile" />
      <div className="community-panel flex min-w-0 items-center gap-4"><Avatar image={profile.image} id={me.id} name={profile.name} size={64} /><div className="min-w-0 space-y-1"><p className="break-words font-semibold">{profile.name}</p><p className="text-sm text-muted-foreground">{m.user_page_id({ id: me.publicId ?? me.id })}</p></div></div>
      <section id="settings-avatar" aria-labelledby="settings-avatar-title" className="space-y-3"><h2 id="settings-avatar-title" className="community-section-title">{m.ui_account_avatar()}</h2><AvatarUpload userId={me.id} image={profile.image} revision={profile.avatarRevision} compact={profile.compactAvatar} /></section>
      <ProfileForm key={me.id} initialName={profile.name} initialBio={profile.bio}
        initialRegion={{ countryRegion: profile.countryRegion ?? "", showCountryRegion: profile.showCountryRegion ?? false }} />
    </main>
  );
}

type RegionPreferences = { countryRegion: string; showCountryRegion: boolean };

function ProfileForm({ initialName, initialBio, initialRegion }: { initialName: string; initialBio: string; initialRegion: RegionPreferences }) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const [name, setName] = useState(initialName);
  const [bio, setBio] = useState(initialBio);
  const [region, setRegion] = useState(initialRegion);
  const [savedRegion, setSavedRegion] = useState(initialRegion);
  const regionInput = useId();
  const regionHint = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState<ProfileLocationMethod | null>(null);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const locationRequest = useRef<AbortController | null>(null);

  useEffect(() => () => locationRequest.current?.abort(), []);

  function cancelLocation() {
    locationRequest.current?.abort();
    locationRequest.current = null;
    setLocating(null);
    setLocationStatus(null);
  }

  async function locate(method: ProfileLocationMethod) {
    locationRequest.current?.abort();
    const request = new AbortController();
    locationRequest.current = request;
    setLocating(method);
    setLocationStatus(m.profile_location_pending());
    try {
      const countryRegion = await suggestProfileLocation(method, request.signal);
      if (request.signal.aborted) return;
      if (!countryRegion) {
        setLocationStatus(m.profile_location_no_match());
        return;
      }
      setRegion(current => ({ ...current, countryRegion }));
      setLocationStatus(m.profile_location_filled());
    } catch (failure) {
      if (request.signal.aborted) return;
      setLocationStatus(failure instanceof LocationPermissionDenied
        ? m.profile_location_denied()
        : m.profile_location_unavailable());
    } finally {
      if (locationRequest.current === request && !request.signal.aborted) {
        locationRequest.current = null;
        setLocating(null);
      }
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    cancelLocation();
    // 和服务端同一套规则，先在这里挡一次，不用等请求回来。
    const nickname = parseNickname(name);
    if (nickname === null) {
      setError(m.error_nickname_invalid());
      return;
    }
    const cleanBio = parseBio(bio);
    if (cleanBio === null) {
      setError(m.error_bio_too_long());
      return;
    }
    const countryRegion = parseCountryRegion(region.countryRegion);
    if (countryRegion === null) {
      setError(m.error_profile_country_region_invalid({ max: COUNTRY_REGION_MAX }));
      return;
    }
    // 只提交本表单修改过的地区字段，避免较早打开的标签页在保存简介时重新公开地区。
    const regionChanges = {
      ...(countryRegion !== savedRegion.countryRegion ? { countryRegion } : {}),
      ...(region.showCountryRegion !== savedRegion.showCountryRegion ? { showCountryRegion: region.showCountryRegion } : {}),
    };
    setPending(true);
    setError(null);
    try {
      const updated = await okJson(await getBrowserApi().api.v1.me.profile.$patch({ json: { name: nickname, bio: cleanBio, ...regionChanges } }));
      setName(updated.name);
      setBio(updated.bio);
      const preferences = { countryRegion: updated.countryRegion ?? "", showCountryRegion: updated.showCountryRegion ?? false };
      setRegion(preferences);
      setSavedRegion(preferences);
      // 刷新账号与公开主页缓存，避免个人设置保存后仍显示旧数据。
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["me"] }),
        queryClient.invalidateQueries({ queryKey: ["users"] }),
      ]);
      // 成功用 toast 提示，出错仍然显示在表单旁边（spec 第 7.3 节）。
      toast.success(m.profile_saved());
    } catch (failure) {
      const target = accountErrorRedirect(failure, `${location.pathname}${location.search}`);
      if (target) {
        window.location.assign(target);
        return;
      }
      setError(errorMessage(failure) ?? m.error_unknown());
    } finally {
      setPending(false);
    }
  }

  // 表单卡片（spec 第 7.5 节）。
  return (
    <form onSubmit={save} aria-labelledby="settings-details-title">
      <MotionSurface as="card"><CardHeader><CardTitle asChild><h2 id="settings-details-title">{m.ui_account_details()}</h2></CardTitle><CardDescription>{m.ui_account_details_hint()}</CardDescription></CardHeader>
        <CardContent className="space-y-5">
          <ProfileFields name={name} bio={bio} onNameChange={setName} onBioChange={setBio} />
          <div className="space-y-2">
            <Label htmlFor={regionInput}>{m.profile_country_region()}</Label>
            <Input id={regionInput} name="countryRegion" value={region.countryRegion} autoComplete="off"
              aria-describedby={regionHint} disabled={pending}
              onChange={({ target: { value } }) => {
                cancelLocation();
                setRegion(current => ({ ...current, countryRegion: value }));
              }} />
            <p id={regionHint} className="text-xs text-muted-foreground">{m.profile_country_region_hint()}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="min-h-11"
                aria-busy={locating === "gps"} disabled={pending || locating === "gps"} onClick={() => void locate("gps")}>
                {m.profile_location_gps()}
              </Button>
              <Button type="button" variant="outline" className="min-h-11"
                aria-busy={locating === "ip"} disabled={pending || locating === "ip"} onClick={() => void locate("ip")}>
                {m.profile_location_ip()}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{m.profile_location_hint()}</p>
            <p role="status" aria-atomic="true" className="text-sm text-muted-foreground">{locationStatus}</p>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <Checkbox name="showCountryRegion" checked={region.showCountryRegion} disabled={pending}
                onChange={({ currentTarget: { checked } }) => setRegion(current => ({ ...current, showCountryRegion: checked }))} />
              <span>{m.profile_show_country_region()}</span>
            </label>
          </div>
          {error ? <Alert variant="destructive">{error}</Alert> : null}
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={pending}>
            {pending ? m.login_working() : m.profile_save()}
          </Button>
        </CardFooter>
      </MotionSurface>
    </form>
  );
}
