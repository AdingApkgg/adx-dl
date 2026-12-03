import { MotionSurface } from "../components/motion-ui";
import { Alert } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { CardContent, CardFooter, CardHeader, CardTitle, CardDescription } from "@/client/components/ui/card";
import { Checkbox, Select } from "@/client/components/ui/form-controls";
import { toast } from "@/client/components/ui/sonner";
import { dehydrate, HydrationBoundary, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router";

import { m } from "@/paraglide/messages.js";
import { getLocale, localizeHref } from "@/paraglide/runtime.js";
import { okJson } from "@/shared/api-client";
import { parseBio } from "@/shared/bio";
import type { DeviceNames } from "@/shared/device-names";
import {
  DEFAULT_LIVE_PROFILE_SETTINGS,
  formatLiveLocation,
  limitLiveLocation,
  type LiveLocation,
  type LiveProfileSettings,
  PROFILE_LOCATION_PRECISIONS,
  type ProfileLocationPrecision,
} from "@/shared/live-profile";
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
import { refreshProfileObservation } from "../lib/live-profile";
import { LocationPermissionDenied, type ProfileLocationMethod, previewProfileLocation } from "../lib/profile-location";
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
      <ProfileForm key={me.id} userId={me.id} initialName={profile.name} initialBio={profile.bio}
        initialLiveProfile={profile.liveProfile ?? DEFAULT_LIVE_PROFILE_SETTINGS} />
    </main>
  );
}

function CurrentDeviceSummary() {
  const [names, setNames] = useState<DeviceNames | null>(null);

  useEffect(() => {
    let mounted = true;
    void import("@/shared/device-names").then(({ parseDeviceNames }) => {
      if (mounted) setNames(parseDeviceNames(navigator.userAgent, { knownBrowserOnly: true }));
    }).catch(() => {
      if (mounted) setNames({ os: null, browser: null });
    });
    return () => { mounted = false; };
  }, []);

  const fallback = names ? m.profile_device_unknown() : "—";
  return (
    <dl aria-label={m.settings_device_current()} className="grid gap-x-6 gap-y-1 border-t pt-2 text-sm sm:grid-cols-2">
      <div className="flex flex-wrap gap-x-2">
        <dt className="text-muted-foreground">{m.profile_device_os()}</dt>
        <dd className="font-medium">{names?.os ?? fallback}</dd>
      </div>
      <div className="flex flex-wrap gap-x-2">
        <dt className="text-muted-foreground">{m.profile_device_browser()}</dt>
        <dd className="font-medium">{names?.browser ?? fallback}</dd>
      </div>
    </dl>
  );
}

const precisionLabels = {
  country: m.profile_live_precision_country,
  region: m.profile_live_precision_region,
  city: m.profile_live_precision_city,
} satisfies Record<ProfileLocationPrecision, () => string>;

