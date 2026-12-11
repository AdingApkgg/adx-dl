"use client";

import Link from "next/link";
import type { ComponentPropsWithRef, MouseEvent } from "react";

import { storePreferredLocale } from "@/app/locale-preference";
import type { Locale } from "@/lib/i18n";
import { buildLocaleNavigationHref } from "@/lib/site-url";

type LocaleNavigationLinkProps = ComponentPropsWithRef<"a"> & {
  href: string;
  targetLocale: Locale;
  navigateWithSuffix?: (href: string) => void;
};

export function LocaleNavigationLink({
  href,
  targetLocale,
  navigateWithSuffix,
  onClick,
  onAuxClick,
  onContextMenu,
  ...props
}: LocaleNavigationLinkProps) {
  if (href.startsWith("https://")) {
    const syncHref = (event: MouseEvent<HTMLAnchorElement>) => {
      // The current filters and fragment may have changed since render. Update
      // the anchor before its default action, including open-in-new-tab clicks.
      const { pathname, search, hash } = window.location;
      event.currentTarget.href = `${buildLocaleNavigationHref(pathname, targetLocale)}${search}${hash}`;
    };

    return (
      <a
        {...props}
        href={href}
        onClick={(event) => {
          syncHref(event);
          onClick?.(event);
        }}
        onAuxClick={(event) => {
          syncHref(event);
          onAuxClick?.(event);
        }}
        onContextMenu={(event) => {
          syncHref(event);
          onContextMenu?.(event);
        }}
      />
    );
  }

  return (
    <Link
      {...props}
      href={href}
      onAuxClick={onAuxClick}
      onContextMenu={onContextMenu}
      onClick={(event) => {
        // Keep the same-origin preference and navigation behavior on the unified site.
        storePreferredLocale(targetLocale);
        if (
          navigateWithSuffix &&
          !event.defaultPrevented &&
          event.button === 0 &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey
        ) {
          const { search, hash } = window.location;
          if (search || hash) {
            event.preventDefault();
            navigateWithSuffix(`${href}${search}${hash}`);
          }
        }
        onClick?.(event);
      }}
    />
  );
}
