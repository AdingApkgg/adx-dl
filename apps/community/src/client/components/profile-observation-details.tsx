import { m } from "@/paraglide/messages.js";
import { getLocale } from "@/paraglide/runtime.js";
import { formatLiveLocation, type LiveProfileInfo } from "@/shared/live-profile";

export function ProfileObservationDetails({ observation }: { observation?: LiveProfileInfo | null }) {
  if (!observation) return null;
  const location = formatLiveLocation(observation, getLocale());
  const { os, browser } = observation;
  if (!location && !os && !browser) return null;
  return (
    <ul aria-label={m.profile_observation_at_post()} className="flex min-w-0 list-none flex-wrap gap-x-3 gap-y-1 p-0 text-base text-muted-foreground">
      {location ? <li className="min-w-0 break-words">{m.user_page_live_location({ location })}</li> : null}
      {os ? <li className="min-w-0 break-words">{m.user_page_live_os({ name: os })}</li> : null}
      {browser ? <li className="min-w-0 break-words">{m.user_page_live_browser({ name: browser })}</li> : null}
    </ul>
  );
}
