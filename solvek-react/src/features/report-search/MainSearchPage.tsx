import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { EmptyState } from "./components/ReportSearchSections";
import { AppliedFilters, ChatStartBar, FacetedFilters, MainHeader, MAX_SELECTED_REPORTS, RecentReportsSide, ReportList, SearchSkeleton, HeroSearch, SelectedReportsPanel, SelectionLimitToast, SortSelect, type AppliedChip, type Filters, type RecentChatEntry } from "./components/MainSearchSections";
import { MapPageView } from "./components/MapPageView";
import { fadeEase } from "./motionConfig";
import { reportData } from "./data";

const emptyFilters = (): Filters => ({ region: [], type: [], era: [] });
const TOAST_MS = 2400;
const RECENT_KEY = "report-main-recent";
const RECENT_MAX = 20;

type RecentSession = { key: string; ids: number[] };

function readRecent(): RecentSession[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    const sessions: RecentSession[] = [];
    raw.forEach(item => {
      // 기존 단일 number[] 저장 포맷도 자동 호환한다.
      if (typeof item === "number") {
        sessions.push({ key: String(item), ids: [item] });
      } else if (item && Array.isArray(item.ids)) {
        const ids = Array.from(new Set(item.ids.filter((id: unknown): id is number => typeof id === "number")));
        if (ids.length) sessions.push({ key: ids.join(","), ids });
      }
    });
    return sessions;
  } catch {
    return [];
  }
}

