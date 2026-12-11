"use client";

import { useRouter } from "next/navigation";
import { CheckIcon, GlobeIcon } from "lucide-react";

import { EASE_OUT, motion, springSoft } from "@astrodx/ui/motion";
import { Button } from "@astrodx/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@astrodx/ui/components/dropdown-menu";
import {
  getDictionary,
  getHtmlLang,
  locales,
  type Locale,
} from "@/lib/i18n";
import { buildLocaleNavigationHref } from "@/lib/site-url";
import { LocaleNavigationLink } from "./locale-navigation-link";

type LanguageSwitcherProps = {
  locale: Locale;
  pathname: string;
};

// framer-motion 12: motion() is removed, wrap components via motion.create.
const MotionButton = motion.create(Button);

const globeWobble = {
  hover: { rotate: [0, -12, 10, 0], transition: { duration: 0.6, ease: EASE_OUT } },
};

export function LanguageSwitcher({ locale, pathname }: LanguageSwitcherProps) {
  const router = useRouter();
  const dictionary = getDictionary(locale);

  const navigateWithSuffix = (href: string) => router.push(href, { scroll: false });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <MotionButton
          variant="outline"
          size="icon-sm"
          aria-label={dictionary.nav.languageLabel}
          title={dictionary.nav.languageLabel}
          whileHover="hover"
          whileTap={{ scale: 0.94 }}
          transition={springSoft}
        >
          {/* The "hover" variant propagates from the button, so the globe
              wobbles while the button itself only scales on tap. */}
          <motion.span variants={globeWobble} className="inline-flex">
            <GlobeIcon />
          </motion.span>
        </MotionButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {locales.map((targetLocale) => {
          const isActive = targetLocale === locale;
          return (
            <DropdownMenuItem key={targetLocale} asChild>
              <LocaleNavigationLink
                href={buildLocaleNavigationHref(pathname, targetLocale)}
                targetLocale={targetLocale}
                navigateWithSuffix={navigateWithSuffix}
                lang={getHtmlLang(targetLocale)}
                aria-current={isActive ? "true" : undefined}
                data-state={isActive ? "checked" : undefined}
              >
                {getDictionary(targetLocale).localeLabel}
                {/* Menu content mounts on open, so the check pops every time
                    the menu opens — client-only UI, nothing serialized. */}
                {isActive ? (
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={springSoft}
                    className="ml-auto inline-flex"
                  >
                    <CheckIcon />
                  </motion.span>
                ) : null}
              </LocaleNavigationLink>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
