"use client";

import { track } from "@/lib/site-analytics";

import * as React from "react";
import { Surface } from "@astrodx/ui/components/page-layout";
import useSWR from "swr";
import {
  ArrowDownUpIcon,
  BanIcon,
  ChevronDownIcon,
  ListFilterIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";

import {
  AnimatePresence,
  MotionSurface,
  getSemanticTransition,
  getEffectsTransition,
  motionPresets,
  motion,
  RollingNumber,
  useReducedMotion,
} from "@astrodx/ui/motion";
import { BatchDownloadBar } from "@/components/site/batch-download-bar";
import { CabinetBadge } from "@/components/site/cabinet-badge";
import { DanCourseSummary } from "@/components/site/dan-course-summary";
import {
  ChartCard,
  CHART_CARD_SIZES,
  CHART_GRID_CLASS,
} from "@/components/site/chart-card";
import { CompatibleImage, compatibleSourcesFromPng } from "@/components/site/compatible-image";
import { RandomChartButton } from "@/components/site/random-chart-button";
import { chartTagName, insightsCopy } from "@/lib/chart-insights-copy";
import catalogAreaIconIds from "@/lib/catalog-area-icons.json";
import {
  ALL_CATEGORIES,
  ALL_SUBCATEGORIES,
  applyCatalogFilters,
  buildCatalogSearchWithMatches,
  getCategoryOptions,
} from "@/lib/catalog-search";
import type { CatalogCardEntry, ChartDownloadSpec } from "@/lib/catalog-shared";
import {
  BPM_GRADIENT,
  buildLevelGradient,
  cabinetBucket,
  type CabinetBucket,
  clampRange,
  collectChartDesigners,
  collectDifficultyLevels,
  DIFFICULTY_TONE_CLASS,
  entryHasDesigner,
  entryMatchesDifficulty,
  matchesChart,
  type FilterRange,
  formatRangeParam,
  genreLabel,
  GENRES,
  isFullRange,
  isKnownVersionIndex,
  normalizeCabinetId,
  parseBpmParam,
  parseLevelParam,
  resolveGenreId,
  resolveVersionIndex,
  SEARCH_DIFFICULTIES,
  uniqueChartDesigners,
  UTAGE_CABINET,
  UTAGE_GENRE_ID,
  versionRouteId,
  versionShortName,
} from "@/lib/catalog-shared";
import {
  catalogSelectionStorage,
  invertCatalogSelection,
  readCatalogSelection,
  writeCatalogSelection,
} from "@/lib/catalog-selection";
import { attachMouseDragScroll } from "@/lib/drag-scroll";
import {
  matchesVersionFilter,
  parseVersionFilterMode,
  type VersionFilterMode,
} from "@/lib/catalog-version-filter";
import { DAN_COURSES, getEntryDanIds, orderCatalogByDan, parseDanIds } from "@/lib/maimai-dan";
import {
  CATALOG_SORT_IDS,
  type CatalogSortId,
  DEFAULT_CATALOG_SORT,
  parseCatalogSortId,
  sortCatalogEntries,
} from "@/lib/catalog-sort";
import { getDictionary, getHtmlLang, type Locale, type SiteDictionary } from "@/lib/i18n";
import { entrySlug } from "@/lib/route-slug";
import { jsonFetcher } from "@/lib/swr-fetcher";
import { cn } from "@astrodx/ui/lib/utils";
import {
  MAIMAI_VERSIONS,
  VERSION_IMAGE_DIMENSIONS,
  versionImageSourcesByIndex,
} from "@/lib/version-image";
import { Badge } from "@astrodx/ui/components/badge";
import { Button } from "@astrodx/ui/components/button";
import { Card, CardContent } from "@astrodx/ui/components/card";
import { Input } from "@astrodx/ui/components/input";
import { RangeSlider } from "@astrodx/ui/components/range-slider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@astrodx/ui/components/select";
import { tabsListVariants, tabsTriggerClassName } from "@astrodx/ui/components/tabs";

const AREA_ICON_IDS = new Map(Object.entries(catalogAreaIconIds));

function areaIconSrc(label: string): string | undefined {
  const id = AREA_ICON_IDS.get(label);
  return id ? `/area-icons/${id}.png` : undefined;
}

type CatalogBrowserProps = {
  /** Card-level entries only — the heavy per-chart file payload stays off the page. */
  entries: CatalogCardEntry[];
  initialCategory?: string;
  locale?: Locale;
  detailPathPrefix?: string;
  /** Base name for a multi-select batch download (e.g. the version label). */
  collectionName?: string;
};

const PAGE_SIZE = 24;
// Long enough to coalesce fast typing, short enough to feel instant.
const SEARCH_DEBOUNCE_MS = 200;
// Static (build-time) manifest of per-chart download specs, keyed by entry id.
// Fetched only when the user enters select mode — card entries deliberately do
// not carry the file URLs a batch download needs.
const CHART_SPECS_PATH = "/charts/specs.json";
// Sticky offset for the results toolbar — clears the sticky site header
// (~65px tall) with a little breathing room. Must match `top-[4.5rem]` below.
const STICKY_TOOLBAR_TOP_PX = 72;
const VERSION_NAME_BY_INDEX = new Map(
  MAIMAI_VERSIONS.map((version) => [version.index, version.name] as const)
);
const DAN_FILTER_COURSES = [...DAN_COURSES].reverse();

type VersionIdentityEntry = Pick<CatalogCardEntry, "versionid" | "version">;

export function catalogVersionFilterId(entry: VersionIdentityEntry): string {
  return versionRouteId(resolveVersionIndex(entry));
}

/** Normalize old name-based shared URLs while keeping new URLs id-only. */
export function normalizeVersionFilterId(value: string): string | null {
  const normalized = value.trim();
  if (!normalized) return null;
  if (normalized.toLowerCase() === "unknown") return versionRouteId(null);
  if (/^\d+$/.test(normalized)) {
    const index = Number(normalized);
    return isKnownVersionIndex(index) ? versionRouteId(index) : null;
  }
  const index = resolveVersionIndex({ version: normalized });
  return index === null ? null : versionRouteId(index);
}

/**
 * Resolve the genre + cabinet query params onto the chips that actually exist.
 *
 * Two rewrites happen here, both so a link from outside lands on a panel whose
 * chips match the grid:
 *  - `genre=107` becomes `cabinet=UTAGE`. They select the identical 128 charts,
 *    but only the Type row has a chip for it, so a raw genre=107 link filtered
 *    the grid while leaving every chip in both rows unlit.
 *  - `cabinet=UTG` becomes `cabinet=UTAGE` — the bucket's former id, still live
 *    in shared and indexed links.
 * Values naming no chip at all (unknown genre id, unknown cabinet) are dropped
 * rather than applied invisibly.
 *
 * Returns null for a dimension the URL didn't mention, so the caller can leave
 * that piece of state at its default.
 */
export function foldUtageGenreIntoCabinet(
  genreParam: ReadonlySet<string> | null,
  cabinetParam: ReadonlySet<string> | null
): { genreIds: ReadonlySet<string> | null; cabinetIds: ReadonlySet<string> | null } {
  const utageId = String(UTAGE_GENRE_ID);
  const known = genreParam ? [...genreParam].filter((id) => GENRES[Number(id)]) : [];
  const hasUtage = known.includes(utageId);
  const cabinets = new Set(
    [...(cabinetParam ?? [])]
      .map(normalizeCabinetId)
      .filter((id): id is CabinetBucket => id !== null)
  );
  if (hasUtage) {
    cabinets.add(UTAGE_CABINET);
  }
  return {
    genreIds: genreParam ? new Set(known.filter((id) => id !== utageId)) : null,
    cabinetIds: cabinetParam || hasUtage ? cabinets : null,
  };
}

/**
 * Whether a Type-row chip is locked out by what is already picked there.
 *
 * The other rows get their greying from plain faceted counts, but the Type row
 * needs this extra rule: its values are OR-ed like any dimension, so nothing in
 * the data stops you asking for "宴会場 or DX" — the counts stay non-zero and no
 * chip would grey out. That query is not one anyone means, though. UTAGE charts
 * are a different thing from normal ones: their own chart type, their own level
 * notation ("13?"), their own genre, and a whole separate way of being played.
 * So 宴会場 is exclusive with the other two.
 *
 * DX and ST stay combinable with each other — those are both normal charts, and
 * "DX or ST" is a real thing to ask for (it is "everything but 宴会場").
 */
export function isCabinetLockedOut(
  value: string,
  selected: ReadonlySet<string>
): boolean {
  if (selected.size === 0) {
    return false;
  }
  return selected.has(UTAGE_CABINET) ? value !== UTAGE_CABINET : value === UTAGE_CABINET;
}

export function buildSelectedCatalogCharts(
  entries: readonly CatalogCardEntry[],
  specs: Record<string, ChartDownloadSpec> | undefined,
  selectedIds: ReadonlySet<string>
): ChartDownloadSpec[] {
  if (!specs) {
    return [];
  }

  return entries
    .filter((entry) => selectedIds.has(entry.id))
    .map((entry) => specs[entry.id])
    .filter((spec): spec is ChartDownloadSpec => Boolean(spec));
}

export function CatalogBrowser({
  entries,
  initialCategory = "Remote",
  locale = "zh",
  collectionName,
}: CatalogBrowserProps) {
  const siteDictionary = getDictionary(locale);
  const dictionary = siteDictionary.catalogBrowser;
  const unknownVersionLabel = siteDictionary.versions.unknownLabel;
  const reduceMotion = useReducedMotion();
  // The input is controlled by `inputValue`; `query` is the committed search
  // term, updated debounced and never mid-IME-composition, so pinyin/kana
  // buffers don't churn the result grid on every keystroke.
  const [inputValue, setInputValue] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState(initialCategory);
  // Categorical dimensions are multi-select chip rows: an empty set means "all",
  // and selections are OR within a dimension, AND across dimensions.
  const [versionSet, setVersionSet] = React.useState<ReadonlySet<string>>(new Set());
  const [versionMode, setVersionMode] = React.useState<VersionFilterMode>("include");
  const [danSet, setDanSet] = React.useState<ReadonlySet<string>>(new Set());
  const [difficultySet, setDifficultySet] = React.useState<ReadonlySet<string>>(new Set());
  const [tagIds, setTagIds] = React.useState<ReadonlySet<string>>(new Set());
  const [genreIds, setGenreIds] = React.useState<ReadonlySet<string>>(new Set());
  const [areaIds, setAreaIds] = React.useState<ReadonlySet<string>>(new Set());
  const [cabinetSet, setCabinetSet] = React.useState<ReadonlySet<string>>(new Set());
  const [assetSet, setAssetSet] = React.useState<ReadonlySet<string>>(new Set());
  // Charters are a multi-select set like the chip dimensions, but there are
  // hundreds of them, so the picker is a typed combobox rather than a chip row.
  const [designerSet, setDesignerSet] = React.useState<ReadonlySet<string>>(new Set());
  // Level and BPM are ordered scales, so they are two-thumb ranges instead: null
  // means the whole scale (nothing filtered out), which keeps "no filter" a
  // distinct state from "the range happens to span everything".
  const [levelRange, setLevelRange] = React.useState<FilterRange | null>(null);
  const [bpmRange, setBpmRange] = React.useState<FilterRange | null>(null);
  // The filter picker rows are tucked into a collapsible "advanced filters"
  // panel, closed by default (opened automatically when a deep link arrives
  // with filters already applied).
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const filtersPanelId = React.useId();
  const [hasUserSelectedCategory, setHasUserSelectedCategory] = React.useState(false);
  const [sort, setSort] = React.useState<CatalogSortId>(DEFAULT_CATALOG_SORT);
  const [currentPage, setCurrentPage] = React.useState(1);
  const [selectMode, setSelectMode] = React.useState(false);
  const [selectedIds, setSelectedIds] = React.useState<ReadonlySet<string>>(new Set());
  const [selectionUndo, setSelectionUndo] = React.useState<{
    previous: ReadonlySet<string>;
    applied: ReadonlySet<string>;
  } | null>(null);
  // URL params are read once after mount; writes are suppressed until then so
  // the landing params aren't clobbered by the initial default state.
  const [urlReady, setUrlReady] = React.useState(false);
  // Whether the results toolbar is pinned under the site header (drives the
  // backdrop crossfade — sticky itself is pure CSS).
  const [toolbarStuck, setToolbarStuck] = React.useState(false);

  // The two range scales. Declared up here because the URL reader below resolves
  // its `level`/`bpm` params against them; both derive from the full catalog, so
  // the scales stay put while the filters narrow the results.
  //
  // Ascending (1 → 15). Both sliders *display* hardest/fastest on the left, but
  // that is purely a direction flip inside RangeSlider (`reversed`), so every
  // value here stays in natural order and range[0] is always the low end.
  const levelScale = React.useMemo(() => collectDifficultyLevels(entries), [entries]);
  const levelBounds = React.useMemo<FilterRange>(
    () => [0, Math.max(0, levelScale.length - 1)],
    [levelScale]
  );
  // BPM spans what the catalog actually holds, rounded outwards to a whole 10 so
  // the ends are round numbers rather than one specific chart's BPM.
  const bpmBounds = React.useMemo<FilterRange>(() => {
    const values = entries
      .map((entry) => entry.bpm)
      .filter((bpm): bpm is number => typeof bpm === "number" && Number.isFinite(bpm));
    if (values.length === 0) {
      return [0, 0];
    }
    return [
      Math.floor(Math.min(...values) / 10) * 10,
      Math.ceil(Math.max(...values) / 10) * 10,
    ];
  }, [entries]);

  // Ids the current build knows about, so a selection restored from an earlier
  // visit can drop charts the archive has since removed.
  const knownIds = React.useMemo(
    () => new Set(entries.map((entry) => entry.id)),
    [entries]
  );
  // Every charter in the catalog with a chart count, most prolific first — the
  // combobox's option list. Derived from the full catalog (not the current
  // results) so the list stays stable while the other filters narrow the grid.
  const designerFacets = React.useMemo(() => collectChartDesigners(entries), [entries]);
  const knownDesignerNames = React.useMemo(
    () => new Set(designerFacets.map((facet) => facet.name)),
    [designerFacets]
  );

  const tagsById = React.useMemo(() => {
    const tags = new Map<string, string>();
    for (const entry of entries) {
      for (const chart of entry.difficulties) {
        for (const tag of chart.tags ?? []) tags.set(String(tag.id), chartTagName(tag, locale));
      }
    }
    return new Map([...tags].sort(([a], [b]) => Number(a) - Number(b)));
  }, [entries, locale]);
  const tagLabel = insightsCopy[locale].tags;

  const areasById = React.useMemo(() => {
    const areas = new Map<string, string>();
    for (const { area } of entries) {
      if (area) areas.set(area.id, area.label);
    }
    return areas;
  }, [entries]);
  const areaFacets = React.useMemo(() => {
    const collator = new Intl.Collator(getHtmlLang(locale), { numeric: true });
    return [...areasById]
      .map(([value, name]) => ({ value, name, imageSrc: areaIconSrc(name) }))
      .sort((a, b) =>
        Number(a.value.startsWith("lxns-")) - Number(b.value.startsWith("lxns-")) ||
        collator.compare(a.name, b.name)
      );
  }, [areasById, locale]);

  const danIdsByEntry = React.useMemo(
    () => new Map(entries.map((entry) => [entry.id, getEntryDanIds(entry)])),
    [entries]
  );
  const selectedDanCourses = React.useMemo(
    () => DAN_FILTER_COURSES.filter((course) => danSet.has(course.id)),
    [danSet]
  );

  const isComposingRef = React.useRef(false);
  const debounceRef = React.useRef<number | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);
  const listTopRef = React.useRef<HTMLDivElement | null>(null);
  const toolbarSentinelRef = React.useRef<HTMLDivElement | null>(null);

  // A 1px sentinel just above the toolbar reports when it has scrolled under
  // the sticky header, i.e. the toolbar is pinned and needs its backdrop.
  React.useEffect(() => {
    const sentinel = toolbarSentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setToolbarStuck(
          !entry.isIntersecting && entry.boundingClientRect.top < STICKY_TOOLBAR_TOP_PX
        );
      },
      { rootMargin: `-${STICKY_TOOLBAR_TOP_PX}px 0px 0px 0px` }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  // Apply state passed via the URL (home search, genre chips, shared links,
  // back-navigation from a detail page). Read once via window.location — this
  // keeps the static export free of a useSearchParams Suspense boundary. A
  // layout effect (not useEffect) so the filtered state commits before the
  // first client paint instead of flashing the unfiltered grid.
  // biome-ignore lint/correctness/useExhaustiveDependencies: one-time mount effect; the bounds and name sets it resolves against are derived from `entries`, fixed for the page
  React.useLayoutEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // The static page accepts input while the catalog JS is still downloading.
    // Keep that edit instead of painting the empty initial state over it.
    const typed = searchInputRef.current?.value;
    const urlQuery = params.get("q");
    const q = typed || urlQuery;
    const pageParam = Number(params.get("page") ?? "");
    // Each dimension param is a comma-separated list; the home page still
    // deep-links a single genre id, which parses as a one-item set.
    const readSet = (key: string): ReadonlySet<string> | null => {
      const raw = params.get(key);
      if (!raw) return null;
      const items = raw.split(",").filter(Boolean);
      return items.length > 0 ? new Set(items) : null;
    };
    if (q) {
      setInputValue(q);
      setQuery(q);
    }
    // genre=107 (宴会場) has no chip of its own — it resolves to the Type row's
    // UTAGE chip, so read the two dimensions together.
    const genreSet = readSet("genre");
    const cabinet = readSet("cabinet");
    const { genreIds: genreFromUrl, cabinetIds: cabinetFromUrl } =
      foldUtageGenreIntoCabinet(genreSet, cabinet);
    if (genreFromUrl) setGenreIds(genreFromUrl);
    const areaFromUrl = new Set([...(readSet("area") ?? [])].filter((id) => areasById.has(id)));
    if (areaFromUrl.size > 0) setAreaIds(areaFromUrl);
    if (cabinetFromUrl) setCabinetSet(cabinetFromUrl);
    const versionParam = readSet("version");
    const versionIds = versionParam
      ? new Set(
          [...versionParam]
            .map(normalizeVersionFilterId)
            .filter((id): id is string => id !== null)
        )
      : null;
    if (versionIds && versionIds.size > 0) setVersionSet(versionIds);
    const versionModeFromUrl = parseVersionFilterMode(params.get("version_mode"));
    setVersionMode(versionModeFromUrl);
    const danIds = parseDanIds(params.get("dan"));
    if (danIds.size > 0) setDanSet(danIds);
    const difficultyParam = readSet("difficulty");
    const difficultyIds = new Set(SEARCH_DIFFICULTIES.filter(({ id }) => difficultyParam?.has(id)).map(({ id }) => id));
    if (difficultyIds.size > 0) setDifficultySet(difficultyIds);
    const tagsFromUrl = new Set([...(readSet("tag") ?? [])].filter((id) => tagsById.has(id)));
    if (tagsFromUrl.size > 0) setTagIds(tagsFromUrl);
    // Level and BPM are ranges now; both readers still accept the chip-list form
    // they replaced (`level=13,14+`, `bpm=1,2`), collapsing a list to its span.
    const level = params.get("level");
    const parsedLevel = level ? parseLevelParam(level, levelScale) : null;
    if (parsedLevel) setLevelRange(isFullRange(parsedLevel, levelBounds) ? null : parsedLevel);
    const bpm = params.get("bpm");
    const parsedBpm = bpm ? parseBpmParam(bpm, bpmBounds) : null;
    if (parsedBpm) setBpmRange(isFullRange(parsedBpm, bpmBounds) ? null : parsedBpm);
    const asset = readSet("asset");
    if (asset) setAssetSet(asset);
    // Charters are the one dimension that can't use the comma-joined list form:
    // two of the credited names contain a comma themselves ("and in that light,
    // I found deliverance."), so the param repeats instead. Only names the
    // catalog actually credits survive — an unknown one would empty the grid
    // with nothing in the panel to explain it.
    const designerParam = params.getAll("designer").filter(Boolean);
    const designers =
      designerParam.length > 0
        ? new Set(designerParam.filter((name) => knownDesignerNames.has(name)))
        : null;
    if (designers && designers.size > 0) setDesignerSet(designers);
    // Landed with dimension filters already applied → reveal the picker so the
    // user can see and adjust them.
    if (
      (versionIds && versionIds.size > 0) ||
      versionModeFromUrl === "exclude" ||
      danIds.size > 0 ||
      difficultyIds.size > 0 ||
      tagsFromUrl.size > 0 ||
      level ||
      genreSet ||
      areaFromUrl.size > 0 ||
      cabinet ||
      bpm ||
      asset ||
      (designers && designers.size > 0)
    ) {
      setFiltersOpen(true);
    }
    const sortFromUrl = parseCatalogSortId(params.get("sort"));
    if (sortFromUrl) setSort(sortFromUrl);
    // Restoring the same text on history navigation should keep the page.
    if (q === urlQuery && Number.isInteger(pageParam) && pageParam > 1) {
      setCurrentPage(pageParam);
    }
    // A batch selection survives leaving the page (opening a chart to check a
    // difficulty is a real navigation, not a tab switch), so restore it — and
    // with it select mode, or the restored ticks would be invisible.
    const storage = catalogSelectionStorage();
    const restoredIds = storage ? readCatalogSelection(storage, knownIds) : [];
    if (restoredIds.length > 0) {
      setSelectedIds(new Set(restoredIds));
      setSelectMode(true);
    }
    // The header's search icon links here with ?focus=search. Put the cursor in
    // the filter box, then strip the param so it never reaches a shared or
    // restored URL (the sync effect below re-reads location.search after this).
    if (params.get("focus") === "search") {
      // preventScroll: the box is already near the top on a fresh navigation,
      // and jumping the viewport mid-mount reads as a glitch.
      searchInputRef.current?.focus({ preventScroll: true });
      params.delete("focus");
      const rest = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`
      );
    }
    setUrlReady(true);
    // Mount-only by design: this reads the landing URL exactly once, and re-running
    // it would overwrite whatever the user has since picked. The level/BPM scales it
    // resolves ranges against are derived from `entries`, fixed for the page.
  }, []);

  React.useEffect(
    () => () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    },
    []
  );

  const commitQuery = React.useCallback((value: string) => {
    setQuery(value);
    setCurrentPage(1);
    if (!value.trim()) {
      setHasUserSelectedCategory(false);
    }
  }, []);

  const scheduleCommit = React.useCallback(
    (value: string) => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
      debounceRef.current = window.setTimeout(() => {
        debounceRef.current = null;
        commitQuery(value);
      }, SEARCH_DEBOUNCE_MS);
    },
    [commitQuery]
  );

  const finishSearch = React.useCallback((value: string) => {
    isComposingRef.current = false;
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = null;
    setInputValue(value);
    if (value !== query) commitQuery(value);
  }, [commitQuery, query]);

  const clearSearch = React.useCallback(() => {
    finishSearch("");
    searchInputRef.current?.focus();
  }, [finishSearch]);

  // Cheap now: buildCatalogSearchWithMatches defers both its Fuse index and its
  // substring haystack to the first non-empty query, so a browse page whose
  // search box is never touched pays nothing for it.
  const search = React.useMemo(() => buildCatalogSearchWithMatches(entries), [entries]);
  const hasQuery = query.trim().length > 0;
  // The grid re-renders off a *deferred* copy of the committed query: matching
  // and re-rendering 24 cards costs tens of milliseconds on desktop and several
  // times that on a mid-range phone, and React can interrupt that work to keep
  // the input painting the next keystroke. Everything the user is looking at
  // while typing (the box itself, the applied-filter chip, the URL) still reads
  // the immediate `query`.
  const deferredQuery = React.useDeferredValue(query);
  const hasDeferredQuery = deferredQuery.trim().length > 0;
  const categories = React.useMemo(() => getCategoryOptions(entries), [entries]);
  const resolvedCategory = categories.includes(category) ? category : ALL_CATEGORIES;
  const effectiveCategory =
    hasQuery && !hasUserSelectedCategory ? ALL_CATEGORIES : resolvedCategory;
  const searchResults = React.useMemo(
    () => search(deferredQuery),
    [search, deferredQuery]
  );
  const baseEntries = React.useMemo(
    () => searchResults.map((result) => result.entry),
    [searchResults]
  );
  // Which alias matched each result, so a card can explain an alias-driven hit.
  const aliasHitById = React.useMemo(
    () => new Map(searchResults.map((result) => [result.entry.id, result.aliasHit])),
    [searchResults]
  );
  // Dimension chip option lists. Derived from the full catalog (not the current
  // search) so the chip rows stay stable while you type or narrow other filters.
  const versionOptions = React.useMemo(() => {
    const scopedEntries =
      effectiveCategory === ALL_CATEGORIES
        ? entries
        : entries.filter((entry) => entry.category === effectiveCategory);
    const byId = new Map<
      string,
      { id: string; label: string; imageIndex: number | null }
    >();

    for (const entry of scopedEntries) {
      const id = catalogVersionFilterId(entry);
      if (byId.has(id)) continue;
      const imageIndex = id === "unknown" ? null : Number(id);
      const label =
        imageIndex === null
          ? unknownVersionLabel
          : VERSION_NAME_BY_INDEX.get(imageIndex) ||
            entry.subcategory ||
            entry.version ||
            unknownVersionLabel;
      byId.set(id, { id, label, imageIndex });
    }

    return [...byId.values()].sort(
      (a, b) => (b.imageIndex ?? -1) - (a.imageIndex ?? -1)
    );
  }, [entries, effectiveCategory, unknownVersionLabel]);
  const versionOptionById = React.useMemo(
    () => new Map(versionOptions.map((option) => [option.id, option] as const)),
    [versionOptions]
  );
  // Built over the reversed scale because the slider is reversed: the gradient is
  // always given in visual left-to-right order, i.e. Re:Master-violet → Basic-green.
  const levelGradient = React.useMemo(
    () => buildLevelGradient([...levelScale].reverse()),
    [levelScale]
  );
  // The slider always shows a concrete span; null state means "the whole scale".
  const levelValue = levelRange ?? levelBounds;
  const genreOptions = React.useMemo(() => {
    const ids = new Set<number>();
    for (const entry of entries) {
      const id = resolveGenreId(entry);
      // The 宴会场 genre equals the Type row's Utage chip, so it's only offered
      // there (as the 宴会場 icon) to avoid a duplicate 宴 chip. Deep links that
      // name it are folded onto that chip by foldUtageGenreIntoCabinet.
      if (id !== null && id !== UTAGE_GENRE_ID) ids.add(id);
    }
    return [...ids].sort((a, b) => a - b);
  }, [entries]);
  const cabinetOptions = React.useMemo(() => {
    const present = new Set<string>();
    for (const entry of entries) present.add(cabinetBucket(entry.cabinet));
    return (["DX", "SD", "UTAGE"] as const).filter((value) => present.has(value));
  }, [entries]);
  const bpmValue = bpmRange ?? bpmBounds;
  // BGA (background video) presence — a single-select pair: with / without.
  const assetOptions = React.useMemo(() => {
    const options: Array<{ id: "pv" | "nopv"; label: string }> = [];
    if (entries.some((entry) => entry.assets?.has_pv)) {
      options.push({ id: "pv", label: dictionary.assetHasPv });
    }
    if (entries.some((entry) => !entry.assets?.has_pv)) {
      options.push({ id: "nopv", label: dictionary.assetNoPv });
    }
    return options;
  }, [entries, dictionary.assetHasPv, dictionary.assetNoPv]);

  const levelSpan = React.useMemo(
    () => levelRange && levelScale.length > 0 && !isFullRange(levelRange, levelBounds)
      ? ([levelScale[levelRange[0]], levelScale[levelRange[1]]] as const)
      : null,
    [levelRange, levelScale, levelBounds]
  );
  // Difficulty, level and tags share a predicate so they match the same chart.
  // Other dimensions can be dropped independently for their facet counts.
  const dimensionTests = React.useMemo(() => {
    return {
      version:
        versionSet.size > 0
          ? (entry: CatalogCardEntry) =>
              matchesVersionFilter(catalogVersionFilterId(entry), versionSet, versionMode)
          : null,
      dan:
        danSet.size > 0
          ? (entry: CatalogCardEntry) => (danIdsByEntry.get(entry.id) ?? []).some((id) => danSet.has(id))
          : null,
      genre:
        genreIds.size > 0
          ? (entry: CatalogCardEntry) => genreIds.has(String(resolveGenreId(entry)))
          : null,
      area:
        areaIds.size > 0
          ? (entry: CatalogCardEntry) => Boolean(entry.area && areaIds.has(entry.area.id))
          : null,
      cabinet:
        cabinetSet.size > 0
          ? (entry: CatalogCardEntry) => cabinetSet.has(cabinetBucket(entry.cabinet))
          : null,
      bpm:
        bpmRange && !isFullRange(bpmRange, bpmBounds)
          ? (entry: CatalogCardEntry) =>
              typeof entry.bpm === "number" &&
              entry.bpm >= bpmRange[0] &&
              entry.bpm <= bpmRange[1]
          : null,
      asset: assetSet.has("pv")
        ? (entry: CatalogCardEntry) => Boolean(entry.assets?.has_pv)
        : assetSet.has("nopv")
          ? (entry: CatalogCardEntry) => !entry.assets?.has_pv
          : null,
      designer:
        designerSet.size > 0
          ? (entry: CatalogCardEntry) => entryHasDesigner(entry, designerSet)
          : null,
    };
  }, [
    versionSet,
    versionMode,
    danSet,
    danIdsByEntry,
    genreIds,
    areaIds,
    cabinetSet,
    bpmRange,
    bpmBounds,
    assetSet,
    designerSet,
  ]);

  const predicatesFor = React.useCallback((skip?: keyof typeof dimensionTests | "level" | "difficulty" | "tag") => {
    const tests = Object.entries(dimensionTests)
      .filter(([key]) => key !== skip)
      .flatMap(([, test]) => test ? [test] : []);
    const levels = skip === "level" ? null : levelSpan;
    const tiers = skip === "difficulty" ? undefined : difficultySet;
    const tags = skip === "tag" ? undefined : tagIds;
    if (tiers?.size || levels || tags?.size) {
      tests.push((entry) => entryMatchesDifficulty(entry, tiers, levels, tags));
    }
    return tests;
  }, [dimensionTests, difficultySet, levelSpan, tagIds]);

  // Entries passing the search + category scope, before any dimension applies.
  const scopedEntries = React.useMemo(
    () => applyCatalogFilters(baseEntries, effectiveCategory, ALL_SUBCATEGORIES),
    [baseEntries, effectiveCategory]
  );

  const visibleEntries = React.useMemo(() => {
    const tests = predicatesFor();
    // OR within each dimension (inside its own predicate), AND across dimensions.
    return tests.length === 0
      ? scopedEntries
      : scopedEntries.filter((entry) => tests.every((test) => test(entry)));
  }, [scopedEntries, predicatesFor]);

  /**
   * How many results each chip would still leave, judged against every *other*
   * dimension — the standard faceted-search count. A chip at zero is a dead end
   * and gets disabled, which is what makes the incompatible combinations visible
   * instead of silently emptying the grid: pick a genre and the 宴会場 type greys
   * out (UTAGE charts are all genre 宴会場, so no genre can coexist with it), pick
   * 宴会場 and every genre greys out, pick an early version and it greys out too
   * (there are no UTAGE charts before BUDDiES).
   *
   * Counted against the other dimensions rather than the current results, so a
   * selected chip never zeroes itself out and stays clickable to undo.
   */
  const chipCounts = React.useMemo(() => {
    const withoutDimension = (skip: NonNullable<Parameters<typeof predicatesFor>[0]>) => {
      const tests = predicatesFor(skip);
      return tests.length === 0
        ? scopedEntries
        : scopedEntries.filter((entry) => tests.every((test) => test(entry)));
    };
    const tally = (
      list: CatalogCardEntry[],
      keysOf: (entry: CatalogCardEntry) => string[]
    ) => {
      const counts = new Map<string, number>();
      for (const entry of list) {
        for (const key of keysOf(entry)) {
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
      return counts;
    };
    const bases = {
      version: withoutDimension("version"),
      dan: withoutDimension("dan"),
      difficulty: withoutDimension("difficulty"),
      tag: withoutDimension("tag"),
      genre: withoutDimension("genre"),
      area: withoutDimension("area"),
      cabinet: withoutDimension("cabinet"),
      asset: withoutDimension("asset"),
      designer: withoutDimension("designer"),
      level: withoutDimension("level"),
      bpm: withoutDimension("bpm"),
    };
    return {
      options: {
        version: tally(bases.version, (entry) => [catalogVersionFilterId(entry)]),
        dan: tally(bases.dan, (entry) => danIdsByEntry.get(entry.id) ?? []),
        difficulty: new Map<string, number>(SEARCH_DIFFICULTIES.map(({ id }) => {
          const tier = new Set([id]);
          return [id, bases.difficulty.filter((entry) => entryMatchesDifficulty(entry, tier, levelSpan, tagIds)).length];
        })),
        tag: tally(bases.tag, (entry) => {
          const ids = new Set<string>();
          for (const chart of entry.difficulties) {
            if (!chart.tags || !matchesChart(chart, difficultySet, levelSpan)) continue;
            for (const tag of chart.tags) ids.add(String(tag.id));
          }
          return [...ids];
        }),
        genre: tally(bases.genre, (entry) => [String(resolveGenreId(entry))]),
        area: tally(bases.area, (entry) => entry.area ? [entry.area.id] : []),
        cabinet: tally(bases.cabinet, (entry) => [cabinetBucket(entry.cabinet)]),
        asset: new Map<string, number>([
          ["pv", bases.asset.filter((entry) => entry.assets?.has_pv).length],
          ["nopv", bases.asset.filter((entry) => !entry.assets?.has_pv).length],
        ]),
        // A chart credits one charter per difficulty, so count it once per
        // chart however many slots that person did.
        designer: tally(bases.designer, uniqueChartDesigners),
      },
      /**
       * How many results would be left if a whole dimension were dropped.
       * Falls out of the same lists the chips are counted from, and turns the
       * dead-end empty state into "去掉『版本』筛选 → 87 首".
       */
      withoutDimension: {
        version: bases.version.length,
        dan: bases.dan.length,
        difficulty: bases.difficulty.length,
        tag: bases.tag.length,
        genre: bases.genre.length,
        area: bases.area.length,
        cabinet: bases.cabinet.length,
        asset: bases.asset.length,
        designer: bases.designer.length,
        level: bases.level.length,
        bpm: bases.bpm.length,
      },
    };
  }, [scopedEntries, predicatesFor, danIdsByEntry, levelSpan, difficultySet, tagIds]);

  /** A chip is a dead end when nothing would survive picking it — unless it is
   *  already picked, in which case it has to stay clickable to be undone. */
  const isChipDisabled = (
    dimension: keyof typeof chipCounts.options,
    id: string,
    selected: boolean
  ) => !selected && (chipCounts.options[dimension].get(id) ?? 0) === 0;
  const chipCount = (dimension: keyof typeof chipCounts.options, id: string) =>
    chipCounts.options[dimension].get(id) ?? 0;
  // Collation for the title sort. Pinned to the reading locale so zh sorts by
  // pinyin and ja by kana rather than by code point, and `numeric` keeps
  // "Alpha 2" ahead of "Alpha 10".
  const collator = React.useMemo(
    () => new Intl.Collator(getHtmlLang(locale), { numeric: true, sensitivity: "base" }),
    [locale]
  );
  // The default order is newest-first by release era; a text query keeps the
  // search's own relevance ranking, which no comparator can reproduce. Any
  // explicitly picked ordering overrides both.
  const orderedEntries = React.useMemo(
    () =>
      sort === DEFAULT_CATALOG_SORT && selectedDanCourses.length > 0
        ? orderCatalogByDan(visibleEntries, selectedDanCourses)
        : sort === DEFAULT_CATALOG_SORT && hasDeferredQuery
          ? visibleEntries
          : sortCatalogEntries(visibleEntries, sort, collator),
    [sort, hasDeferredQuery, visibleEntries, collator, selectedDanCourses]
  );
  const totalPages = Math.max(1, Math.ceil(visibleEntries.length / PAGE_SIZE));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedEntries = React.useMemo(() => {
    const startIndex = (safeCurrentPage - 1) * PAGE_SIZE;
    return orderedEntries.slice(startIndex, startIndex + PAGE_SIZE);
  }, [safeCurrentPage, orderedEntries]);
  const pageStart =
    visibleEntries.length === 0 ? 0 : (safeCurrentPage - 1) * PAGE_SIZE + 1;
  const pageEnd = Math.min(safeCurrentPage * PAGE_SIZE, visibleEntries.length);

  // Number of applied dimension filters, shown as a badge on the panel toggle.
  // A narrowed range counts as one filter, however wide it is.
  const levelFiltered = levelSpan !== null;
  const bpmFiltered = dimensionTests.bpm !== null;
  const dimensionFilterCount =
    versionSet.size +
    danSet.size +
    difficultySet.size +
    tagIds.size +
    genreIds.size +
    areaIds.size +
    cabinetSet.size +
    assetSet.size +
    designerSet.size +
    (levelFiltered ? 1 : 0) +
    (bpmFiltered ? 1 : 0);
  const hasActiveFilters =
    hasQuery ||
    dimensionFilterCount > 0 ||
    (hasUserSelectedCategory && effectiveCategory !== ALL_CATEGORIES);

  const lastSearch = React.useRef("");
  React.useEffect(() => {
    if (!query.trim()) lastSearch.current = "";
    if (!query.trim() || query !== deferredQuery || lastSearch.current === query) return;
    const timer = window.setTimeout(() => {
      lastSearch.current = query;
      track("search", { result_count: orderedEntries.length });
      if (!orderedEntries.length) track("search_no_results");
    }, 700);
    return () => window.clearTimeout(timer);
  }, [query, deferredQuery, orderedEntries.length]);

  // Toggle a value in a dimension set and reset to page 1. `clearSet` empties a
  // whole dimension (its "all" chip).
  type SetState = React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
  const toggleIn = (setter: SetState) => (id: string) => {
    track("filter_apply");
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setCurrentPage(1);
  };
  const clearSet = (setter: SetState) => () => {
    setter(new Set());
    setCurrentPage(1);
  };
  const toggleVersion = toggleIn(setVersionSet);
  const clearVersionFilter = () => {
    setVersionSet(new Set());
    setVersionMode("include");
    setCurrentPage(1);
  };
  const changeVersionMode = (mode: VersionFilterMode) => {
    setVersionMode(mode);
    setCurrentPage(1);
  };
  const toggleDan = toggleIn(setDanSet);
  const toggleDifficulty = toggleIn(setDifficultySet);
  const toggleTag = toggleIn(setTagIds);
  const toggleGenre = toggleIn(setGenreIds);
  const toggleArea = toggleIn(setAreaIds);
  const toggleCabinet = toggleIn(setCabinetSet);
  const toggleDesigner = toggleIn(setDesignerSet);
  // Dragging a range back to its full span is the same as not filtering, so it
  // stores null — the badge count, the active-filter chip and the URL param all
  // read off that one state instead of each re-testing the bounds.
  const commitRange =
    (setter: React.Dispatch<React.SetStateAction<FilterRange | null>>, bounds: FilterRange) =>
    (next: number[]) => {
      const range = clampRange([next[0], next[1]], bounds);
      setter(isFullRange(range, bounds) ? null : range);
      setCurrentPage(1);
    };
  const commitLevelRange = commitRange(setLevelRange, levelBounds);
  const commitBpmRange = commitRange(setBpmRange, bpmBounds);
  // BGA is single-select (with / without are mutually exclusive): picking one
  // replaces the set; re-picking it clears back to "all".
  const selectAsset = (id: string) => {
    setAssetSet((prev) => (prev.has(id) ? new Set() : new Set([id])));
    setCurrentPage(1);
  };

  const clearAllFilters = () => {
    finishSearch("");
    setVersionSet(new Set());
    setVersionMode("include");
    setDanSet(new Set());
    setDifficultySet(new Set());
    setTagIds(new Set());
    setGenreIds(new Set());
    setAreaIds(new Set());
    setCabinetSet(new Set());
    setAssetSet(new Set());
    setDesignerSet(new Set());
    setLevelRange(null);
    setBpmRange(null);
    setCategory(initialCategory);
    setHasUserSelectedCategory(false);
    setCurrentPage(1);
  };

  // Mirror the browse state into the URL (replaceState — no history spam) so
  // reload, share links, and back-navigation from a detail page all restore
  // the user's place. The home page already deep-links here with ?q=/?genre=.
  React.useEffect(() => {
    if (!urlReady) return;
    const params = new URLSearchParams(window.location.search);
    const apply = (key: string, value: string | null) => {
      if (value !== null) params.set(key, value);
      else params.delete(key);
    };
    const joinSet = (set: ReadonlySet<string>) => (set.size > 0 ? [...set].join(",") : null);
    // Repeated key rather than a joined list — see the reader above: charter
    // names are free text and two of them contain a comma.
    const applyList = (key: string, set: ReadonlySet<string>) => {
      params.delete(key);
      for (const value of set) params.append(key, value);
    };
    apply("q", hasQuery ? query : null);
    apply("version", joinSet(versionSet));
    apply("version_mode", versionMode === "exclude" ? "exclude" : null);
    apply("dan", joinSet(danSet));
    apply("difficulty", joinSet(difficultySet));
    apply("tag", joinSet(tagIds));
    // Levels go out as labels ("8-13+") rather than indices, so a shared link
    // survives the scale growing a level.
    apply(
      "level",
      levelRange && levelScale[levelRange[0]] && levelScale[levelRange[1]]
        ? `${levelScale[levelRange[0]]}-${levelScale[levelRange[1]]}`
        : null
    );
    apply("genre", joinSet(genreIds));
    apply("area", joinSet(areaIds));
    apply("cabinet", joinSet(cabinetSet));
    apply("bpm", bpmRange ? formatRangeParam(bpmRange) : null);
    apply("asset", joinSet(assetSet));
    applyList("designer", designerSet);
    // Absent while the ordering is the page's own default, so a plain browse
    // URL stays clean and only a deliberate choice is shareable.
    apply("sort", sort === DEFAULT_CATALOG_SORT ? null : sort);
    apply("page", safeCurrentPage > 1 ? String(safeCurrentPage) : null);
    const queryString = params.toString();
    const next = `${window.location.pathname}${queryString ? `?${queryString}` : ""}${window.location.hash}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (next !== current) {
      window.history.replaceState(window.history.state, "", next);
    }
  }, [
    urlReady,
    hasQuery,
    query,
    versionSet,
    versionMode,
    danSet,
    difficultySet,
    tagIds,
    levelRange,
    levelScale,
    genreIds,
    areaIds,
    cabinetSet,
    bpmRange,
    assetSet,
    designerSet,
    sort,
    safeCurrentPage,
  ]);

  const goToPage = (page: number) => {
    setCurrentPage(page);
    // After the new page renders, bring the list top back into view — otherwise
    // the viewport is left stranded at the pagination card below the grid.
    requestAnimationFrame(() => {
      listTopRef.current?.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "start",
      });
    });
  };

  // Card entries don't carry the per-chart file specs a batch download needs;
  // fetch the static manifest lazily the first time select mode is entered.
  // SWR caches it, so re-entering select mode is free.
  const { data: chartSpecs, error: chartSpecsError } = useSWR<
    Record<string, ChartDownloadSpec>
  >(selectMode ? CHART_SPECS_PATH : null, jsonFetcher);
  const specsPending = selectMode && !chartSpecs && !chartSpecsError;

  // Selection persists by id across pagination and filters, so a batch can span pages.
  const selectedCharts = React.useMemo(() => {
    const ordered = selectedDanCourses.length > 0 ? orderCatalogByDan(entries, selectedDanCourses) : entries;
    return buildSelectedCatalogCharts(ordered, chartSpecs, selectedIds);
  }, [chartSpecs, entries, selectedIds, selectedDanCourses]);

  // …and across navigations, by mirroring it into localStorage. Gated on
  // `urlReady` so the initial empty state can't wipe a stored selection before
  // the mount effect above has had its chance to restore it.
  React.useEffect(() => {
    if (!urlReady) return;
    const storage = catalogSelectionStorage();
    if (storage) writeCatalogSelection(storage, [...selectedIds]);
  }, [urlReady, selectedIds]);

  const toggleSelection = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });

  const selectAllFiltered = () =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const entry of orderedEntries) {
        next.add(entry.id);
      }
      return next;
    });

  const invertFilteredSelection = () => {
    const next = invertCatalogSelection(selectedIds, orderedEntries.map((entry) => entry.id));
    setSelectionUndo({ previous: selectedIds, applied: next });
    setSelectedIds(next);
  };
  // Later manual selections replace the set, invalidating this one-step undo.
  const canUndoInversion = selectionUndo !== null && selectionUndo.applied === selectedIds;
  const selectedFilteredCount = orderedEntries.reduce(
    (count, entry) => count + (selectedIds.has(entry.id) ? 1 : 0),
    0
  );

  const clearSelection = () => setSelectedIds(new Set());

  const exitSelectMode = () => {
    setSelectMode(false);
  };

  const showBatchBar = selectMode && selectedCharts.length > 0;

  // Route slugs of what is currently on screen, handed to the random button so
  // it draws from the filtered set. Undefined (not an empty array) when nothing
  // is filtered, which is the button's signal to fall back to the full library.
  const randomPool = React.useMemo(
    () => (hasActiveFilters ? visibleEntries.map(entrySlug) : undefined),
    [hasActiveFilters, visibleEntries]
  );

  const sortLabelId = React.useId();

  // How many charts the dimension filters alone would leave. Unlike the
  // `chipCounts` family this has to re-filter from the whole catalog, since the
  // search is what it is dropping — so it is only computed when the grid is
  // actually empty and the suggestion might be shown.
  const withoutQueryCount = React.useMemo(() => {
    if (visibleEntries.length > 0 || !hasDeferredQuery) {
      return 0;
    }
    const tests = predicatesFor();
    const scoped = applyCatalogFilters(entries, effectiveCategory, ALL_SUBCATEGORIES);
    return tests.length === 0
      ? scoped.length
      : scoped.filter((entry) => tests.every((test) => test(entry))).length;
  }, [visibleEntries.length, hasDeferredQuery, predicatesFor, entries, effectiveCategory]);

  // "去掉『版本』筛选 → 87 首" — one per condition that is both applied and
  // actually blocking, best payoff first. Plain data (no handlers): the button
  // dispatches through `dropDimension` below, which keeps this list out of the
  // render-phase ref-access the lint rule rightly objects to. Computed inline
  // rather than memoized because the branch that reads it only exists when
  // there are no results at all.
  const emptySuggestions =
    visibleEntries.length === 0
      ? (
          [
            {
              key: "version",
              label: dictionary.filterVersion,
              active: dimensionTests.version !== null,
              count: chipCounts.withoutDimension.version,
            },
            {
              key: "dan",
              label: dictionary.filterDan,
              active: dimensionTests.dan !== null,
              count: chipCounts.withoutDimension.dan,
            },
            {
              key: "difficulty",
              label: dictionary.filterDifficulty,
              active: difficultySet.size > 0,
              count: chipCounts.withoutDimension.difficulty,
            },
            {
              key: "tag",
              label: tagLabel,
              active: tagIds.size > 0,
              count: chipCounts.withoutDimension.tag,
            },
            {
              key: "level",
              label: dictionary.filterLevel,
              active: levelFiltered,
              count: chipCounts.withoutDimension.level,
            },
            {
              key: "genre",
              label: dictionary.filterGenre,
              active: dimensionTests.genre !== null,
              count: chipCounts.withoutDimension.genre,
            },
            {
              key: "area",
              label: dictionary.filterArea,
              active: dimensionTests.area !== null,
              count: chipCounts.withoutDimension.area,
            },
            {
              key: "cabinet",
              label: dictionary.filterCabinet,
              active: dimensionTests.cabinet !== null,
              count: chipCounts.withoutDimension.cabinet,
            },
            {
              key: "designer",
              label: dictionary.filterDesigner,
              active: dimensionTests.designer !== null,
              count: chipCounts.withoutDimension.designer,
            },
            {
              key: "bpm",
              label: dictionary.filterBpm,
              active: bpmFiltered,
              count: chipCounts.withoutDimension.bpm,
            },
            {
              key: "asset",
              label: dictionary.filterAssets,
              active: dimensionTests.asset !== null,
              count: chipCounts.withoutDimension.asset,
            },
            {
              key: "q",
              label: dictionary.filterSearch,
              active: hasDeferredQuery,
              count: withoutQueryCount,
            },
          ] as const
        )
          .filter((suggestion) => suggestion.active && suggestion.count > 0)
          .sort((a, b) => b.count - a.count)
      : [];

  /** Clear exactly one dimension, from the empty state's suggestion buttons. */
  const dropDimension = (key: (typeof emptySuggestions)[number]["key"]) => {
    switch (key) {
      case "version":
        return clearVersionFilter();
      case "dan":
        return clearSet(setDanSet)();
      case "genre":
        return clearSet(setGenreIds)();
      case "area":
        return clearSet(setAreaIds)();
      case "cabinet":
        return clearSet(setCabinetSet)();
      case "asset":
        return clearSet(setAssetSet)();
      case "designer":
        return clearSet(setDesignerSet)();
      case "tag":
        return clearSet(setTagIds)();
      case "difficulty":
        return clearSet(setDifficultySet)();
      case "level":
        setLevelRange(null);
        return setCurrentPage(1);
      case "bpm":
        setBpmRange(null);
        return setCurrentPage(1);
      case "q":
        return clearSearch();
    }
  };

  return (
    <div
      className={cn(
        "flex flex-col gap-6",
        showBatchBar && "pb-[calc(var(--batch-download-bar-height,6rem)+2rem)]"
      )}
    >
      <Surface data-catalog-controls aria-label={dictionary.searchLabel} className="flex flex-col gap-4">
      {categories.length > 2 ? (
        // Tab-styled filter buttons; not ARIA tabs because there are no panels —
        // they narrow the one grid below.
        <div className="group/tabs flex gap-2 data-horizontal:flex-col" data-orientation="horizontal">
          <div
            role="group"
            aria-label={dictionary.allCategories}
            data-variant="line"
            className={cn(tabsListVariants({ variant: "line" }), "h-8 w-full justify-start overflow-x-auto")}
          >
            {categories.map((value) => {
              const active = value === effectiveCategory;
              return (
                <button
                  key={value}
                  type="button"
                  data-active={active ? "" : undefined}
                  aria-pressed={active}
                  className={tabsTriggerClassName}
                  onClick={() => {
                    setCategory(value);
                    setVersionSet(new Set());
                    setVersionMode("include");
                    setHasUserSelectedCategory(true);
                    setCurrentPage(1);
                  }}
                >
                  {value === ALL_CATEGORIES ? dictionary.allCategories : value}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="flex items-center gap-2">
      {/* A real search landmark with an accessible name — a placeholder is not a
          label, and it disappears the moment anything is typed. */}
      <form
        role="search"
        method="get"
        aria-label={dictionary.searchLabel}
        className="relative min-w-0 flex-1"
        onSubmit={(event) => {
          event.preventDefault();
          if (searchInputRef.current) finishSearch(searchInputRef.current.value);
        }}
      >
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-6 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          ref={searchInputRef}
          name="q"
          enterKeyHint="search"
          autoCapitalize="none"
          autoCorrect="off"
          // Deliberately not type="search": WebKit would draw its own clear
          // glyph on top of the custom one positioned below.
          aria-label={dictionary.searchLabel}
          // The header's search icon focuses this box directly when the browse
          // route is already mounted (no navigation to hang the ?focus= param on).
          data-catalog-search=""
          className={cn("pl-12", inputValue && "pr-12")}
          placeholder={dictionary.searchPlaceholder}
          value={inputValue}
          onChange={(event) => {
            const nextValue = event.target.value;
            setInputValue(nextValue);
            // Mid-composition updates are IME buffer states (e.g. "dongfang"
            // on the way to 东方) — commit only once composition ends.
            const composing = (event.nativeEvent as InputEvent).isComposing;
            if (composing ?? isComposingRef.current) return;
            isComposingRef.current = false;
            scheduleCommit(nextValue);
          }}
          onCompositionStart={() => {
            isComposingRef.current = true;
            if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
            debounceRef.current = null;
          }}
          onCompositionEnd={(event) => {
            isComposingRef.current = false;
            setInputValue(event.currentTarget.value);
            scheduleCommit(event.currentTarget.value);
          }}
          // Dismissing the iPad keyboard can end the edit without compositionend.
          onBlur={(event) => finishSearch(event.currentTarget.value)}
        />
        {inputValue ? (
          <button
            type="button"
            aria-label={dictionary.clearSearch}
            onClick={clearSearch}
            className="absolute top-1/2 right-1 inline-flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <XIcon className="size-6" />
          </button>
        ) : null}
      </form>
      {/* Draws from what is on screen once anything is filtered — "random" from
          the whole library is not what someone who just narrowed to 宴会場 13+
          is asking for. Unfiltered, it keeps the lazy slugs.json path. */}
      <RandomChartButton
        locale={locale}
        label={dictionary.randomChart}
        iconOnly
        className="size-12 shadow-none"
        pool={randomPool}
      />
      </div>

      {/* Advanced filters are tucked into a collapsible panel (closed by
          default) so the browse page stays uncluttered. */}
      <button
        type="button"
        onClick={() => setFiltersOpen((open) => !open)}
        aria-expanded={filtersOpen}
        aria-controls={filtersPanelId}
        className="flex min-h-12 w-fit items-center gap-2 rounded-md px-2 text-sm font-medium text-primary transition-colors hover:bg-primary/5 focus-visible:bg-primary/12"
      >
        <ListFilterIcon className="size-4" />
        {dictionary.advancedFilters}
        {dimensionFilterCount > 0 ? (
          <Badge variant="secondary" className="tabular-nums">
            {dimensionFilterCount}
          </Badge>
        ) : null}
        <ChevronDownIcon
          className={cn("size-4 transition-transform", filtersOpen && "rotate-180")}
          aria-hidden="true"
        />
      </button>

      <AnimatePresence initial={false}>
        {filtersOpen ? (
          <MotionSurface as="div" pattern="disclosure"
            id={filtersPanelId}
            key="filter-rows"

            className="overflow-hidden"
          >
            {/* One chip row per dimension — pick directly, combine across rows.
                Each row's "all" chip clears just that dimension. */}
            <div className="flex flex-col gap-2.5 pt-1">
        {versionOptions.length > 0 ? (
          <ChipFilterRow
            label={dictionary.filterVersion}
            controls={
              <div role="group" aria-label={dictionary.versionModeLabel} className="flex flex-wrap gap-1">
                {(["include", "exclude"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={versionMode === mode}
                    onClick={() => changeVersionMode(mode)}
                    className={cn(
                      CHIP_FOCUS_CLASS,
                      "min-h-11 rounded-lg border px-3 text-xs font-medium transition-colors",
                      versionMode === mode
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border text-muted-foreground hover:bg-muted/60"
                    )}
                  >
                    {mode === "include" ? dictionary.versionModeInclude : dictionary.versionModeExclude}
                  </button>
                ))}
              </div>
            }
            hint={versionMode === "exclude" ? dictionary.versionExcludeHint : dictionary.versionIncludeHint}
          >
            <AllChip active={versionSet.size === 0} onClick={clearVersionFilter}>
              {dictionary.filterAll}
            </AllChip>
            {versionOptions.map((option) => {
              const iconSources =
                option.imageIndex !== null
                  ? versionImageSourcesByIndex(option.imageIndex)
                  : null;
              // Icon-only: the version logo is the identity; name lives in the
              // aria-label / title for a11y and hover.
              return (
                <ToggleChip
                  key={option.id}
                  active={versionSet.has(option.id)}
                  tone={
                    versionMode === "exclude" && versionSet.has(option.id)
                      ? "border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                      : undefined
                  }
                  disabled={isChipDisabled(
                    "version",
                    option.id,
                    versionSet.has(option.id)
                  )}
                  onClick={() => toggleVersion(option.id)}
                  className="px-2 py-1"
                  count={chipCount("version", option.id)}
                  ariaLabel={(versionMode === "exclude" ? dictionary.excludedVersionCountLabel : dictionary.chipCountLabel)(
                    option.label,
                    chipCount("version", option.id)
                  )}
                  title={versionMode === "exclude" ? dictionary.excludedVersionLabel(option.label) : option.label}
                >
                  {versionMode === "exclude" && versionSet.has(option.id) ? <BanIcon className="size-3.5 shrink-0" aria-hidden="true" /> : null}
                  {iconSources ? (
                    <CompatibleImage
                      sources={iconSources}
                      alt=""
                      width={VERSION_IMAGE_DIMENSIONS.width}
                      height={VERSION_IMAGE_DIMENSIONS.height}
                      className="h-9 w-auto"
                    />
                  ) : (
                    versionShortName(option.label)
                  )}
                </ToggleChip>
              );
            })}
          </ChipFilterRow>
        ) : null}

        <ChipFilterRow label={dictionary.filterDan}>
          <AllChip active={danSet.size === 0} onClick={clearSet(setDanSet)}>
            {dictionary.filterAll}
          </AllChip>
          {DAN_FILTER_COURSES.map((course) => {
            const label = dictionary.danCourseName(course.id, course.name);
            const active = danSet.has(course.id);
            const rank = Number(course.id);
            // The badge set reserves 11 for 真传, which is not a fixed course.
            const badgeId = rank > 10 ? rank + 1 : rank;
            return (
              <ToggleChip
                key={course.id}
                active={active}
                disabled={isChipDisabled("dan", course.id, active)}
                onClick={() => toggleDan(course.id)}
                className="px-2 py-1"
                count={chipCount("dan", course.id)}
                ariaLabel={dictionary.chipCountLabel(label, chipCount("dan", course.id))}
                title={label}
              >
                <CompatibleImage
                  sources={compatibleSourcesFromPng(`/dan-badges/${badgeId}.png`)}
                  alt=""
                  width={380}
                  height={160}
                  className="h-6 w-auto shrink-0"
                />
              </ToggleChip>
            );
          })}
        </ChipFilterRow>

        <ChipFilterRow label={dictionary.filterDifficulty}>
          <AllChip active={difficultySet.size === 0} onClick={clearSet(setDifficultySet)}>
            {dictionary.filterAll}
          </AllChip>
          {SEARCH_DIFFICULTIES.map(({ id, label }) => {
            const active = difficultySet.has(id);
            const count = chipCount("difficulty", id);
            return (
              <ToggleChip
                key={id}
                active={active}
                disabled={isChipDisabled("difficulty", id, active)}
                tone={DIFFICULTY_TONE_CLASS[id]}
                onClick={() => toggleDifficulty(id)}
                count={count}
                ariaLabel={dictionary.chipCountLabel(label, count)}
              >
                {label}
              </ToggleChip>
            );
          })}
        </ChipFilterRow>

        {tagsById.size > 0 ? (
          <ChipFilterRow label={tagLabel}>
            <AllChip active={tagIds.size === 0} onClick={clearSet(setTagIds)}>
              {dictionary.filterAll}
            </AllChip>
            {[...tagsById].map(([id, label]) => {
              const active = tagIds.has(id);
              const count = chipCount("tag", id);
              return (
                <ToggleChip
                  key={id}
                  active={active}
                  disabled={isChipDisabled("tag", id, active)}
                  onClick={() => toggleTag(id)}
                  count={count}
                  ariaLabel={dictionary.chipCountLabel(label, count)}
                >
                  {label}
                </ToggleChip>
              );
            })}
          </ChipFilterRow>
        ) : null}

        {levelScale.length > 1 ? (
          <RangeFilterRow
            label={dictionary.filterLevel}
            active={levelFiltered}
            onReset={() => {
              setLevelRange(null);
              setCurrentPage(1);
            }}
            resetLabel={dictionary.filterAll}
          >
            <RangeSlider
              value={[levelValue[0], levelValue[1]]}
              min={levelBounds[0]}
              max={levelBounds[1]}
              step={1}
              onValueChange={commitLevelRange}
              gradient={levelGradient}
              reversed
              formatValue={(value, index) =>
                `${index === 0 ? dictionary.rangeMin : dictionary.rangeMax} ${levelScale[value] ?? value}`
              }
              renderThumbValue={(value) => levelScale[value] ?? String(value)}
            />
          </RangeFilterRow>
        ) : null}

        {genreOptions.length > 0 ? (
          <ChipFilterRow label={dictionary.filterGenre}>
            <AllChip active={genreIds.size === 0} onClick={clearSet(setGenreIds)}>
              {dictionary.filterAll}
            </AllChip>
            {genreOptions.map((id) => (
              <ToggleChip
                key={id}
                active={genreIds.has(String(id))}
                disabled={isChipDisabled("genre", String(id), genreIds.has(String(id)))}
                onClick={() => toggleGenre(String(id))}
                tone={GENRES[id].badge}
                count={chipCount("genre", String(id))}
                ariaLabel={dictionary.chipCountLabel(
                  genreLabel({ genreid: id }, locale),
                  chipCount("genre", String(id))
                )}
              >
                {genreLabel({ genreid: id }, locale)}
              </ToggleChip>
            ))}
          </ChipFilterRow>
        ) : null}

        {areaFacets.length > 0 ? (
          <SearchableFilterRow
            label={dictionary.filterArea}
            placeholder={dictionary.areaSearchPlaceholder}
            listLabel={dictionary.areaListLabel}
            noMatch={dictionary.areaNoMatch}
            dictionary={dictionary}
            facets={areaFacets}
            selected={areaIds}
            countOf={(id) => chipCount("area", id)}
            onToggle={toggleArea}
            onClear={clearSet(setAreaIds)}
          />
        ) : null}

        {cabinetOptions.length > 0 ? (
          <ChipFilterRow label={dictionary.filterCabinet}>
            <AllChip active={cabinetSet.size === 0} onClick={clearSet(setCabinetSet)}>
              {dictionary.filterAll}
            </AllChip>
            {cabinetOptions.map((value) => {
              const label =
                value === "DX"
                  ? "DX"
                  : value === "SD"
                    ? dictionary.cabinetStandard
                    : dictionary.cabinetUtage;
              return (
                <ToggleChip
                  key={value}
                  active={cabinetSet.has(value)}
                  disabled={
                    isChipDisabled("cabinet", value, cabinetSet.has(value)) ||
                    isCabinetLockedOut(value, cabinetSet)
                  }
                  onClick={() => toggleCabinet(value)}
                  className="px-2"
                  count={chipCount("cabinet", value)}
                  ariaLabel={dictionary.chipCountLabel(label, chipCount("cabinet", value))}
                  title={label}
                >
                  <CabinetBadge cabinet={value} className="h-4" />
                </ToggleChip>
              );
            })}
          </ChipFilterRow>
        ) : null}

        {designerFacets.length > 0 ? (
          <SearchableFilterRow
            label={dictionary.filterDesigner}
            placeholder={dictionary.designerSearchPlaceholder}
            listLabel={dictionary.designerListLabel}
            noMatch={dictionary.designerNoMatch}
            dictionary={dictionary}
            facets={designerFacets}
            selected={designerSet}
            countOf={(name) => chipCount("designer", name)}
            onToggle={toggleDesigner}
            onClear={clearSet(setDesignerSet)}
          />
        ) : null}

        {bpmBounds[1] > bpmBounds[0] ? (
          <RangeFilterRow
            label={dictionary.filterBpm}
            active={bpmFiltered}
            onReset={() => {
              setBpmRange(null);
              setCurrentPage(1);
            }}
            resetLabel={dictionary.filterAll}
          >
            <RangeSlider
              value={[bpmValue[0], bpmValue[1]]}
              min={bpmBounds[0]}
              max={bpmBounds[1]}
              step={5}
              onValueChange={commitBpmRange}
              gradient={BPM_GRADIENT}
              reversed
              formatValue={(value, index) =>
                `${index === 0 ? dictionary.rangeMin : dictionary.rangeMax} BPM ${value}`
              }
              renderThumbValue={(value) => String(value)}
            />
          </RangeFilterRow>
        ) : null}

        {assetOptions.length > 0 ? (
          <ChipFilterRow label={dictionary.filterAssets}>
            <AllChip active={assetSet.size === 0} onClick={clearSet(setAssetSet)}>
              {dictionary.filterAll}
            </AllChip>
            {assetOptions.map((option) => (
              <ToggleChip
                key={option.id}
                active={assetSet.has(option.id)}
                disabled={isChipDisabled("asset", option.id, assetSet.has(option.id))}
                onClick={() => selectAsset(option.id)}
                count={chipCount("asset", option.id)}
                ariaLabel={dictionary.chipCountLabel(
                  option.label,
                  chipCount("asset", option.id)
                )}
              >
                {option.label}
              </ToggleChip>
            ))}
          </ChipFilterRow>
        ) : null}
            </div>
          </MotionSurface>
        ) : null}
      </AnimatePresence>

      {selectedDanCourses.length > 0 ? (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">{dictionary.danHint}</p>
          {selectedDanCourses.map((course) => (
            <DanCourseSummary key={course.id} course={course} entries={entries} locale={locale} />
          ))}
        </div>
      ) : null}

      {hasActiveFilters ? (
        // A single place to see every applied condition and drop any one of
        // them — the fast path for narrowing by several criteria at once.
        <div
          className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3"
          role="group"
          aria-label={dictionary.activeFiltersLabel}
        >
          {/* popLayout pops a removed chip out of flow so its neighbors (all
              layout chips) follow the selection preset while it collapses. */}
          <AnimatePresence mode="popLayout" initial={false}>
          {hasQuery ? (
            <FilterChip
              key="q"
              onRemove={clearSearch}
              removeLabel={dictionary.removeFilter(query)}
              icon={<SearchIcon className="size-3 shrink-0 text-muted-foreground" />}
            >
              {query}
            </FilterChip>
          ) : null}
          {selectedDanCourses.map((course) => {
            const label = dictionary.danCourseName(course.id, course.name);
            return (
              <FilterChip key={`dan-${course.id}`} onRemove={() => toggleDan(course.id)} removeLabel={dictionary.removeFilter(label)}>
                {label}
              </FilterChip>
            );
          })}
          {[...versionSet].map((id) => {
            const option = versionOptionById.get(id);
            const numericId = Number(id);
            const imageIndex =
              option?.imageIndex ?? (isKnownVersionIndex(numericId) ? numericId : null);
            const label =
              option?.label ??
              (imageIndex !== null ? VERSION_NAME_BY_INDEX.get(imageIndex) : undefined) ??
              unknownVersionLabel;
            const iconSources =
              imageIndex !== null ? versionImageSourcesByIndex(imageIndex) : null;
            const filterLabel = versionMode === "exclude" ? dictionary.excludedVersionLabel(label) : label;
            return (
              <FilterChip
                key={`v-${id}`}
                onRemove={() => toggleVersion(id)}
                removeLabel={dictionary.removeFilter(filterLabel)}
                icon={
                  iconSources ? (
                    <CompatibleImage
                      sources={iconSources}
                      alt=""
                      width={VERSION_IMAGE_DIMENSIONS.width}
                      height={VERSION_IMAGE_DIMENSIONS.height}
                      className="h-4 w-auto shrink-0"
                    />
                  ) : undefined
                }
              >
                {versionMode === "exclude" ? dictionary.excludedVersionLabel(versionShortName(label)) : versionShortName(label)}
              </FilterChip>
            );
          })}
          {SEARCH_DIFFICULTIES.filter(({ id }) => difficultySet.has(id)).map(({ id, label }) => (
            <FilterChip
              key={`difficulty-${id}`}
              className={DIFFICULTY_TONE_CLASS[id]}
              onRemove={() => toggleDifficulty(id)}
              removeLabel={dictionary.removeFilter(label)}
            >
              {label}
            </FilterChip>
          ))}
          {[...tagIds].map((id) => (
            <FilterChip
              key={`tag-${id}`}
              onRemove={() => toggleTag(id)}
              removeLabel={dictionary.removeFilter(tagsById.get(id) ?? id)}
            >
              {tagsById.get(id)}
            </FilterChip>
          ))}
          {levelFiltered ? (
            <FilterChip
              key="level"
              onRemove={() => {
                setLevelRange(null);
                setCurrentPage(1);
              }}
              removeLabel={dictionary.removeFilter(
                dictionary.levelRangeLabel(levelScale[levelValue[0]], levelScale[levelValue[1]])
              )}
            >
              {dictionary.levelRangeLabel(
                levelScale[levelValue[0]],
                levelScale[levelValue[1]]
              )}
            </FilterChip>
          ) : null}
          {[...genreIds].map((id) => {
            const info = GENRES[Number(id)];
            if (!info) return null;
            const label = genreLabel({ genreid: Number(id) }, locale);
            return (
              <FilterChip
                key={`g-${id}`}
                onRemove={() => toggleGenre(id)}
                removeLabel={dictionary.removeFilter(label)}
                className={info.badge}
              >
                {label}
              </FilterChip>
            );
          })}
          {[...areaIds].map((id) => {
            const label = areasById.get(id);
            if (!label) return null;
            return (
              <FilterChip
                key={id}
                onRemove={() => toggleArea(id)}
                removeLabel={dictionary.removeFilter(label)}
                icon={<AreaIcon src={areaIconSrc(label)} />}
              >
                {label}
              </FilterChip>
            );
          })}
          {[...cabinetSet].map((value) => {
            const label =
              value === "DX"
                ? "DX"
                : value === "SD"
                  ? dictionary.cabinetStandard
                  : dictionary.cabinetUtage;
            return (
              <FilterChip
                key={`c-${value}`}
                onRemove={() => toggleCabinet(value)}
                removeLabel={dictionary.removeFilter(label)}
              >
                {label}
              </FilterChip>
            );
          })}
          {bpmFiltered ? (
            <FilterChip
              key="bpm"
              onRemove={() => {
                setBpmRange(null);
                setCurrentPage(1);
              }}
              removeLabel={dictionary.removeFilter(
                dictionary.bpmRangeLabel(bpmValue[0], bpmValue[1])
              )}
            >
              {dictionary.bpmRangeLabel(bpmValue[0], bpmValue[1])}
            </FilterChip>
          ) : null}
          {[...assetSet].map((value) => {
            const label = value === "pv" ? dictionary.assetHasPv : dictionary.assetNoPv;
            return (
              <FilterChip
                key={`a-${value}`}
                onRemove={() => selectAsset(value)}
                removeLabel={dictionary.removeFilter(label)}
              >
                {label}
              </FilterChip>
            );
          })}
          {[...designerSet].map((name) => (
            <FilterChip
              key={`d-${name}`}
              onRemove={() => toggleDesigner(name)}
              removeLabel={dictionary.removeFilter(name)}
            >
              {name}
            </FilterChip>
          ))}
          {hasUserSelectedCategory && effectiveCategory !== ALL_CATEGORIES ? (
            <FilterChip
              key="category"
              onRemove={() => {
                setCategory(initialCategory);
                setHasUserSelectedCategory(false);
                setCurrentPage(1);
              }}
              removeLabel={dictionary.removeFilter(effectiveCategory)}
            >
              {effectiveCategory}
            </FilterChip>
          ) : null}
          {/* Layout-animated so the clear button slides along with the chips. */}
          <motion.div key="clear-all" layout={!reduceMotion} transition={getSemanticTransition("selection", reduceMotion)}>
            <Button type="button" variant="ghost" size="touch" onClick={clearAllFilters}>
              {dictionary.clearFilters}
            </Button>
          </motion.div>
          </AnimatePresence>
        </div>
      ) : null}

      </Surface>

      {/* 1px pin sentinel for the toolbar below; the negative margin swallows
          its own height plus the column gap so layout is unchanged. */}
      <div
        ref={toolbarSentinelRef}
        aria-hidden="true"
        className="-mb-[calc(1.5rem+1px)] h-px"
      />
      <div
        ref={listTopRef}
        className="sticky top-[4.5rem] z-10 flex scroll-mt-24 flex-wrap items-center justify-between gap-2"
      >
        {/* Pre-rendered pinned backdrop (bg + border + shadow), crossfaded via
            opacity only — never animate shadow/blur directly. Decorative, so
            opacity:0 in the static HTML is fine. */}
        <motion.div
          aria-hidden="true"
          initial={false}
          data-catalog-toolbar-backdrop
          animate={{ opacity: toolbarStuck ? 1 : 0 }}
          transition={getEffectsTransition("fast", reduceMotion)}
          className="pointer-events-none absolute -inset-x-3 -inset-y-2 -z-10 rounded-xl border border-border/60 bg-background/95 shadow-md"
        />
        <div className="flex flex-wrap items-center gap-2">
          {/* The sort trigger is a <button>, so the label is tied by id rather
              than wrapped in a <label>. */}
          <span id={sortLabelId} className="sr-only">
            {dictionary.sortLabel}
          </span>
          <Select
            items={dictionary.sortOptions}
            value={sort}
            onValueChange={(value) => {
              setSort(parseCatalogSortId(value) ?? DEFAULT_CATALOG_SORT);
              setCurrentPage(1);
            }}
          >
            <SelectTrigger aria-labelledby={sortLabelId} className="min-h-11 bg-card">
              <ArrowDownUpIcon
                aria-hidden="true"
                className="size-3.5 text-muted-foreground"
              />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CATALOG_SORT_IDS.map((id) => (
                <SelectItem key={id} value={id}>
                  {dictionary.sortOptions[id]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant={selectMode ? "default" : "outline"}
            size="touch"
            onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
          >
            {selectMode ? dictionary.exitSelectMode : selectedIds.size > 0 ? dictionary.selectedCount(selectedIds.size) : dictionary.selectMode}
          </Button>
          {selectMode ? (
            <>
              <Button type="button" variant="outline" size="touch" onClick={selectAllFiltered}>
                {dictionary.selectAllFiltered(orderedEntries.length)}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="touch"
                disabled={orderedEntries.length === 0}
                onClick={invertFilteredSelection}
              >
                {dictionary.invertSelection}
              </Button>
              {canUndoInversion ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="touch"
                  onClick={() => {
                    setSelectedIds(selectionUndo.previous);
                    setSelectionUndo(null);
                  }}
                >
                  {dictionary.undoInversion}
                </Button>
              ) : null}
            </>
          ) : null}
          {/* The batch manifest loads lazily on entering select mode. */}
          {specsPending ? (
            <span role="status" className="text-sm text-muted-foreground">
              {dictionary.specsLoading}
            </span>
          ) : null}
          {selectMode && chartSpecsError ? (
            <span role="status" className="text-sm text-destructive">
              {dictionary.specsError}
            </span>
          ) : null}
        </div>
        {/* Live so filter/search changes are announced to screen readers —
            RollingNumber keeps its animated digits aria-hidden, so only the
            final count is ever announced. */}
        <p className="text-sm text-muted-foreground" aria-live="polite">
          <ResultsSummary
            count={visibleEntries.length}
            template={dictionary.resultsSummary(visibleEntries.length)}
          />
          {totalPages > 1 ? ` · ${dictionary.pageLabel(safeCurrentPage, totalPages)}` : null}
          {selectMode ? ` · ${dictionary.selectedFilteredCount(selectedFilteredCount, orderedEntries.length)}` : null}
        </p>
      </div>

      {visibleEntries.length === 0 ? (
        <motion.div
          initial={false}
        >
          <Card size="sm">
            <CardContent className="flex flex-col items-center gap-4 py-10 text-center text-sm text-muted-foreground">
              <p>{dictionary.emptyState}</p>
              {/* The facet counts already know which single condition is doing
                  the killing, so offer that instead of only the blunt "clear
                  everything" — dropping one filter is almost always what the
                  visitor actually wants. */}
              {emptySuggestions.length > 0 ? (
                <div className="flex flex-col items-center gap-2">
                  <p>{dictionary.emptySuggestionsTitle}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {emptySuggestions.map((suggestion) => (
                      <Button
                        key={suggestion.key}
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => dropDimension(suggestion.key)}
                      >
                        {dictionary.dropFilterSuggestion(suggestion.label, suggestion.count)}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}
              {hasActiveFilters ? (
                <Button type="button" variant="ghost" size="touch" onClick={clearAllFilters}>
                  {dictionary.clearFilters}
                </Button>
              ) : null}
            </CardContent>
          </Card>
        </motion.div>
      ) : (
        /* Result batches replace immediately. No per-card presence, layout
           measurements or stagger on search, filters and pagination. */
        <ul
          // biome-ignore lint/a11y/noRedundantRoles: Safari needs an explicit role for lists with list-style:none.
          role="list"
          data-layout="card-grid"
          className={CHART_GRID_CLASS}
        >
            {paginatedEntries.map((entry, index) => (
              <li
                key={entry.id}
                className="h-full"
              >
                <ChartCard
                  entry={entry}
                  locale={locale}
                  priority={safeCurrentPage === 1 && index < 6}
                  sizes={CHART_CARD_SIZES}
                  aliasHit={
                    hasDeferredQuery ? aliasHitById.get(entry.id) ?? null : null
                  }
                  selectable={selectMode}
                  selected={selectedIds.has(entry.id)}
                  onToggleSelect={() => toggleSelection(entry.id)}
                />
              </li>
            ))}
          {totalPages > 1 ? (
            // Presentational so it isn't announced as a list item, but stays a
            // valid <ul> child while spanning the full grid row.
            <li role="presentation" className="col-span-full">
            <Card size="sm" className="border border-border/70 bg-card/70">
              <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-col gap-1 text-sm text-muted-foreground">
                  <p>{dictionary.rangeLabel(pageStart, pageEnd, visibleEntries.length)}</p>
                  <p>{dictionary.pageLabel(safeCurrentPage, totalPages)}</p>
                </div>
                <nav
                  aria-label={dictionary.pageLabel(safeCurrentPage, totalPages)}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeCurrentPage === 1}
                    onClick={() => goToPage(Math.max(1, safeCurrentPage - 1))}
                  >
                    {dictionary.previousPage}
                  </Button>
                  {buildPageWindow(safeCurrentPage, totalPages).map((item, index) =>
                    item === "gap" ? (
                      <span
                        key={`gap-${index}`}
                        aria-hidden="true"
                        className="px-1 text-sm text-muted-foreground"
                      >
                        …
                      </span>
                    ) : (
                      <Button
                        key={item}
                        type="button"
                        variant={item === safeCurrentPage ? "default" : "outline"}
                        size="sm"
                        className="min-w-9 px-2"
                        aria-label={dictionary.goToPage(item)}
                        aria-current={item === safeCurrentPage ? "page" : undefined}
                        onClick={() => goToPage(item)}
                      >
                        {item}
                      </Button>
                    )
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeCurrentPage === totalPages}
                    onClick={() => goToPage(Math.min(totalPages, safeCurrentPage + 1))}
                  >
                    {dictionary.nextPage}
                  </Button>
                </nav>
              </CardContent>
            </Card>
            </li>
          ) : null}
        </ul>
      )}

      {showBatchBar ? (
        <BatchDownloadBar
          charts={selectedCharts}
          collectionName={collectionName ?? dictionary.batchDefaultName}
          locale={locale}
          onClear={clearSelection}
          onRemove={(dir) => {
            setSelectedIds((current) => new Set([...current].filter((id) => chartSpecs?.[id]?.dir !== dir)));
          }}
        />
      ) : null}
    </div>
  );
}

// A labeled row of filter chips (one dimension). Chips never wrap — the group
// scrolls horizontally (swipe on touch, left drag/trackpad on desktop) so a
// long dimension like version stays a single compact line. Scrollbar hidden.
// The panel owns disclosure motion; rows remain immediately interactive.
function ChipFilterRow({ label, children, controls, hint }: {
  label: string;
  children: React.ReactNode;
  controls?: React.ReactNode;
  hint?: string;
}) {
  // Without the group + aria-labelledby tie, a screen reader walking the panel
  // hears six identical "全部, toggle button" rows with nothing saying which
  // dimension each belongs to.
  const labelId = React.useId();
  const scrollRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const element = scrollRef.current;
    if (element) return attachMouseDragScroll(element);
  }, []);
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className="flex flex-col gap-1"
    >
      {controls ? <div className="ml-14 flex flex-wrap items-center gap-2">{controls}</div> : null}
      {hint ? <p className="ml-14 text-xs text-muted-foreground">{hint}</p> : null}
      <div className="flex items-center gap-x-2">
        <span
          id={labelId}
          className="w-12 shrink-0 text-xs font-medium text-muted-foreground"
        >
          {label}
        </span>
        {/* overflow-x also clips overflow-y, so pad vertically (and a touch right)
            to give the selected chip's ring room instead of shearing its edge. */}
        <div
          ref={scrollRef}
          className="flex min-w-0 flex-1 gap-2 overflow-x-auto py-1.5 pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&_button:not(:disabled)]:cursor-[inherit]"
        >
          {children}
        </div>
      </div>
    </div>
  );
}

// The "all" chip that clears a whole dimension (active when nothing is picked).
/**
 * The filter chips are bare motion.buttons, so they only ever showed the faint
 * `*` outline from @astrodx/ui's theme.css. This is the same ring the shared
 * primitives use, and it has to survive the tone classes the chips layer on
 * top.
 */
const CHIP_FOCUS_CLASS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function AllChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.button
      type="button"
      whileTap={reduced ? motionPresets.press.end : motionPresets.press.start}
      transition={getSemanticTransition("press", reduced)}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        CHIP_FOCUS_CLASS,
        "min-h-11 shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary/15 text-primary"
          : "border-border text-muted-foreground hover:bg-muted/60"
      )}
    >
      {children}
    </motion.button>
  );
}

// A single multi-select filter chip. `tone` (a border/bg/text class set) makes
// it always-colored — active then adds a ring and inactive dims — for genre,
// level and BPM. Without a tone it uses the neutral → primary style.
function ToggleChip({
  active,
  onClick,
  children,
  tone,
  count,
  className,
  ariaLabel,
  title,
  disabled = false,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  tone?: string;
  /**
   * Faceted count: how many results picking this chip would leave, given
   * everything already selected in the *other* dimensions. Rendered as a muted
   * number so a dead end is visible before it is clicked; the callers fold the
   * same number into `ariaLabel`, hence aria-hidden here.
   */
  count?: number;
  className?: string;
  ariaLabel?: string;
  title?: string;
  /** No result would survive picking this — greyed out and inert. */
  disabled?: boolean;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.button
      type="button"
      whileTap={disabled || reduced ? motionPresets.press.end : motionPresets.press.start}
      transition={getSemanticTransition("press", reduced)}
      aria-pressed={active}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        CHIP_FOCUS_CLASS,
        "flex min-h-11 shrink-0 items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition-[color,background-color,border-color,opacity,filter]",
        // Greyed out: desaturated and faded, whatever tone it would otherwise
        // carry, so an incompatible option reads as unavailable rather than
        // merely unselected.
        disabled
          ? "cursor-not-allowed border-border opacity-40 grayscale"
          : tone
            ? cn(tone, active ? "ring-2 ring-current" : "opacity-70 hover:opacity-100")
            : active
              ? "border-primary bg-primary/15 text-primary"
              : "border-border text-muted-foreground hover:bg-muted/60",
        className
      )}
    >
      {children}
      {typeof count === "number" ? (
        <span aria-hidden="true" className="text-[0.625rem] tabular-nums opacity-60">
          {count}
        </span>
      ) : null}
    </motion.button>
  );
}

// A labeled filter row holding a range slider plus its current readout. Mirrors
// ChipFilterRow's label column so the rows line up, but the control fills the
// track instead of scrolling horizontally.
function RangeFilterRow({
  label,
  active,
  onReset,
  resetLabel,
  children,
}: {
  label: string;
  active: boolean;
  onReset: () => void;
  resetLabel: string;
  children: React.ReactNode;
}) {
  const labelId = React.useId();
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className="flex items-center gap-x-2"
    >
      <span
        id={labelId}
        className="w-12 shrink-0 text-xs font-medium text-muted-foreground"
      >
        {label}
      </span>
      {/* The current values ride under the thumbs themselves (see RangeSlider),
          so the row carries only the reset chip and the track. */}
      <div className="flex min-w-0 flex-1 items-center gap-3 py-1.5 pr-4">
        <AllChip active={!active} onClick={onReset}>
          {resetLabel}
        </AllChip>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}

/** How many charter options the combobox offers at once. The full list runs to
 *  several hundred names; anything past a screenful is reached by typing. */
const SEARCHABLE_FILTER_OPTION_LIMIT = 40;

function AreaIcon({ src }: { src?: string }) {
  if (!src) return null;
  return (
    <CompatibleImage
      sources={compatibleSourcesFromPng(src)}
      alt=""
      width={24}
      height={24}
      className="size-6 shrink-0 rounded-full object-cover"
    />
  );
}

// A searchable multi-select for dimensions with too many options for a chip row.
// The list stays in flow so the animated panel doesn't clip it.
function SearchableFilterRow({
  label,
  placeholder,
  listLabel,
  noMatch,
  dictionary,
  facets,
  selected,
  countOf,
  onToggle,
  onClear,
}: {
  label: string;
  dictionary: SiteDictionary["catalogBrowser"];
  placeholder: string;
  listLabel: string;
  noMatch: string;
  facets: readonly { name: string; value?: string; imageSrc?: string }[];
  selected: ReadonlySet<string>;
  /** Faceted count for a name, given the other dimensions. */
  countOf: (name: string) => number;
  onToggle: (name: string) => void;
  onClear: () => void;
}) {
  const [inputValue, setInputValue] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);
  const labelId = React.useId();
  const listboxId = React.useId();
  const isComposingRef = React.useRef(false);

  const needle = inputValue.trim().toLowerCase();
  const options = React.useMemo(() => {
    const matching = needle
      ? facets.filter((facet) => facet.name.toLowerCase().includes(needle))
      : facets;
    return matching.slice(0, SEARCHABLE_FILTER_OPTION_LIMIT);
  }, [facets, needle]);

  const showList = open && (options.length > 0 || needle.length > 0);
  const optionId = (index: number) => `${listboxId}-option-${index}`;

  const commit = (name: string) => {
    onToggle(name);
    setInputValue("");
    setActiveIndex(-1);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // Mid-composition keys belong to the IME (Enter confirms the kana buffer).
    if (event.nativeEvent.isComposing || isComposingRef.current) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (options.length === 0) return;
      event.preventDefault();
      setOpen(true);
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((previous) => {
        const cycle = options.length + 1;
        return ((previous + 1 + delta + cycle) % cycle) - 1;
      });
      return;
    }
    if (event.key === "Escape" && showList) {
      event.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (event.key === "Enter") {
      // Nothing highlighted but exactly one match left is still an unambiguous
      // pick — typing "はっぴ" and hitting Enter should just work.
      const target = options[activeIndex] ?? (options.length === 1 ? options[0] : null);
      if (target) {
        event.preventDefault();
        const value = target.value ?? target.name;
        if (countOf(value) > 0 || selected.has(value)) commit(value);
      }
    }
  };

  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className="flex items-start gap-x-2"
    >
      <span
        id={labelId}
        className="w-12 shrink-0 pt-3 text-xs font-medium text-muted-foreground"
      >
        {label}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2 py-1.5 pr-1">
        <div className="flex flex-wrap items-center gap-2">
          <AllChip active={selected.size === 0} onClick={onClear}>
            {dictionary.filterAll}
          </AllChip>
          {[...selected].map((value) => {
            const facet = facets.find((item) => (item.value ?? item.name) === value);
            return (
              <ToggleChip key={value} active onClick={() => onToggle(value)}>
                <AreaIcon src={facet?.imageSrc} />
                {facet?.name ?? value}
              </ToggleChip>
            );
          })}
          <Input
            value={inputValue}
            role="combobox"
            aria-expanded={showList}
            aria-controls={showList ? listboxId : undefined}
            aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
            aria-autocomplete="list"
            aria-label={label}
            placeholder={placeholder}
            className="h-8 w-44 text-xs"
            onChange={(event) => {
              setInputValue(event.target.value);
              setActiveIndex(-1);
              setOpen(true);
            }}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
            }}
            onFocus={() => setOpen(true)}
            // The options preventDefault on mousedown, so focus never leaves the
            // box while picking — a blur here really does mean "done".
            onBlur={() => {
              setOpen(false);
              setActiveIndex(-1);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        {showList ? (
          <ul
            id={listboxId}
            // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: ARIA combobox pattern; the list roles are what screen readers need here
            role="listbox"
            aria-label={listLabel}
            aria-multiselectable="true"
            className="max-h-48 w-64 max-w-full list-none overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground"
          >
            {options.length === 0 ? (
              <li className="px-2 py-1.5 text-xs text-muted-foreground">
                {noMatch}
              </li>
            ) : (
              options.map((facet, index) => {
                const value = facet.value ?? facet.name;
                const picked = selected.has(value);
                const count = countOf(value);
                // Same rule as the chip rows: a charter who has nothing left
                // under the other filters is a dead end, greyed out rather than
                // silently emptying the grid. A picked one stays clickable to
                // be undone.
                const deadEnd = count === 0 && !picked;
                return (
                  // biome-ignore lint/a11y/useFocusableInteractive: ARIA combobox (aria-activedescendant): focus stays on the input, so the listbox/options are intentionally non-focusable
                  <li
                    key={value}
                    id={optionId(index)}
                    // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: ARIA combobox pattern; the list roles are what screen readers need here
                    role="option"
                    // The name and the count are two separate spans inside;
                    // spell the option out so it isn't read as "はっぴー 645".
                    aria-label={dictionary.chipCountLabel(facet.name, count)}
                    aria-selected={picked}
                    aria-disabled={deadEnd || undefined}
                  >
                    <button
                      type="button"
                      disabled={deadEnd}
                      // Keep focus in the input so the list doesn't close before
                      // the click lands.
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => commit(value)}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                        index === activeIndex && !deadEnd && "bg-accent text-accent-foreground",
                        picked && "font-medium text-primary",
                        deadEnd && "cursor-not-allowed opacity-40"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <AreaIcon src={facet.imageSrc} />
                        <span className="truncate">{facet.name}</span>
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {count}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

// The localized results summary is a whole sentence ("共 N 首谱面"); split it
// around the raw count so only the digits roll while the words stay static.
// SSR always contains the real value (RollingNumber's initial state).
function ResultsSummary({ count, template }: { count: number; template: string }) {
  const raw = String(count);
  const index = template.indexOf(raw);
  if (index === -1) {
    return <>{template}</>;
  }
  return (
    <>
      {template.slice(0, index)}
      <RollingNumber
        value={count}
        // Pinned locale so the server and client render identical grouping.
        format={(n) => n.toLocaleString("en-US")}
        className="tabular-nums"
      />
      {template.slice(index + raw.length)}
    </>
  );
}

// One applied filter shown in the active-filters bar: a label + a remove (×).
// `className` tints it to match a genre chip; `icon` prefixes it (search glyph
// or version logo). A layout motion element so add/remove reflows spring.
function FilterChip({
  children,
  onRemove,
  removeLabel,
  icon,
  className,
  ref,
}: {
  children: React.ReactNode;
  onRemove: () => void;
  removeLabel: string;
  icon?: React.ReactNode;
  className?: string;
  // popLayout's exit measurement needs a DOM ref through the component.
  ref?: React.Ref<HTMLSpanElement>;
}) {
  const reduced = useReducedMotion();
  return (
    <MotionSurface as="span" pattern="popup"
      ref={ref}

      layout={!reduced}
      transition={getSemanticTransition("selection", reduced)}
      className={cn(
        "inline-flex min-h-8 items-center gap-1.5 rounded-full border py-1 pr-1 pl-2.5 text-xs font-medium",
        className ?? "border-border bg-muted/50"
      )}
    >
      {icon}
      <span className="max-w-[12rem] truncate">{children}</span>
      <button
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
        className="rounded-full p-0.5 text-current/70 transition-colors hover:bg-background/60 hover:text-current"
      >
        <XIcon className="size-3.5" />
      </button>
    </MotionSurface>
  );
}

// Compact page window: first/last always visible, one neighbor around the
// current page, gaps collapsed to an ellipsis (e.g. 1 … 4 [5] 6 … 66).
function buildPageWindow(current: number, total: number): (number | "gap")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }
  const pages = new Set<number>([1, total, current - 1, current, current + 1]);
  const sorted = [...pages]
    .filter((page) => page >= 1 && page <= total)
    .sort((a, b) => a - b);
  const result: (number | "gap")[] = [];
  let previous = 0;
  for (const page of sorted) {
    if (previous && page - previous === 2) {
      result.push(previous + 1);
    } else if (previous && page - previous > 2) {
      result.push("gap");
    }
    result.push(page);
    previous = page;
  }
  return result;
}
