"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { SearchIcon } from "lucide-react";

import { AnimatePresence, motion, motionPresets, MotionSurface, getSemanticTransition, useMotionActivity, useReducedMotion } from "@astrodx/ui/motion";
import styles from "@/components/site/home-hero-search.module.css";
import { Button } from "@astrodx/ui/components/button";
import { Input } from "@astrodx/ui/components/input";
import {
  buildCatalogSearchWithMatches,
  type CatalogSearchIndexEntry,
  type CatalogSearchResult,
} from "@/lib/catalog-search";
import { formatEntryArtist, formatEntryTitle } from "@/lib/catalog-shared";
import { getDictionary, getLocaleFromPath } from "@/lib/i18n";
import { jsonFetcher } from "@/lib/swr-fetcher";
import { cn } from "@astrodx/ui/lib/utils";

export type HeroGenreChip = {
  id: number;
  label: string;
  /** Tailwind badge classes from GENRES[id].badge. */
  badge: string;
};

type HomeHeroSearchProps = {
  /** Locale-aware base path for the search page, e.g. "/search" or "/en/search". */
  searchHref: string;
  placeholder: string;
  submitLabel: string;
  /** Optional lead-in shown before the genre quick-filter chips. */
  quickLabel?: string;
  genres?: HeroGenreChip[];
  /** Use the AstroDX Start button on the homepage only. */
  tone?: "default" | "brand";
  /** Seed text, e.g. the mistyped slug that landed the visitor on the 404 page. */
  initialQuery?: string;
};

// Slim build-time search index (id/slug/titles/artists/aliases) fetched lazily
// on first focus, so the home page payload stays free of the catalog.
const SEARCH_INDEX_PATH = "/charts/search-index.json";
const SUGGESTION_LIMIT = 6;
// Short debounce: suggestions should feel immediate but not churn per keystroke.
const SUGGEST_DEBOUNCE_MS = 150;

// Rotating example queries live in the dictionary: the alias example only
// means anything to a reader of that language, so 「潘多拉」 was advertising a
// Chinese query to English visitors. The search index only loads on first
// focus, so the examples stay copy rather than data.
const PLACEHOLDER_CYCLE_MS = motionPresets.ambient.loop.placeholderCycleMs;

// Keep the pre-hydration snapshot deterministic for static exports.
function subscribeToNothing() {
  return () => {};
}