export function MainSearchPage({ onStartChat }: { onStartChat?: (ids: number[]) => void }) {
  const reducedMotion = useReducedMotion();
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"home" | "map">("home");
  const [query, setQuery] = useState("");
  const [keyword, setKeyword] = useState("");
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [sort, setSort] = useState("newest");
  const [selected, setSelected] = useState<number[]>([]);
  const [focusReportId, setFocusReportId] = useState<number | null>(null);
  const [recent, setRecent] = useState<RecentSession[]>(readRecent);
  const [limitToast, setLimitToast] = useState(false);
  const toastTimer = useRef<number | null>(null);
  const selectedRef = useRef<number[]>([]);
  const scrollRef = useRef<HTMLElement>(null);
  selectedRef.current = selected;
  const searchAnchorRef = useRef<HTMLDivElement>(null);
  const skipSearchMotionRef = useRef(false);
  const headerSearchRef = useRef(false);
  const [headerSearch, setHeaderSearch] = useState(false);
  const [searchMotion, setSearchMotion] = useState(true);
  const contentFade = reducedMotion ? { duration: 0 } : fadeEase;

  const syncHeaderSearch = (forceOff = false) => {
    const root = scrollRef.current;
    const anchor = searchAnchorRef.current;
    if (forceOff || view !== "home" || !root || !anchor || skipSearchMotionRef.current) {
      if (headerSearchRef.current) {
        headerSearchRef.current = false;
        setHeaderSearch(false);
      }
      return;
    }
    const top = anchor.getBoundingClientRect().top;
    const line = root.getBoundingClientRect().top + 52;
    // Hysteresis: turn on at overlap, turn off only after clearing the header by a bit.
    const next = headerSearchRef.current ? top <= line + 24 : top <= line;
    if (next === headerSearchRef.current) return;
    headerSearchRef.current = next;
    setHeaderSearch(next);
  };

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    let frame = 0;
    const update = () => { frame = 0; syncHeaderSearch(); };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    root.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    update();
    return () => { root.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule); observer.disconnect(); window.cancelAnimationFrame(frame); };
  }, [loading, view]);
  useEffect(() => {
    if (loading || view !== "home") return;
    const id = window.setTimeout(() => syncHeaderSearch(), 320);
    return () => window.clearTimeout(id);
  }, [loading, view]);

  useEffect(() => {
    // Local prototype loading phase; replace with the report request's pending state when API-connected.
    const timer = window.setTimeout(() => setLoading(false), 1400);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") root.classList.add("is-keyboard");
    };
    const onPointer = () => root.classList.remove("is-keyboard");
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, []);

  const appliedChips = useMemo<AppliedChip[]>(() => (["region", "type", "era"] as const).flatMap(key => filters[key].map(value => ({ key, value }))), [filters]);
  const activeTerms = useMemo(() => appliedChips.map(chip => chip.value), [appliedChips]);
  const selectedReports = useMemo(() => selected.map(id => reportData.find(report => report.id === id)).filter((report): report is (typeof reportData)[number] => !!report), [selected]);

  const shownReports = useMemo(() => reportData.filter(report => {
    const text = `${report.title} ${report.summary} ${report.tags.join(" ")}`.toLowerCase();
    if (keyword && !text.includes(keyword.trim().toLowerCase())) return false;
    return (["region", "type", "era"] as const).every(key => {
      const values = filters[key];
      if (!values.length) return true;
      return values.some(value => {
        if (value === "전체") return true;
        const token = value.replace(/ 전체$/, "").trim().toLowerCase();
        return text.includes(token);
      });
    });
  }).sort((a, b) => sort === "title" ? a.title.localeCompare(b.title, "ko") : sort === "oldest" ? Number(a.year) - Number(b.year) : Number(b.year) - Number(a.year)), [keyword, filters, sort]);

  useEffect(() => {
    setSelected(current => {
      const next = current.filter(id => shownReports.some(report => report.id === id));
      selectedRef.current = next;
      return next;
    });
  }, [shownReports]);

  const changeQuery = (value: string) => { setQuery(value); if (!value) setKeyword(""); };
  const jumpToTopWithoutMotion = () => {
    skipSearchMotionRef.current = true;
    setSearchMotion(false);
    headerSearchRef.current = false;
    setHeaderSearch(false);
    scrollRef.current?.scrollTo({ top: 0 });
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        skipSearchMotionRef.current = false;
        setSearchMotion(true);
        syncHeaderSearch();
      });
    });
  };
  const runSearch = () => {
    setKeyword(query.trim());
    jumpToTopWithoutMotion();
  };
  const reset = () => { jumpToTopWithoutMotion(); setView("home"); setQuery(""); setKeyword(""); setFilters(emptyFilters()); setSelected([]); };
  const removeChip = (chip: AppliedChip) => setFilters(current => ({ ...current, [chip.key]: current[chip.key].filter(value => value !== chip.value) }));
  const resetFilters = () => setFilters(emptyFilters());
  const showLimitToast = () => {
    setLimitToast(true);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => {
      setLimitToast(false);
      toastTimer.current = null;
    }, TOAST_MS);
  };
  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);
  const toggleSelected = (id: number) => {
    const current = selectedRef.current;
    if (current.includes(id)) {
      const next = current.filter(item => item !== id);
      selectedRef.current = next;
      setSelected(next);
      return;
    }
    if (current.length >= MAX_SELECTED_REPORTS) {
      showLimitToast();
      return;
    }
    const next = [...current, id];
    selectedRef.current = next;
    setSelected(next);
  };
  const startChat = (ids: number[]) => {
    if (!ids.length) return;
    rememberRecent(ids);
    onStartChat?.(ids);
  };
  const saveRecent = (next: RecentSession[]) => {
    // 채팅 화면으로 바로 넘어가며 이 페이지가 언마운트되므로 상태 갱신을 기다리지 않고 즉시 저장한다.
    try {
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // Private mode or full storage: keep the history for this session only.
    }
    setRecent(next);
  };
  const rememberRecent = (ids: number[]) => {
    const uniqueIds = Array.from(new Set(ids));
    if (!uniqueIds.length) return;
    const key = uniqueIds.join(",");
    saveRecent([{ key, ids: uniqueIds }, ...recent.filter(item => item.key !== key)].slice(0, RECENT_MAX));
  };
  const removeRecent = (key: string) => saveRecent(recent.filter(item => item.key !== key));
  const clearRecent = () => saveRecent([]);
  const recentEntries = useMemo<RecentChatEntry[]>(() => recent.map(session => {
    const reports = session.ids
      .map(id => reportData.find(report => report.id === id))
      .filter((report): report is (typeof reportData)[number] => !!report);
    if (!reports.length) return null;
    const first = reports[0];
    const extraCount = reports.length - 1;
    return {
      key: session.key,
      ids: reports.map(report => report.id),
      title: first.title,
      suffix: extraCount > 0 ? `외 ${extraCount}건` : "",
      titles: reports.map(report => report.title),
    };
  }).filter((entry): entry is RecentChatEntry => !!entry), [recent]);
  const pickRecent = (ids: number[]) => startChat(ids);
  return (
      <main className="report-main" ref={scrollRef}>
        <SelectionLimitToast open={limitToast} />
        <MainHeader view={view} showSearch={headerSearch} animate={searchMotion} query={query} onQueryChange={changeQuery} onSearch={runSearch} onHome={reset} onMap={() => { scrollRef.current?.scrollTo({ top: 0 }); setView("map"); }} />
        {view === "map" ? <section className="report-main-map" aria-label="유적 지도"><MapPageView onStartChat={startChat} /></section> : <AnimatePresence mode="wait">
          {loading ? <SearchSkeleton key="skeleton" /> : <motion.div key="content" initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={reducedMotion ? undefined : { opacity: 0 }} transition={contentFade}>
            <RecentReportsSide entries={recentEntries} onPick={pickRecent} onRemove={removeRecent} onClear={clearRecent} />
            <section className="report-main-hero" aria-label="조사보고서 검색">
              <h1>대화할 조사보고서를 선택하거나 찾아보세요</h1>
              <div ref={searchAnchorRef} className="report-main-search-anchor">
                <HeroSearch raised={headerSearch} animate={searchMotion} query={query} onQueryChange={changeQuery} onSearch={runSearch} />
              </div>
            </section>
            <div className="report-main-layout">
              <FacetedFilters filters={filters} onApply={setFilters} />
              <motion.section
                className="report-main-results"
                aria-label="보고서 검색 결과"
                initial={reducedMotion ? false : { opacity: 0, y: 28 }}
                animate={{ opacity: 1, y: 0 }}
                transition={reducedMotion ? { duration: 0 } : { duration: 0.48, ease: [0.33, 0, 0.2, 1], delay: 0.16 }}
              >
                <div className="report-main-selected-slot">
                  <SelectedReportsPanel
                    reports={selectedReports}
                    onRemove={id => setSelected(current => current.filter(item => item !== id))}
                    onFocus={setFocusReportId}
                  />
                </div>
                <div className="report-main-chat-slot">
                  <ChatStartBar count={selected.length} onStart={() => startChat(selected)} />
                </div>
                <AppliedFilters chips={appliedChips} onRemove={removeChip} onReset={resetFilters} />
                <div className="report-main-result-header">
                  <p aria-live="polite">총 <strong>{shownReports.length}</strong> 건</p>
                  <SortSelect value={sort} onChange={setSort} />
                </div>
                {shownReports.length ? (
                  <ReportList reports={shownReports} selected={selected} keyword={keyword} activeTerms={activeTerms} scrollRoot={scrollRef} focusId={focusReportId} onFocused={() => setFocusReportId(null)} onToggle={toggleSelected} />
                ) : (
                  <EmptyState
                    kind={keyword.trim() ? "not-found" : "no-match"}
                    query={keyword || appliedChips.map(chip => chip.value).join(" · ")}
                    onSuggestion={value => { setQuery(value); setKeyword(value); setFilters(emptyFilters()); }}
                    onResetFilters={resetFilters}
                  />
                )}
              </motion.section>
            </div>
          </motion.div>}
        </AnimatePresence>}
      </main>
  );
}