function ProfileForm({ userId, initialName, initialBio, initialLiveProfile }: {
  userId: string; initialName: string; initialBio: string; initialLiveProfile: LiveProfileSettings;
}) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const [name, setName] = useState(initialName);
  const [bio, setBio] = useState(initialBio);
  const [liveProfile, setLiveProfile] = useState(initialLiveProfile);
  const [savedLiveProfile, setSavedLiveProfile] = useState(initialLiveProfile);
  const precisionInput = useId();
  const devicePreview = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState<ProfileLocationMethod | null>(null);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [locationPreview, setLocationPreview] = useState<LiveLocation | null>(null);
  const [showDevice, setShowDevice] = useState(false);
  const locationRequest = useRef<AbortController | null>(null);

  useEffect(() => () => locationRequest.current?.abort(), []);

  function cancelLocation() {
    locationRequest.current?.abort();
    locationRequest.current = null;
    setLocating(null);
    setLocationStatus(null);
    setLocationPreview(null);
  }

  async function locate(method: ProfileLocationMethod) {
    locationRequest.current?.abort();
    const request = new AbortController();
    locationRequest.current = request;
    setLocating(method);
    setLocationPreview(null);
    setLocationStatus(m.profile_location_pending());
    try {
      const preview = await previewProfileLocation(method, request.signal);
      if (request.signal.aborted) return;
      if (!preview.countryCode) {
        setLocationStatus(m.profile_location_no_match());
        return;
      }
      setLocationPreview(preview);
      setLocationStatus(null);
      if (liveProfile.country && savedLiveProfile.country) {
        await refreshProfileObservation(userId, method === "gps" ? preview.countryCode : undefined, request.signal);
      }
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
    const visibilityChanges = {
      ...(liveProfile.country !== savedLiveProfile.country ? { country: liveProfile.country } : {}),
      ...(liveProfile.os !== savedLiveProfile.os ? { os: liveProfile.os } : {}),
      ...(liveProfile.browser !== savedLiveProfile.browser ? { browser: liveProfile.browser } : {}),
      ...(liveProfile.precision !== savedLiveProfile.precision ? { precision: liveProfile.precision } : {}),
    };
    setPending(true);
    setError(null);
    try {
      const updated = await okJson(await getBrowserApi().api.v1.me.profile.$patch({
        json: {
          name: nickname,
          bio: cleanBio,
          ...(Object.keys(visibilityChanges).length ? { liveProfile: visibilityChanges } : {}),
        },
      }));
      setName(updated.name);
      setBio(updated.bio);
      const preferences = updated.liveProfile ?? DEFAULT_LIVE_PROFILE_SETTINGS;
      setLiveProfile(preferences);
      setSavedLiveProfile(preferences);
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

  const place = locationPreview ? formatLiveLocation(limitLiveLocation(locationPreview, liveProfile.precision), getLocale()) : null;
  const visibilityControls = [
    ["country", m.profile_live_show_location()],
    ["os", m.profile_live_show_os()],
    ["browser", m.profile_live_show_browser()],
  ] as const;

  // 表单卡片（spec 第 7.5 节）。
  return (
    <form onSubmit={save} aria-labelledby="settings-details-title">
      <MotionSurface as="card"><CardHeader><CardTitle asChild><h2 id="settings-details-title">{m.ui_account_details()}</h2></CardTitle><CardDescription>{m.ui_account_details_hint()}</CardDescription></CardHeader>
        <CardContent className="space-y-5">
          <ProfileFields name={name} bio={bio} onNameChange={setName} onBioChange={setBio} />
          <fieldset className="space-y-3">
            <legend className="font-semibold">{m.profile_live_heading()}</legend>
            <p className="text-sm text-muted-foreground">{m.profile_live_hint()}</p>
            <div className="grid gap-x-4 sm:grid-cols-2">
              {visibilityControls.map(([field, text]) => (
                <label key={field} className="flex min-h-11 items-center gap-2 text-sm">
                  <Checkbox name={field} checked={liveProfile[field]} disabled={pending}
                    onChange={({ currentTarget: { checked } }) => {
                      if (field === "country" && !checked) cancelLocation();
                      setLiveProfile(current => ({ ...current, [field]: checked }));
                    }} />
                  <span>{text}</span>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={precisionInput} className="text-sm">{m.profile_live_precision()}</label>
              <Select id={precisionInput} name="precision" className="min-h-11" value={liveProfile.precision} disabled={pending}
                onChange={({ currentTarget: { value } }) => {
                  const precision = PROFILE_LOCATION_PRECISIONS.find(item => item === value);
                  if (precision) setLiveProfile(current => ({ ...current, precision }));
                }}>
                {PROFILE_LOCATION_PRECISIONS.map(precision => (
                  <option key={precision} value={precision}>{precisionLabels[precision]()}</option>
                ))}
              </Select>
            </div>
            <p className="text-xs text-muted-foreground">{m.profile_live_precision_hint()}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="min-h-11"
                aria-busy={locating === "gps"} disabled={pending || locating === "gps"} onClick={() => void locate("gps")}>
                {m.profile_location_gps()}
              </Button>
              <Button type="button" variant="outline" className="min-h-11"
                aria-busy={locating === "ip"} disabled={pending || locating === "ip"} onClick={() => void locate("ip")}>
                {m.profile_location_ip()}
              </Button>
              <Button type="button" variant="outline" className="min-h-11" aria-expanded={showDevice}
                aria-controls={devicePreview} onClick={() => setShowDevice(value => !value)}>
                {showDevice ? m.profile_device_preview_hide() : m.profile_device_preview()}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{m.profile_location_hint()}</p>
            <p role="status" aria-atomic="true" className="text-sm text-muted-foreground">
              {place ? m.profile_location_preview({ place }) : locationStatus}
            </p>
            <div id={devicePreview}>{showDevice ? <CurrentDeviceSummary /> : null}</div>
          </fieldset>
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