// The hero search box: a real query input that routes to the search page
// (?q=...), plus genre quick-filter chips that deep-link into pre-filtered
// results (?genre=...). The search page's CatalogBrowser reads these params on
// mount, so a landing query/genre lands already applied. While typing, a
// combobox dropdown offers instant fuzzy matches that link straight to chart
// detail pages; Enter without a highlighted option keeps the plain submit.
export function HomeHeroSearch({
  searchHref,
  placeholder,
  submitLabel,
  quickLabel,
  genres = [],
  tone = "default",
  initialQuery = "",
}: HomeHeroSearchProps) {
  const router = useRouter();
  const locale = getLocaleFromPath(searchHref);
  const dictionary = getDictionary(locale);
  const reduced = useReducedMotion();
  const sceneRef = React.useRef<HTMLDivElement>(null);
  const motionActive = useMotionActivity(sceneRef);
  const [query, setQuery] = React.useState(initialQuery);
  // The committed suggestion query: debounced, never set mid-IME-composition.
  const [suggestQuery, setSuggestQuery] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [focused, setFocused] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);
  // Flips on first focus and stays on — keys the lazy index fetch.
  const [indexWanted, setIndexWanted] = React.useState(false);
  // The cycling-placeholder overlay is post-hydration only, so the static HTML
  // keeps the real placeholder attribute for crawlers and no-JS readers.
  const mounted = React.useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false
  );
  const [exampleIndex, setExampleIndex] = React.useState(0);

  const isComposingRef = React.useRef(false);
  const debounceRef = React.useRef<number | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listboxId = React.useId();

  const { data: index } = useSWR<CatalogSearchIndexEntry[]>(
    indexWanted ? SEARCH_INDEX_PATH : null,
    jsonFetcher
  );

  React.useEffect(
    () => () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    },
    []
  );

  // The static page accepts input while this component's JS is still
  // downloading. Keep that edit as the query: otherwise Enter after hydration
  // opens the unfiltered catalog and the placeholder overlay covers the text.
  React.useLayoutEffect(() => {
    const typed = inputRef.current?.value;
    if (typed && typed !== initialQuery) setQuery(typed);
  }, [initialQuery]);

  // Lead with the real placeholder so the hydration handoff to the overlay is
  // invisible, then rotate through the example queries.
  // Not memoized: the only consumers read `.length` and index into it, so a
  // fresh array per render costs nothing — and React Compiler refuses to
  // preserve a useMemo whose dependency is a shared dictionary array.
  const placeholderPhrases = [placeholder, ...dictionary.home.searchExamples];
  const cyclingPlaceholder = mounted && motionActive && !focused && query === "";

  React.useEffect(() => {
    if (!cyclingPlaceholder) return;
    let intervalId: number | null = null;
    const stop = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };
    const start = () => {
      if (intervalId === null) {
        intervalId = window.setInterval(() => {
          setExampleIndex((previous) => (previous + 1) % placeholderPhrases.length);
        }, PLACEHOLDER_CYCLE_MS);
      }
    };
    // Don't churn placeholder swaps in a hidden tab.
    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };
    document.addEventListener("visibilitychange", onVisibility);
    if (!document.hidden) start();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [cyclingPlaceholder, placeholderPhrases.length]);

  const search = React.useMemo(
    () => (index ? buildCatalogSearchWithMatches(index) : null),
    [index]
  );
  const suggestions = React.useMemo<CatalogSearchResult<CatalogSearchIndexEntry>[]>(
    () => (search && suggestQuery.trim() ? search(suggestQuery).slice(0, SUGGESTION_LIMIT) : []),
    [search, suggestQuery]
  );
  const showList = open && suggestions.length > 0;

  const scheduleSuggest = React.useCallback((value: string) => {
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      setSuggestQuery(value);
      setActiveIndex(-1);
      setOpen(true);
    }, SUGGEST_DEBOUNCE_MS);
  }, []);

  const optionId = (suggestionIndex: number) => `${listboxId}-option-${suggestionIndex}`;
  const detailHref = (entry: CatalogSearchIndexEntry) =>
    `${searchHref}/${encodeURIComponent(entry.slug)}`;

  const closeList = () => {
    setOpen(false);
    setActiveIndex(-1);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    closeList();
    const trimmed = query.trim();
    router.push(trimmed ? `${searchHref}?q=${encodeURIComponent(trimmed)}` : searchHref);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // Mid-composition keys belong to the IME (e.g. Enter confirms the buffer).
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!showList) return;
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      // Cycle through "no selection" (-1) and the options: -1 → 0 … last → -1,
      // so Enter after stepping past the ends falls back to the plain submit.
      setActiveIndex((previous) => {
        const cycle = suggestions.length + 1;
        return ((previous + 1 + delta + cycle) % cycle) - 1;
      });
      return;
    }
    if (event.key === "Escape" && showList) {
      event.preventDefault();
      closeList();
      return;
    }
    if (event.key === "Enter" && showList && activeIndex >= 0) {
      event.preventDefault();
      const target = suggestions[activeIndex];
      if (target) {
        closeList();
        router.push(detailHref(target.entry));
      }
    }
  };

  return (
    <div ref={sceneRef} className="flex w-full max-w-2xl flex-col gap-3">
      <form
        onSubmit={submit}
        action={searchHref}
        method="get"
        role="search"
        aria-label={submitLabel}
        className={styles.form}
      >
        <div className={styles.field}>
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-4 size-6 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            ref={inputRef}
            type="search"
            name="q"
            value={query}
            role="combobox"
            aria-expanded={showList}
            aria-controls={showList ? listboxId : undefined}
            aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
            aria-autocomplete="list"
            onChange={(event) => {
              const nextValue = event.target.value;
              setQuery(nextValue);
              // Mid-composition updates are IME buffer states — wait for the end.
              if (isComposingRef.current) return;
              scheduleSuggest(nextValue);
            }}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={(event) => {
              isComposingRef.current = false;
              scheduleSuggest(event.currentTarget.value);
            }}
            onFocus={() => {
              setFocused(true);
              setIndexWanted(true);
              setOpen(true);
            }}
            onBlur={() => {
              setFocused(false);
              closeList();
            }}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            aria-label={submitLabel}
            className={cn(
              "pl-12",
              // The real placeholder attribute stays in the HTML for no-JS;
              // hide it via CSS only while the cycling overlay stands in.
              cyclingPlaceholder && "placeholder:text-transparent"
            )}
          />
          {cyclingPlaceholder ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-4 left-12 flex items-center overflow-hidden text-base tracking-[0.03125em] text-muted-foreground"
            >
              <AnimatePresence mode="wait" initial={false}>
                <MotionSurface as="span" pattern="popup"
                  key={exampleIndex}

                  className="truncate"
                >
                  {placeholderPhrases[exampleIndex]}
                </MotionSurface>
              </AnimatePresence>
            </span>
          ) : null}
          <AnimatePresence>
            {showList ? (
              <MotionSurface as="ul" pattern="popup"
                id={listboxId}
                role="listbox"
                aria-label={dictionary.home.searchSuggestionsLabel}

                className="absolute top-full right-0 left-0 z-50 mt-1 origin-top overflow-hidden rounded-md bg-popover py-2 text-popover-foreground shadow-md2-8"
              >
                {suggestions.map((result, suggestionIndex) => {
                  const active = suggestionIndex === activeIndex;
                  return (
                    // biome-ignore lint/a11y/useFocusableInteractive: ARIA combobox (aria-activedescendant): focus stays on the input, so the listbox/options are intentionally non-focusable
                    <li
                      key={result.entry.id}
                      id={optionId(suggestionIndex)}
                      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: ARIA combobox pattern; the list roles are what screen readers need here
                      role="option"
                      aria-selected={active}
                    >
                      <Link
                        href={detailHref(result.entry)}
                        prefetch={false}
                        tabIndex={-1}
                        // Keep focus in the input so blur doesn't close the list
                        // before the click lands.
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setActiveIndex(suggestionIndex)}
                        onClick={closeList}
                        className={cn(
                          "relative flex flex-col gap-0.5 px-4 py-2 text-left transition-colors",
                          active && "text-accent-foreground"
                        )}
                      >
                        {active ? (
                          // One shared layoutId so the highlight glides between
                          // rows on keyboard/mouse moves instead of jumping.
                          <motion.span
                            layoutId={reduced ? undefined : `${listboxId}-highlight`}
                            initial={false}
                            transition={getSemanticTransition("selection", reduced)}
                            aria-hidden="true"
                            className="absolute inset-x-1 inset-y-0.5 rounded-lg bg-accent"
                          />
                        ) : null}
                        <span className="relative truncate text-sm font-medium">
                          {formatEntryTitle(result.entry, locale)}
                        </span>
                        <span className="relative truncate text-xs text-muted-foreground">
                          {formatEntryArtist(result.entry, locale)}
                          {result.aliasHit
                            ? ` · ${dictionary.catalogBrowser.aliasMatchLabel}: ${result.aliasHit}`
                            : null}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </MotionSurface>
            ) : null}
          </AnimatePresence>
        </div>
        <Button
          type="submit"
          size={tone === "brand" ? "lg" : "default"}
          aria-label={submitLabel}
          data-home-search-submit={tone === "brand" ? "astrodx-start" : undefined}
          className={tone === "brand" ? styles.gameSubmit : undefined}
        >
          {tone === "brand" ? (
            <>
              <span aria-hidden="true" className={styles.gameFrame} />
              <span className={styles.gameSubmitLabel} data-home-search-label>
                {submitLabel}
              </span>
            </>
          ) : (
            <>
              <SearchIcon data-icon="inline-start" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{submitLabel}</span>
            </>
          )}
        </Button>
      </form>

      {genres.length > 0 ? (
        <motion.div
          className="flex flex-wrap items-center gap-1.5"
          initial={false}
        >
          {quickLabel ? (
            <span className="mr-1 text-xs text-muted-foreground">
              {quickLabel}
            </span>
          ) : null}
          {genres.map((genre) => (
            <Link
              key={genre.id}
              href={`${searchHref}?genre=${genre.id}`}
              data-motion-press="css"
              className={cn(
                "inline-flex min-h-8 items-center rounded-full border px-3 text-sm transition-colors pointer-coarse:min-h-12",
                genre.badge
              )}
            >
              {genre.label}
            </Link>
          ))}
        </motion.div>
      ) : null}
    </div>
  );
}
