export const PROFILE_LOCATION_PRECISIONS = ["country", "region", "city"] as const;
export type ProfileLocationPrecision = (typeof PROFILE_LOCATION_PRECISIONS)[number];

export type LiveProfileSettings = {
  country: boolean;
  os: boolean;
  browser: boolean;
  precision: ProfileLocationPrecision;
};

export const DEFAULT_LIVE_PROFILE_SETTINGS: LiveProfileSettings = {
  country: false,
  os: false,
  browser: false,
  precision: "country",
};

export type LiveLocation = {
  countryCode: string | null;
  region: string | null;
  city: string | null;
};

export const EMPTY_LIVE_LOCATION: LiveLocation = { countryCode: null, region: null, city: null };

export type LiveProfileInfo = LiveLocation & {
  os: string | null;
  browser: string | null;
};

export type ProfileObservation = LiveProfileInfo & { observedAt: string };

export function hasVisibleLiveProfile(settings: LiveProfileSettings): boolean {
  return settings.country || settings.os || settings.browser;
}

export function limitLiveLocation(location: LiveLocation, precision: ProfileLocationPrecision): LiveLocation {
  if (!location.countryCode) return EMPTY_LIVE_LOCATION;
  return {
    countryCode: location.countryCode,
    region: precision === "country" ? null : location.region,
    city: precision === "city" ? location.city : null,
  };
}

export function formatLiveLocation(location: LiveLocation, locale: string): string | null {
  if (!location.countryCode) return null;
  let country = location.countryCode;
  try {
    country = new Intl.DisplayNames(locale, { type: "region", fallback: "none" }).of(country) ?? country;
  } catch {
    // The country code remains readable on browsers without region names.
  }
  const fromBroad = [country, location.region, location.city];
  const eastAsian = /^(zh|ja)(-|$)/u.test(locale);
  const parts = eastAsian ? fromBroad : fromBroad.reverse();
  return [...new Set(parts.filter(Boolean))].join(eastAsian ? " · " : ", ");
}
