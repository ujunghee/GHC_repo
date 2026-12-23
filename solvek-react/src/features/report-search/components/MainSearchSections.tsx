import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { appliedBarEase, appliedChipIn, appliedChipOut, chatBarIn, chatBarOut, collapseEase, enterRise, enterRiseItem, fadeEase, listCheckExit, listCheckIn, listCheckScaleIn, listCheckSlot, listCheckToggle, searchSlide, selectedChipIn, selectedChipInDelay, selectedChipOut, selectedPanelIn, selectedPanelOut, selectedTitleIn, skeletonEnter, toastIn, toastOut } from "../motionConfig";
import type { Report } from "../types";
import regionTreeData from "../region-tree.json";
import { fetchReportsWithGeo, filterReportsByRegionLabels, type V1Report } from "../v1Api";
import { GeoBounds, KakaoMap, KakaoMarker, loadKakaoMaps, type LatLngTuple } from "../kakaoMap";

export const MAX_SELECTED_REPORTS = 2;
export const searchAsset = (name: string) => `./image/report-search/${name}`;

// iOS 스타일 활동 표시기: 12개 막대가 순서대로 옅어지며 한 바퀴 돈다.
export function AppleSpinner({ label = "불러오는 중", size = 20 }: { label?: string; size?: number }) {
  return <span className="apple-spinner" role="status" aria-live="polite" aria-label={label} style={{ width: size, height: size }}>
    {Array.from({ length: 12 }, (_, index) => <i key={index} style={{ transform: `rotate(${index * 30}deg)`, animationDelay: `${-(12 - index) / 12}s` }} />)}
    <span className="blind">{label}</span>
  </span>;
}


function CollapsePanel({ open, id, className, children }: { open: boolean; id?: string; className: string; children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  return <AnimatePresence initial={false}>
    {open && <motion.div key={id ?? className} id={id} className={className} initial={reducedMotion ? false : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={reducedMotion ? undefined : { height: 0, opacity: 0 }} transition={reducedMotion ? { duration: 0 } : collapseEase}>{children}</motion.div>}
  </AnimatePresence>;
}

function FadePanel({ open, id, className, children }: { open: boolean; id?: string; className: string; children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  return <AnimatePresence initial={false}>
    {open && <motion.div key={id ?? className} id={id} className={className} initial={reducedMotion ? false : { opacity: 0, y: -6, scaleY: 0.96 }} animate={{ opacity: 1, y: 0, scaleY: 1 }} exit={reducedMotion ? undefined : { opacity: 0, y: -4, scaleY: 0.98 }} transition={reducedMotion ? { duration: 0 } : collapseEase}>{children}</motion.div>}
  </AnimatePresence>;
}

function BrandLogo({ onHome }: { onHome: () => void }) {
  const reducedMotion = useReducedMotion();
  const [showSuffix, setShowSuffix] = useState(!reducedMotion);

  useEffect(() => {
    if (reducedMotion) {
      setShowSuffix(false);
      return;
    }
    const id = window.setTimeout(() => setShowSuffix(false), 1600);
    return () => window.clearTimeout(id);
  }, [reducedMotion]);

  return <button className="report-main-logo" type="button" onClick={onHome} aria-label="geoAI 조사보고서 챗봇 홈">
    <img className="report-main-logo-mark" src="./image/robot-ani.gif" alt="" width={37} height={24} />
    <span className="report-main-logo-word">geoAI</span>
    <AnimatePresence initial={false}>
      {showSuffix && <motion.span key="logo-suffix" className="report-main-logo-suffix" initial={false} animate={{ opacity: 1, maxWidth: 160 }} exit={reducedMotion ? undefined : { opacity: 0, maxWidth: 0 }} transition={reducedMotion ? { duration: 0 } : { duration: 0.6, ease: [0.33, 0, 0.2, 1] }}> 조사보고서 챗봇</motion.span>}
    </AnimatePresence>
  </button>;
}

export function MainHeader({ view, showSearch, animate = true, query, onQueryChange, onSearch, onHome, onMap }: { view: "home" | "map"; showSearch: boolean; animate?: boolean; query: string; onQueryChange: (value: string) => void; onSearch: () => void; onHome: () => void; onMap: () => void }) {
  const reducedMotion = useReducedMotion();
  const searchVisible = showSearch && view === "home";
  const motionOn = animate && !reducedMotion;
  return <header className="report-main-header">
    <div className="report-main-header-navigation"><BrandLogo onHome={onHome} /><nav aria-label="주 메뉴"><button aria-current={view === "home" ? "page" : undefined} onClick={onHome}>홈</button><button aria-current={view === "map" ? "page" : undefined} onClick={onMap}>지도</button></nav></div>
    <AnimatePresence initial={false}>
      {searchVisible && <motion.form key="header-search" className="report-main-header-search" initial={motionOn ? { opacity: 0, y: 12 } : false} animate={{ opacity: 1, y: 0 }} exit={motionOn ? { opacity: 0, y: 10 } : undefined} transition={motionOn ? searchSlide : { duration: 0 }} role="search" aria-label="헤더 보고서 검색" onSubmit={event => { event.preventDefault(); onSearch(); }}>
      <label className="blind" htmlFor="header-report-search">조사보고서 검색어</label>
      <input id="header-report-search" type="search" value={query} onChange={event => onQueryChange(event.target.value)} placeholder={'“키워드 1”, “키워드 2”'} autoComplete="off" />
      <button type="submit" aria-label="검색"><img src={searchAsset("header-search.svg")} alt="" /></button>
      </motion.form>}
    </AnimatePresence>
  </header>;
}

export function HeroSearch({ raised, animate = true, query, onQueryChange, onSearch }: { raised: boolean; animate?: boolean; query: string; onQueryChange: (value: string) => void; onSearch: () => void }) {
  const reducedMotion = useReducedMotion();
  const motionOn = animate && !reducedMotion;
  const [borderSpin, setBorderSpin] = useState(!reducedMotion);
  // Opacity only — no y transform, so it slides under the sticky header without bouncing.
  return <motion.form
    className={borderSpin ? "report-main-search is-enter" : "report-main-search"}
    initial={false}
    animate={{ opacity: raised ? 0 : 1 }}
    transition={motionOn ? searchSlide : { duration: 0 }}
    style={{ pointerEvents: raised ? "none" : "auto" }}
    aria-hidden={raised}
    role="search"
    onAnimationEnd={event => {
      if (event.target === event.currentTarget && event.animationName === "report-search-border-spin") setBorderSpin(false);
    }}
    onSubmit={event => { event.preventDefault(); onSearch(); }}
  >
    <label className="blind" htmlFor="report-search">조사보고서 검색어</label>
    <input id="report-search" type="search" tabIndex={raised ? -1 : 0} value={query} onChange={event => onQueryChange(event.target.value)} placeholder={'“키워드 1”, “키워드 2”'} autoComplete="off" />
    <button type="submit" tabIndex={raised ? -1 : 0} aria-label="검색"><img src={searchAsset("search-gradient.svg")} alt="" /></button>
  </motion.form>;
}

export type Filters = { region: string[]; type: string[]; era: string[] };
export type AppliedChip = { key: keyof Filters; value: string };

// 본문(1280px 중앙 정렬)의 왼쪽 끝이 사이드 선(200px)에 닿기 시작하는 폭.
const RECENT_OVERLAP_QUERY = "(max-width: 1727px)";

export type RecentSessionView = {
  id: string;
  reports: Report[];
};

export function RecentReportsSide({
  sessions,
  onOpen,
  onRemove,
  onClear,
}: {
  sessions: RecentSessionView[];
  onOpen: (sessionId: string) => void;
  onRemove: (sessionId: string) => void;
  onClear: () => void;
}) {
  const reducedMotion = useReducedMotion();
  const [overlap, setOverlap] = useState(() => window.matchMedia(RECENT_OVERLAP_QUERY).matches);
  const [collapsed, setCollapsed] = useState(overlap);
  const [confirmClear, setConfirmClear] = useState(false);
  const [hoveredTooltip, setHoveredTooltip] = useState<{ titles: string[]; top: number } | null>(null);

  useEffect(() => {
    if (collapsed) setHoveredTooltip(null);
  }, [collapsed]);

  useEffect(() => {
    setHoveredTooltip(null);
  }, [sessions]);

  useEffect(() => {
    if (!confirmClear) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirmClear(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmClear]);

  useEffect(() => {
    const media = window.matchMedia(RECENT_OVERLAP_QUERY);
    const sync = () => {
      setOverlap(media.matches);
      setCollapsed(media.matches);
    };
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!overlap || collapsed) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest(".report-main-recent, .report-main-recent-tab, .report-map-permission")) return;
      setCollapsed(true);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCollapsed(true);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [overlap, collapsed]);

  if (!sessions.length) return null;
  const slide = reducedMotion ? { duration: 0 } : fadeEase;
  return <>
    <AnimatePresence>
      {collapsed && <motion.button
        key="recent-open"
        type="button"
        className="report-main-recent-tab"
        aria-label="최근 기록 펼치기"
        aria-expanded={false}
        aria-controls="report-main-recent"
        initial={reducedMotion ? false : { opacity: 0, x: -8 }}
        animate={{ opacity: 1, x: 0 }}
        exit={reducedMotion ? undefined : { opacity: 0, x: -8 }}
        transition={slide}
        onClick={() => setCollapsed(false)}
      >
        <img src={"./image/icon/generated/clock-icon.svg"} alt="" width={22} height={22} />
        <img src={"./image/icon/generated/chevron-right-slate-700.svg"} alt="" width={24} height={24} />
      </motion.button>}
    </AnimatePresence>
    <AnimatePresence>
      {!collapsed && <motion.aside
        key="recent-side"
        id="report-main-recent"
        className={`report-main-recent${overlap ? " is-overlay" : ""}`}
        aria-label="최근 기록"
        initial={reducedMotion ? false : { opacity: 0, x: -24 }}
        animate={{ opacity: 1, x: 0 }}
        exit={reducedMotion ? undefined : { opacity: 0, x: -24 }}
        transition={slide}
      >
        <div className="report-main-recent-head">
          <p className="report-main-recent-title body2-sb-16">최근 기록</p>
          <button type="button" className="report-main-recent-clear body3-m-14" onClick={() => setConfirmClear(true)}>전체삭제</button>
        </div>
        <ul
          className="report-main-recent-list"
          onScroll={() => setHoveredTooltip(null)}
          onMouseLeave={() => setHoveredTooltip(null)}
        >
          <AnimatePresence initial={false}>
            {sessions.map((session) => {
              const firstTitle = session.reports[0]?.title ?? "";
              const extraCount = session.reports.length - 1;
              const titles = session.reports.map((report) => report.title);
              return (
                <motion.li
                  key={session.id}
                  layout={!reducedMotion}
                  initial={reducedMotion ? false : { opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? undefined : { opacity: 0 }}
                  transition={reducedMotion ? { duration: 0 } : fadeEase}
                  onMouseEnter={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    const top = Math.min(rect.top + 4, window.innerHeight - 84);
                    setHoveredTooltip({ titles, top });
                  }}
                  onMouseLeave={() => setHoveredTooltip(null)}
                >
                  <button
                    type="button"
                    className="report-main-recent-name body3-r-14"
                    onClick={() => {
                      setHoveredTooltip(null);
                      onOpen(session.id);
                      if (overlap) setCollapsed(true);
                    }}
                  >
                    <span className="report-main-recent-name-text">{firstTitle}</span>
                    {extraCount > 0 ? (
                      <span className="report-main-recent-extra">외 {extraCount}건</span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    className="report-main-recent-remove"
                    aria-label={`${firstTitle}${extraCount > 0 ? ` 외 ${extraCount}건` : ""} 기록 삭제`}
                    onMouseEnter={() => setHoveredTooltip(null)}
                    onClick={() => onRemove(session.id)}
                  >
                    <img src={searchAsset("selected-remove.svg")} alt="" width={24} height={24} />
                  </button>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
        <button
          type="button"
          className="report-main-recent-edge"
          aria-label="최근 기록 접기"
          aria-expanded
          aria-controls="report-main-recent"
          onClick={() => setCollapsed(true)}
        />
      </motion.aside>}
    </AnimatePresence>
    {!collapsed && hoveredTooltip ? (
      <div
        className="report-main-recent-tooltip"
        role="tooltip"
        style={{ top: `${hoveredTooltip.top}px` }}
      >
        {hoveredTooltip.titles.map((title, index) => (
          <p key={`${title}-${index}`}>{title}</p>
        ))}
      </div>
    ) : null}
    <AnimatePresence>
      {confirmClear && (
        <motion.div
          key="recent-clear-confirm"
          className="report-map-permission"
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-recent-clear-title"
          initial={reducedMotion ? false : { opacity: 0, y: -12, x: "-50%" }}
          animate={{ opacity: 1, y: 0, x: "-50%" }}
          exit={reducedMotion ? undefined : { opacity: 0, y: -8, x: "-50%" }}
          transition={reducedMotion ? { duration: 0 } : fadeEase}
        >
          <p id="report-recent-clear-title" className="body2-m-16">최근 기록을 모두 삭제하시겠습니까?</p>
          <div className="report-map-permission-actions">
            <button type="button" className="report-map-permission-no body2-m-16" onClick={() => setConfirmClear(false)}>취소</button>
            <button type="button" className="report-map-permission-yes body2-m-16" onClick={() => { setConfirmClear(false); onClear(); }}>삭제</button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  </>;
}

export function SelectedReportsPanel({ reports, onRemove, onFocus }: { reports: Report[]; onRemove: (id: number) => void; onFocus?: (id: number) => void }) {
  const reducedMotion = useReducedMotion();
  return <AnimatePresence>
    {reports.length > 0 && <motion.aside
      key="selected-panel"
      className="report-main-selected"
      aria-label="선택한 보고서"
      initial={reducedMotion ? false : { opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reducedMotion ? undefined : { opacity: 0, y: 12, transition: selectedPanelOut }}
      transition={reducedMotion ? { duration: 0 } : selectedPanelIn}
    >
      <motion.p
        className="report-main-selected-title"
        initial={reducedMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reducedMotion ? { duration: 0 } : selectedTitleIn}
      >
        선택한 보고서 <strong>{reports.length}</strong> 건
      </motion.p>
      <ul className="report-main-selected-list">
        <AnimatePresence mode="popLayout">
          {reports.map((report, index) => <motion.li
            key={report.id}
            layout
            initial={reducedMotion ? false : { opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: 8, scale: 0.96, transition: selectedChipOut }}
            transition={reducedMotion ? { duration: 0 } : { ...selectedChipIn, delay: (reports.length <= 1 ? selectedChipInDelay : 0.04) + Math.min(index, 4) * 0.05, layout: { duration: 0.2 } }}
          >
            <div className="report-main-selected-item">
              <button type="button" className="report-main-selected-item-main" aria-label={`${report.title} 위치로 이동`} onClick={() => onFocus?.(report.id)}>
                <img src="./image/icon/generated/sticky-note-text.svg" alt="" width={18} height={18} />
                <span className="report-main-selected-item-title">{report.title}</span>
              </button>
              <button type="button" className="report-main-selected-item-remove" aria-label={`${report.title} 선택 해제`} onClick={() => onRemove(report.id)}>
                <i className="chips-close-icon" aria-hidden="true" />
              </button>
            </div>
          </motion.li>)}
        </AnimatePresence>
      </ul>
    </motion.aside>}
  </AnimatePresence>;
}

export function ChatStartBar({ count, onStart }: { count: number; onStart: () => void }) {
  const reducedMotion = useReducedMotion();
  return <AnimatePresence>
    {count > 0 && <motion.div
      key="chat-bar"
      className="report-main-chat-bar"
      initial={reducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reducedMotion ? undefined : { opacity: 0, transition: chatBarOut }}
      transition={reducedMotion ? { duration: 0 } : chatBarIn}
    >
      <motion.button
        className="blue-button-48"
        type="button"
        onClick={onStart}
        initial={reducedMotion ? false : { opacity: 0, y: 16, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reducedMotion ? undefined : { opacity: 0, y: 10, scale: 0.98, transition: chatBarOut }}
        transition={reducedMotion ? { duration: 0 } : chatBarIn}
      >
        {count} 건 채팅하기
      </motion.button>
    </motion.div>}
  </AnimatePresence>;
}

export function SelectionLimitToast({ open }: { open: boolean }) {
  const reducedMotion = useReducedMotion();
  return <AnimatePresence>
    {open && <motion.div
      key="selection-limit-toast"
      className="report-main-toast"
      role="status"
      aria-live="polite"
      initial={reducedMotion ? false : { opacity: 0, y: -28, x: "-50%" }}
      animate={{ opacity: 1, y: 0, x: "-50%" }}
      exit={reducedMotion ? undefined : { opacity: 0, y: -20, x: "-50%", transition: toastOut }}
      transition={reducedMotion ? { duration: 0 } : toastIn}
    >
      <img src="./image/icon/generated/toast-alert.svg" alt="" width={18} height={18} />
      <span>최대 2 건만 비교 가능해요</span>
    </motion.div>}
  </AnimatePresence>;
}

export function AppliedFilters({ chips, onRemove, onReset }: { chips: AppliedChip[]; onRemove: (chip: AppliedChip) => void; onReset: () => void }) {
  const reducedMotion = useReducedMotion();
  const prevKeys = useRef<string[]>([]);
  const [freshKey, setFreshKey] = useState<string | null>(null);
  const liveRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const keys = chips.map(chip => `${chip.key}-${chip.value}`);
    const addedChip = chips.find(chip => !prevKeys.current.includes(`${chip.key}-${chip.value}`));
    prevKeys.current = keys;
    if (!addedChip) return;
    const addedKey = `${addedChip.key}-${addedChip.value}`;
    setFreshKey(addedKey);
    if (liveRef.current) liveRef.current.textContent = `${addedChip.value} 필터 적용`;
    const timer = window.setTimeout(() => setFreshKey(null), 700);
    return () => window.clearTimeout(timer);
  }, [chips]);

  return <>
    <span ref={liveRef} className="blind" aria-live="polite" />
    <AnimatePresence initial={false}>
      {chips.length > 0 && <motion.div key="applied-wrap" className="report-main-applied-wrap" initial={reducedMotion ? false : { height: 0, opacity: 0, marginBottom: 0 }} animate={{ height: "auto", opacity: 1, marginBottom: 32 }} exit={reducedMotion ? undefined : { height: 0, opacity: 0, marginBottom: 0 }} transition={reducedMotion ? { duration: 0 } : appliedBarEase} style={{ overflow: "hidden" }}>
        <div className="report-main-applied" aria-label="적용된 검색 도우미">
          <div className="report-main-applied-list">
            <AnimatePresence initial={false} mode="popLayout">
              {chips.map(chip => {
                const key = `${chip.key}-${chip.value}`;
                return <motion.button key={key} type="button" layout className={freshKey === key ? "report-main-applied-chip is-fresh" : "report-main-applied-chip"} initial={reducedMotion ? false : { opacity: 0, y: -12, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reducedMotion ? undefined : { opacity: 0, y: -6, scale: 0.94, transition: appliedChipOut }} transition={reducedMotion ? { duration: 0 } : { ...appliedChipIn, layout: { duration: 0.2 } }} onClick={() => onRemove(chip)}>
                  <span>{chip.value}</span>
                  <i className="chips-close-icon" aria-hidden="true" />
                  <span className="blind">{chip.value} 삭제</span>
                </motion.button>;
              })}
            </AnimatePresence>
          </div>
          <motion.button type="button" className="report-main-applied-reset" initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={reducedMotion ? undefined : { opacity: 0 }} transition={reducedMotion ? { duration: 0 } : appliedChipOut} onClick={onReset}>초기화</motion.button>
        </div>
      </motion.div>}
    </AnimatePresence>
  </>;
}

export type SortOption = { value: string; label: string };

const SORT_OPTIONS: SortOption[] = [
  { value: "newest", label: "최신순" },
  { value: "oldest", label: "오래된 순" },
  { value: "title", label: "가나다순" },
];

export function SortSelect({ value, onChange, options = SORT_OPTIONS }: { value: string; onChange: (value: string) => void; options?: SortOption[] }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const label = options.find(option => option.value === value)?.label ?? options[0]?.label;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return <div ref={rootRef} className={open ? "report-main-sort is-open" : "report-main-sort"}>
    <button type="button" className="report-main-sort-trigger" aria-haspopup="listbox" aria-expanded={open} aria-label="보고서 정렬" onClick={() => setOpen(current => !current)}>
      <span>{label}</span>
      <img src={searchAsset("sort-chevron.svg")} alt="" />
    </button>
    {open && <ul className="report-main-sort-menu" role="listbox" aria-label="보고서 정렬">
      {options.map(option => {
        const selected = option.value === value;
        return <li key={option.value}>
          <button type="button" role="option" aria-selected={selected} className={selected ? "is-selected" : undefined} onClick={() => { onChange(option.value); setOpen(false); }}>
            <span>{option.label}</span>
            {selected ? <img src={searchAsset("sort-check.svg")} alt="" width={12} height={12} /> : null}
          </button>
        </li>;
      })}
    </ul>}
  </div>;
}

type FacetNode = { label: string; count: number; children?: FacetNode[] };
type RegionNode = FacetNode;
/** v1.0 /api/v1 search-config · reports/search facets 기준(유적 소분류 → 세부 유형). */
const typeTreeSource: FacetNode[] = [
  { label: "유물산포지", count: 0 },
  { label: "생활유적", count: 15 },
  { label: "무덤유적", count: 11 },
  { label: "산업생산유적", count: 7, children: [{ label: "토기가마", count: 1 }] },
  { label: "정치국방유적", count: 0 },
  { label: "교통통신유적", count: 0 },
  { label: "종교신앙유적", count: 0 },
  { label: "예술관련유적", count: 0 },
  { label: "위인선현유적", count: 0 },
  { label: "민속유적", count: 0 },
  { label: "기타", count: 0 },
];
/** v1.0 era_taxonomy 순서 + facets.era 건수. */
const eraTree: FacetNode[] = [
  { label: "구석기", count: 1 },
  { label: "신석기", count: 1 },
  { label: "청동기", count: 5 },
  { label: "철기", count: 1 },
  { label: "원삼국", count: 1 },
  { label: "삼한", count: 1 },
  { label: "삼국", count: 10 },
  { label: "가야", count: 2 },
  { label: "통일신라", count: 1 },
  { label: "중세이후", count: 1 },
  { label: "고려", count: 4 },
  { label: "조선", count: 13 },
  { label: "시대미상", count: 1 },
  { label: "역사시대미상", count: 1 },
];
const withTypeAll = (nodes: FacetNode[]): FacetNode[] => nodes.map(node => {
  if (!node.children?.length) return node;
  const kids = withTypeAll(node.children);
  const mapped = kids.reduce((sum, child) => sum + child.count, 0);
  const rest = Math.max(0, node.count - mapped);
  const extras = rest > 0 && !kids.some(child => child.label === "기타") ? [{ label: "기타", count: rest }] : [];
  return { ...node, children: [{ label: "전체", count: node.count }, ...kids, ...extras] };
});
const typeTree = withTypeAll(typeTreeSource);
/** v1.0 /api/v1 reports/search facets.region_tree (+ 루트·하위 전체 옵션). */
const regionTreeSource = regionTreeData as RegionNode[];
const regionTree: RegionNode[] = [
  { label: "전체", count: regionTreeSource.reduce((sum, node) => sum + node.count, 0) },
  ...regionTreeSource,
];
const DEFAULT_CENTER: [number, number] = [35.272, 128.406];
const regionCenters: Record<string, [number, number]> = {
  "경상남도": [35.4606, 128.2132],
  "함안군": [35.272, 128.406],
  "가야읍": [35.272, 128.406],
  "법수면": [35.253, 128.417],
  "거창군": [35.6867, 127.9095],
  "거창읍": [35.6867, 127.9095],
  "김해시": [35.234, 128.873],
  "주촌면": [35.234, 128.873],
  "양산시": [35.335, 129.037],
  "동면": [35.335, 129.037],
  "창원시 성산구": [35.2279, 128.6811],
  "천선동": [35.2279, 128.6811],
  "경기도": [37.413, 127.518],
  "가평군": [37.8315, 127.5095],
  "가평읍": [37.8315, 127.5095],
  "양평군": [37.4914, 127.4876],
  "용문면": [37.4914, 127.4876],
  "평택시": [36.992, 127.112],
  "포승읍": [36.992, 127.112],
  "현덕면": [36.992, 127.112],
  "화성시 만세구": [37.1995, 126.8312],
  "남양읍": [37.1995, 126.8312],
  "전남광주통합특별시": [35.1595, 126.8526],
  "광산구": [35.1395, 126.7936],
  "우산동": [35.1604, 126.8097],
  "나주시": [35.016, 126.7108],
  "금천면": [35.016, 126.7108],
  "무안군": [34.9904, 126.4817],
  "현경면": [34.9904, 126.4817],
  "순천시": [34.9506, 127.4872],
  "해룡면": [34.9506, 127.4872],
  "전북특별자치도": [35.717, 127.153],
  "김제시": [35.8036, 126.8808],
  "금구면": [35.8036, 126.8808],
  "용지면": [35.8036, 126.8808],
  "남원시": [35.4164, 127.3906],
  "대강면": [35.4164, 127.3906],
  "진안군": [35.7917, 127.4247],
  "마령면": [35.7917, 127.4247],
  "경상북도": [36.576, 128.505],
  "경주시": [35.8562, 129.2247],
  "안강읍": [35.8562, 129.2247],
  "구미시": [36.1195, 128.3446],
  "고아읍": [36.1195, 128.3446],
  "충청북도": [36.6357, 127.4914],
  "청주시 상당구": [36.5897, 127.5057],
  "가덕면": [36.5897, 127.5057],
  "청주시 청원구": [36.7185, 127.421],
  "북이면": [36.7185, 127.421],
  "강원특별자치도": [37.555, 128.209],
  "원주시": [37.3422, 127.9202],
  "호저면": [37.3422, 127.9202],
  "대구광역시": [35.8714, 128.6014],
  "북구": [35.8858, 128.5829],
  "노원동2가": [35.8858, 128.5829],
  "대전광역시": [36.3504, 127.3845],
  "대덕구": [36.3734, 127.4156],
  "신대동": [36.3734, 127.4156],
  "부산광역시": [35.1796, 129.0756],
  "강서구": [35.085, 128.836],
  "명지동": [35.085, 128.836],
  "서울특별시": [37.5665, 126.978],
  "광진구": [37.5385, 127.0823],
  "자양동": [37.5385, 127.0823],
  "세종특별자치시": [36.48, 127.289],
  "울산광역시": [35.5384, 129.3114],
  "울주군": [35.522, 129.242],
  "웅촌면": [35.522, 129.242],
  "인천광역시": [37.4563, 126.7052],
  "강화군": [37.7466, 126.487],
  "교동면": [37.7466, 126.487],
  "제주특별자치도": [33.4996, 126.5312],
  "서귀포시": [33.2541, 126.560],
  "서홍동": [33.2541, 126.560],
  "충청남도": [36.5184, 126.8],
  "태안군": [36.7456, 126.298],
  "태안읍": [36.7456, 126.298],
};
const nearbyPlaces: Array<{ label: string; lat: number; lng: number }> = [
  { label: "광주광역시 광산구", lat: 35.1395, lng: 126.7936 },
  { label: "광주광역시 광산구 우산동", lat: 35.1604, lng: 126.8097 },
  { label: "전라남도 나주시", lat: 35.016, lng: 126.7108 },
  { label: "전라남도 무안군", lat: 34.9904, lng: 126.4817 },
  { label: "전라남도 순천시", lat: 34.9506, lng: 127.4872 },
  { label: "전북특별자치도 전주시", lat: 35.8242, lng: 127.148 },
  { label: "경상북도 경주시", lat: 35.8562, lng: 129.2247 },
  { label: "경기도 수원시", lat: 37.2636, lng: 127.0286 },
  { label: "강원특별자치도 춘천시", lat: 37.8813, lng: 127.7298 },
  { label: "경상남도 함안군 가야읍", lat: 35.272, lng: 128.406 },
  { label: "경상남도 함안군 가야읍 우거리", lat: 35.253, lng: 128.417 },
  { label: "경상남도 김해시 대성동", lat: 35.234, lng: 128.873 },
  { label: "경상북도 고령군 지산동", lat: 35.726, lng: 128.262 },
  { label: "경상남도 창녕군", lat: 35.5445, lng: 128.4922 },
  { label: "경상남도 합천군", lat: 35.5665, lng: 128.1658 },
  { label: "경상남도 고성군", lat: 34.973, lng: 128.322 },
  { label: "경상남도 창원시", lat: 35.2279, lng: 128.6811 },
];

const compact = (value: string) => value.replace(/\s/g, "").toLowerCase();

function placeScore(query: string, label: string) {
  const keyword = compact(query);
  const target = compact(label);
  if (!keyword || !target.includes(keyword)) return 0;
  return 1000 - target.indexOf(keyword) * 10 - Math.abs(target.length - keyword.length);
}

export type AddressHit = { label: string; lat: number; lng: number; detail?: string };

export function rankPlaces(query: string) {
  return nearbyPlaces
    .map(place => ({ ...place, score: placeScore(query, place.label) }))
    .filter(place => place.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

export async function searchNearbyAddresses(query: string, signal: AbortSignal): Promise<AddressHit[]> {
  const params = new URLSearchParams({ format: "jsonv2", q: query, countrycodes: "kr", limit: "5", addressdetails: "1", "accept-language": "ko" });
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, { signal, headers: { "Accept-Language": "ko" } });
  if (!response.ok) return [];
  const data = (await response.json()) as Array<{ display_name?: string; lat?: string; lon?: string }>;
  const hits = data.flatMap(item => {
    if (!item.display_name || !item.lat || !item.lon) return [];
    const parts = item.display_name.split(",").map(part => part.trim()).filter(part => part && part !== "대한민국" && part !== "한국" && !/^\d{5}$/.test(part));
    const label = parts.slice(0, 3).reverse().join(" ");
    if (placeScore(query, label) <= 0 && !compact(item.display_name).includes(compact(query))) return [];
    return [{ label, lat: Number(item.lat), lng: Number(item.lon), detail: [...parts].reverse().join(" ") }];
  });
  const seen = new Set<string>();
  return hits
    .filter(hit => Number.isFinite(hit.lat) && Number.isFinite(hit.lng))
    .filter(hit => {
      const key = `${hit.label}-${hit.lat}-${hit.lng}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5);
}

function RegionMapPreview({ center, zoom, regionLabels, lockView = false }: { center: [number, number]; zoom: number; regionLabels: string[]; lockView?: boolean }) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<KakaoMap | null>(null);
  const markersRef = useRef<KakaoMarker[]>([]);
  const [mapReady, setMapReady] = useState(0);
  const [reports, setReports] = useState<V1Report[]>([]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || mapRef.current) return;
    let cancelled = false;
    loadKakaoMaps()
      .then(kakao => {
        const target = canvasRef.current;
        if (cancelled || !target || mapRef.current) return;
        mapRef.current = new KakaoMap(kakao, target, center, zoom);
        setMapReady(value => value + 1);
      })
      .catch(() => {
        // 미리보기는 지도를 못 불러와도 화면 레이아웃은 그대로 둔다.
      });
    return () => {
      cancelled = true;
      markersRef.current.forEach(marker => marker.remove());
      markersRef.current = [];
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // 지도는 한 번만 만들고, 아래 effect가 center/zoom/보고서 변화를 반영한다.
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchReportsWithGeo(controller.signal)
      .then(setReports)
      .catch(err => {
        if (err instanceof DOMException && err.name === "AbortError") return;
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      const visible = filterReportsByRegionLabels(reports, regionLabels);
      map.closePopup();
      markersRef.current.forEach(marker => marker.remove());
      markersRef.current = [];
      const points: LatLngTuple[] = [];
      visible.forEach(report => {
        const coord = report.rep_coord;
        if (!coord) return;
        const position: LatLngTuple = [coord.lat, coord.lng];
        points.push(position);
        const marker = map.addMarker(position, "", { className: "report-main-map-dot", xAnchor: 0.5, yAnchor: 0.5 });
        marker.bindPopup(buildPreviewPopup(report.title), { bubbleClass: "report-main-map-popup-bubble", offsetY: -10 });
        markersRef.current.push(marker);
      });
      if (lockView) {
        map.setView(center, zoom, { animate: false });
        return;
      }
      if (points.length > 1) {
        map.fitBounds(GeoBounds.fromPoints(points), { padding: [28, 28], maxZoom: Math.max(zoom, 12) });
        return;
      }
      if (points.length === 1) {
        map.setView(points[0], Math.max(zoom, 13), { animate: false });
        return;
      }
      map.setView(center, zoom, { animate: false });
    } catch {
      // 지도 준비 전후의 짧은 전환 중 생기는 오류는 무시한다.
    }
  }, [center, zoom, regionLabels, lockView, reports, mapReady]);

  return <div className="report-main-map-preview" aria-label="지역 지도"><div ref={canvasRef} className="report-main-map-canvas" /></div>;
}

function buildPreviewPopup(title: string) {
  const body = document.createElement("div");
  body.className = "report-main-map-popup-body";
  body.textContent = title;
  return body;
}

const cascadeLevels = (tree: FacetNode[], path: FacetNode[]) => {
  const levels = [tree];
  for (const node of path) {
    if (!node.children?.length) break;
    levels.push(node.children);
  }
  return levels;
};

const regionLevels = (path: RegionNode[]) => cascadeLevels(regionTree, path);

type FacetKey = "region" | "type" | "era";

const toggleValue = (list: string[], value: string) => list.includes(value) ? list.filter(item => item !== value) : [...list, value];
const leafLabel = (trail: FacetNode[], node: FacetNode) => node.label === "전체" ? trail[trail.length - 1]?.label ?? "" : node.label;
/** 지역 전체: 루트→전체, 하위→"부모 전체". 도는 부모명만(경상남도). */
const regionChipLabel = (trail: FacetNode[], node: FacetNode) => {
  if (node.label !== "전체") return node.label;
  const parent = trail[trail.length - 1];
  if (!parent) return "전체";
  // 도(1depth) 전체 → "경상남도" / 시·군 전체 → "함안군 전체"
  if (trail.length === 1) return parent.label;
  return `${parent.label} 전체`;
};
const copyFilters = (value: Filters): Filters => ({ region: [...value.region], type: [...value.type], era: [...value.era] });
const facetTriggerLabel = (selected: FacetNode | undefined, values: string[]) => {
  if (values.length > 1) return `${values.length}개 선택`;
  if (values.length === 1) return values[0];
  return selected?.label ?? "선택";
};

export function FacetedFilters({ filters, onApply }: { filters: Filters; onApply: (next: Filters) => void }) {
  const reducedMotion = useReducedMotion();
  const [pending, setPending] = useState<Filters>(() => copyFilters(filters));
  const [drafts, setDrafts] = useState({ region: "", type: "" });
  const [path, setPath] = useState<RegionNode[]>([]);
  const [typePath, setTypePath] = useState<FacetNode[]>([]);
  const [eraPath, setEraPath] = useState<FacetNode[]>([]);
  // Region / type / era open independently so all three can be used together.
  const [openLevel, setOpenLevel] = useState<Record<FacetKey, number | null>>({ region: null, type: null, era: null });
  const [addressOpen, setAddressOpen] = useState(false);
  const [addressLoading, setAddressLoading] = useState(false);
  const [addressHits, setAddressHits] = useState<AddressHit[]>([]);
  const [settledQuery, setSettledQuery] = useState("");
  const [pickedView, setPickedView] = useState<{ center: [number, number]; zoom: number } | null>(null);
  const asideRef = useRef<HTMLElement>(null);
  const listId = useId();
  const levels = regionLevels(path);
  const typeLevels = cascadeLevels(typeTree, typePath);
  const eraLevels = cascadeLevels(eraTree, eraPath);
  const addressQuery = drafts.region.trim();
  const showAddressPanel = addressOpen && addressHits.length > 0;
  const anyPickerOpen = openLevel.region !== null || openLevel.type !== null || openLevel.era !== null;
  const regionView = useMemo(() => {
    for (let index = path.length - 1; index >= 0; index -= 1) {
      const center = regionCenters[path[index].label];
      if (center) return { center, zoom: 13 };
    }
    return { center: DEFAULT_CENTER, zoom: 12 };
  }, [path]);
  const mapView = pickedView ?? regionView;
  const regionLabels = useMemo(() => path.map(node => node.label), [path]);

  const closeMenus = () => {
    setOpenLevel({ region: null, type: null, era: null });
    setAddressOpen(false);
    setAddressLoading(false);
  };

  const togglePicker = (facet: FacetKey, index: number) => {
    setAddressOpen(false);
    setAddressLoading(false);
    setOpenLevel(current => ({ ...current, [facet]: current[facet] === index ? null : index }));
  };

  const openPickerAt = (facet: FacetKey, index: number) => {
    setOpenLevel(current => ({ ...current, [facet]: index }));
  };

  const togglePending = (key: keyof Filters, value: string) => {
    if (!value) return;
    const next = { ...pending, [key]: toggleValue(pending[key], value) };
    setPending(next);
    onApply(copyFilters(next));
  };

  useEffect(() => {
    setPending(copyFilters(filters));
    if (!filters.region.length) {
      setPath([]);
      setDrafts(current => ({ ...current, region: "" }));
      setAddressOpen(false);
    }
    if (!filters.type.length) {
      setTypePath([]);
      setDrafts(current => ({ ...current, type: "" }));
    }
    if (!filters.era.length) setEraPath([]);
  }, [filters]);

  useEffect(() => {
    setPickedView(null);
  }, [path]);

  useEffect(() => {
    if (!addressQuery || addressQuery === settledQuery) {
      setAddressHits([]);
      setAddressOpen(false);
      setAddressLoading(false);
      return;
    }
    setOpenLevel(current => ({ ...current, region: null }));
    setAddressLoading(true);
    const localHits = rankPlaces(addressQuery);
    if (localHits.length) {
      setAddressHits(localHits);
      setAddressOpen(true);
      setAddressLoading(false);
    } else {
      setAddressHits([]);
      setAddressOpen(false);
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const remoteHits = await searchNearbyAddresses(addressQuery, controller.signal);
        setAddressLoading(false);
        if (!remoteHits.length) {
          if (!localHits.length) setAddressOpen(false);
          return;
        }
        setAddressHits(remoteHits);
        setAddressOpen(true);
        setOpenLevel(current => ({ ...current, region: null }));
      } catch {
        setAddressLoading(false);
      }
    }, 300);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [addressQuery, settledQuery]);

  useEffect(() => {
    if (!anyPickerOpen && !showAddressPanel) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!asideRef.current?.contains(event.target as Node)) closeMenus();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMenus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [anyPickerOpen, showAddressPanel]);

  const selectRegion = (index: number, node: RegionNode) => {
    if (node.count === 0) return;
    const next = path.slice(0, index);
    next.push(node);
    setPath(next);
    setDrafts(current => ({ ...current, region: "" }));
    setAddressOpen(false);
    if (node.children?.length) {
      openPickerAt("region", index + 1);
      return;
    }
    togglePending("region", regionChipLabel(next.slice(0, -1), node));
    openPickerAt("region", index);
  };

  const selectCascade = (key: "type" | "era", index: number, node: FacetNode) => {
    if (node.count === 0) return;
    const currentPath = key === "type" ? typePath : eraPath;
    const setCurrentPath = key === "type" ? setTypePath : setEraPath;
    const next = currentPath.slice(0, index);
    next.push(node);
    setCurrentPath(next);
    if (key === "type") setDrafts(current => ({ ...current, type: "" }));
    if (node.children?.length) {
      openPickerAt(key, index + 1);
      return;
    }
    const value = leafLabel(next.slice(0, -1), node);
    if (!value) return;
    togglePending(key, value);
    openPickerAt(key, index);
  };

  const facetContainer = reducedMotion
    ? undefined
    : { hidden: {}, show: { transition: { staggerChildren: 0.1, delayChildren: 0.14 } } };
  const facetItem = reducedMotion
    ? undefined
    : { hidden: { opacity: 0, y: 24 }, show: { opacity: 1, y: 0, transition: enterRise } };

  return <motion.aside
    ref={asideRef}
    className="report-main-facets"
    aria-label="검색 도우미"
    variants={facetContainer}
    initial={reducedMotion ? false : "hidden"}
    animate="show"
  >
    <motion.h2 variants={facetItem}>검색 도우미</motion.h2>
    <motion.section className="report-main-facet" variants={facetItem}>
      <h3>지역{pending.region.length ? <> <span className="report-main-facet-count">{pending.region.length}</span></> : null}</h3>
      <div className="report-main-region">
        <form className={showAddressPanel ? "report-main-filter-search is-open" : "report-main-filter-search"} onSubmit={event => { event.preventDefault(); const hit = addressHits[0]; if (hit) setPickedView({ center: [hit.lat, hit.lng], zoom: 15 }); setSettledQuery(addressQuery); if (addressQuery) togglePending("region", addressQuery); setAddressOpen(false); setAddressLoading(false); }}>
          <input aria-label="지역 입력" aria-expanded={showAddressPanel} aria-controls={`${listId}-address`} placeholder="지역 입력" value={drafts.region} autoComplete="off" onChange={event => { const value = event.target.value; setDrafts(current => ({ ...current, region: value })); setOpenLevel(current => ({ ...current, region: null })); if (!value.trim()) setSettledQuery(""); }} />
          <button type="submit" aria-label="지역 검색"><img src={searchAsset("filter-search.svg")} alt="" /></button>
          <FadePanel open={showAddressPanel} id={`${listId}-address`} className="report-main-address-panel">
            <ul className="report-main-address-list" role="listbox" aria-label="주소 검색 결과">{addressHits.map((item, itemIndex) => <li key={`${itemIndex}-${item.label}-${item.lat}`}><button type="button" role="option" onMouseDown={event => event.preventDefault()} onClick={() => { setDrafts(current => ({ ...current, region: item.label })); setSettledQuery(item.label); setPickedView({ center: [item.lat, item.lng], zoom: 15 }); togglePending("region", item.label); setAddressOpen(false); setAddressLoading(false); }}>{item.label}</button></li>)}</ul>
          </FadePanel>
        </form>
        <RegionMapPreview center={mapView.center} zoom={mapView.zoom} regionLabels={regionLabels} lockView={!!pickedView} />
        {levels.map((nodes, index) => {
          const selected = path[index];
          const open = openLevel.region === index;
          return <div key={index} className={open ? "report-main-picker is-open" : "report-main-picker"}>
            <button type="button" className="report-main-picker-trigger" aria-expanded={open} aria-controls={`${listId}-region-${index}`} onClick={() => togglePicker("region", index)}>
              <span className="report-main-picker-label">{index === 0 ? facetTriggerLabel(selected, pending.region) : selected?.label ?? "선택"}</span>
              <span className="report-main-picker-meta">{selected && <span className="report-main-count">{selected.count}</span>}<img src={searchAsset("select-chevron.svg")} alt="" /></span>
            </button>
            <CollapsePanel open={open} id={`${listId}-region-${index}`} className="report-main-picker-menu">
              <ul role="listbox" aria-label="지역 선택" aria-multiselectable="true">{nodes.map(node => {
                const value = regionChipLabel(path.slice(0, index), node);
                const isOn = !node.children?.length && !!value && pending.region.includes(value);
                return <li key={node.label}><button type="button" role="option" aria-selected={isOn} disabled={node.count === 0} onClick={() => selectRegion(index, node)}><span className="report-main-picker-label">{node.label}</span><span className="report-main-count">{node.count}</span></button></li>;
              })}</ul>
            </CollapsePanel>
          </div>;
        })}
      </div>
    </motion.section>
    {(["type", "era"] as const).map(key => {
      const label = key === "type" ? "유형" : "시대";
      const cascadePath = key === "type" ? typePath : eraPath;
      const cascadeLevelsForKey = key === "type" ? typeLevels : eraLevels;
      const selectedCount = pending[key].length;
      return <motion.section key={key} className="report-main-facet" variants={facetItem}>
        <h3>{label}{selectedCount ? <> <span className="report-main-facet-count">{selectedCount}</span></> : null}</h3>
        {key === "type" && <form className="report-main-filter-search" onSubmit={event => { event.preventDefault(); const value = drafts.type.trim(); if (value) togglePending("type", value); setOpenLevel(current => ({ ...current, type: null })); }}><input aria-label="유형 입력" placeholder="유형 입력" value={drafts.type} autoComplete="off" onChange={event => { setDrafts(current => ({ ...current, type: event.target.value })); setOpenLevel(current => ({ ...current, type: null })); }} /><button type="submit" aria-label="유형 검색"><img src={searchAsset("filter-search.svg")} alt="" /></button></form>}
        <div className="report-main-region">
          {cascadeLevelsForKey.map((nodes, index) => {
            const selected = cascadePath[index];
            const open = openLevel[key] === index;
            return <div key={`${key}-${index}`} className={open ? "report-main-picker is-open" : "report-main-picker"}>
              <button type="button" className="report-main-picker-trigger" aria-expanded={open} aria-controls={`${listId}-${key}-${index}`} onClick={() => togglePicker(key, index)}>
                <span className="report-main-picker-label">{index === 0 ? facetTriggerLabel(selected, pending[key]) : selected?.label ?? "선택"}</span>
                <span className="report-main-picker-meta">{selected && <span className="report-main-count">{selected.count}</span>}<img src={searchAsset("select-chevron.svg")} alt="" /></span>
              </button>
              <CollapsePanel open={open} id={`${listId}-${key}-${index}`} className="report-main-picker-menu">
                <ul role="listbox" aria-label={`${label} 선택`} aria-multiselectable="true">{nodes.map(node => {
                  const value = leafLabel(cascadePath.slice(0, index), node);
                  const isOn = !node.children?.length && !!value && pending[key].includes(value);
                  return <li key={node.label}><button type="button" role="option" aria-selected={isOn} disabled={node.count === 0} onClick={() => selectCascade(key, index, node)}><span className="report-main-picker-label">{node.label}</span><span className="report-main-count">{node.count}</span></button></li>;
                })}</ul>
              </CollapsePanel>
            </div>;
          })}
        </div>
      </motion.section>;
    })}
  </motion.aside>;
}

function highlightTokens(keyword: string, terms: string[] = []) {
  const tokens = [
    keyword.trim(),
    ...terms.map(term => term.replace(/ 전체$/, "").trim()),
  ].filter(token => token && token !== "전체");
  return [...new Set(tokens)];
}

export function highlight(text: string, keyword: string, terms: string[] = []) {
  const tokens = highlightTokens(keyword, terms);
  if (!tokens.length) return text;
  const pattern = tokens.map(token => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const parts = text.split(new RegExp(`(${pattern})`, "gi"));
  const lower = tokens.map(token => token.toLowerCase());
  return parts.map((part, index) => lower.includes(part.toLowerCase()) ? <mark key={index}>{part}</mark> : part);
}

const LIST_PAGE_INITIAL = 20;
const LIST_PAGE_MORE = 10;

function tagMatchesTerms(tag: string, terms: string[]) {
  if (!terms.length) return false;
  const hay = tag.toLowerCase();
  return terms.some(term => {
    const token = term.replace(/ 전체$/, "").trim().toLowerCase();
    if (!token || token === "전체") return false;
    return hay === token || hay.includes(token) || token.includes(hay);
  });
}

const MAP_LINK_LABEL = "지도 연동";
const LOCATION_ICON = "./image/icon/generated/location.svg";

export function ReportList({ reports, selected, keyword, activeTerms = [], onToggle, scrollRoot, focusId, onFocused }: { reports: Report[]; selected: number[]; keyword: string; activeTerms?: string[]; onToggle: (id: number) => void; scrollRoot?: RefObject<HTMLElement | null>; focusId?: number | null; onFocused?: () => void }) {
  const reducedMotion = useReducedMotion();
  const selecting = selected.length > 0;
  const motionOn = !reducedMotion;
  const [visibleCount, setVisibleCount] = useState(LIST_PAGE_INITIAL);
  const [loadingMore, setLoadingMore] = useState(false);
  const [geoIds, setGeoIds] = useState<Set<string>>(() => new Set());
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadingLock = useRef(false);
  const reportKey = reports.map(report => report.id).join(",");

  useEffect(() => {
    setVisibleCount(LIST_PAGE_INITIAL);
    setLoadingMore(false);
    loadingLock.current = false;
  }, [reportKey]);

  useEffect(() => {
    if (focusId == null) return;
    const index = reports.findIndex(report => report.id === focusId);
    if (index < 0) {
      onFocused?.();
      return;
    }
    if (index >= visibleCount) {
      setVisibleCount(index + 1);
      return;
    }

    let cancelled = false;
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (cancelled) return;
        const root = scrollRoot?.current;
        const row = document.querySelector<HTMLElement>(`[data-report-id="${focusId}"]`);
        if (!root || !row) {
          onFocused?.();
          return;
        }
        const headerOffset = 52;
        const nextTop = root.scrollTop + row.getBoundingClientRect().top - root.getBoundingClientRect().top - headerOffset;
        root.scrollTo({ top: Math.max(0, nextTop), behavior: reducedMotion ? "auto" : "smooth" });
        onFocused?.();
      });
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [focusId, visibleCount, reports, reducedMotion, onFocused, scrollRoot]);

  useEffect(() => {
    const controller = new AbortController();
    fetchReportsWithGeo(controller.signal)
      .then(items => setGeoIds(new Set(items.map(item => item.id))))
      .catch(error => {
        if (error instanceof DOMException && error.name === "AbortError") return;
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const root = scrollRoot?.current ?? null;
    const sentinel = sentinelRef.current;
    if (!sentinel || visibleCount >= reports.length) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries[0]?.isIntersecting || loadingLock.current || visibleCount >= reports.length) return;
      loadingLock.current = true;
      setLoadingMore(true);
      window.setTimeout(() => {
        setVisibleCount(current => Math.min(current + LIST_PAGE_MORE, reports.length));
        setLoadingMore(false);
        loadingLock.current = false;
      }, 550);
    }, { root, rootMargin: "120px 0px", threshold: 0 });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [scrollRoot, visibleCount, reports.length]);

  const visibleReports = reports.slice(0, visibleCount);
  const hasMore = visibleCount < reports.length;

  return <>
    <ul className="report-main-list">{visibleReports.map((report, index) => {
      const isSelected = selected.includes(report.id);
      const hasMapLink = geoIds.has(report.sourceId);
      const mapTagActive = hasMapLink && (tagMatchesTerms(MAP_LINK_LABEL, activeTerms) || (!!keyword.trim() && MAP_LINK_LABEL.includes(keyword.trim())));
      const entranceDelay = Math.min(index, 8) * 0.045;
      return <motion.li
        key={report.id}
        data-report-id={report.id}
        initial={reducedMotion ? false : { opacity: 0, y: 22 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reducedMotion ? { duration: 0 } : { ...enterRiseItem, delay: 0.2 + entranceDelay }}
      >
        <button className="report-main-row" type="button" aria-pressed={isSelected} onClick={() => onToggle(report.id)}>
          <span className="report-main-row-body">
            <span className="report-main-row-heading body2-sb-16">
              <span className="report-main-row-title">
                <AnimatePresence initial={false}>
                  {selecting && <motion.span key="check" className="report-main-row-check" initial={motionOn ? { width: 0 } : false} animate={{ width: 32 }} exit={motionOn ? { width: 0, transition: listCheckSlot } : undefined} transition={motionOn ? listCheckSlot : { duration: 0 }} aria-hidden="true">
                    <motion.span className="report-main-row-check-box" initial={motionOn ? { opacity: 0, scale: 0.55 } : false} animate={{ opacity: 1, scale: 1 }} exit={motionOn ? { opacity: 0, scale: 0.75, transition: listCheckExit } : undefined} transition={motionOn ? { opacity: listCheckIn, scale: listCheckScaleIn } : { duration: 0 }}>
<input className="checkbox-basic checkbox-basic-md" type="checkbox" checked={isSelected} readOnly tabIndex={-1} />
                    </motion.span>
                  </motion.span>}
                </AnimatePresence>
                <span>{highlight(report.title, keyword, activeTerms)}</span>
              </span>
              <time className="body3-r-14">{report.year}</time>
            </span>
            <span className="report-main-summary body3-r-14">{highlight(report.summary, keyword, activeTerms)}</span>
          </span>
          <span className="meta-tag-list">
            {hasMapLink && <span className={mapTagActive ? "meta-tag meta-tag--active meta-tag--map" : "meta-tag meta-tag--map"}>
              <img src={LOCATION_ICON} alt="" width={14} height={14} />
              <span>{highlight(MAP_LINK_LABEL, keyword, activeTerms)}</span>
            </span>}
            {report.tags.map(tag => {
              const active = tagMatchesTerms(tag, activeTerms) || (!!keyword.trim() && tag.toLowerCase().includes(keyword.trim().toLowerCase()));
              return <span className={active ? "meta-tag meta-tag--active" : "meta-tag"} key={tag}>{highlight(tag, keyword, activeTerms)}</span>;
            })}
          </span>
        </button>
      </motion.li>;
    })}</ul>
    {(hasMore || loadingMore) && <div className="report-main-list-more" ref={sentinelRef}>{loadingMore ? <AppleSpinner label="보고서 더 불러오는 중" size={16} /> : <span className="blind">스크롤하여 더 보기</span>}</div>}
  </>;
}

function SkeletonBlock({ className, delay = 0 }: { className: string; delay?: number }) {
  const reducedMotion = useReducedMotion();
  return <motion.div className={`skeleton-block ${className}`} initial={reducedMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={reducedMotion ? { duration: 0 } : { ...skeletonEnter, delay }} />;
}

export function SearchSkeleton() {
  const reducedMotion = useReducedMotion();
  const side = [0, 1, 2, 3, 4, 5, 6];
  const sideClass = ["skeleton-label", "skeleton-field", "skeleton-map", "skeleton-field", "skeleton-label", "skeleton-field", "skeleton-field"];
  return <motion.section className="report-main-skeleton" role="status" aria-label="조사보고서를 불러오는 중" aria-busy="true" initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={reducedMotion ? undefined : { opacity: 0 }} transition={reducedMotion ? { duration: 0 } : fadeEase}>
    <span className="blind">조사보고서를 불러오는 중입니다.</span>
    <div className="report-main-skeleton-hero" aria-hidden="true">
      <SkeletonBlock className="skeleton-heading" delay={0} />
      <SkeletonBlock className="skeleton-search" delay={0.06} />
    </div>
    <div className="report-main-layout" aria-hidden="true">
      <div className="skeleton-sidebar">{side.map(index => <SkeletonBlock key={index} className={sideClass[index]} delay={0.1 + index * 0.04} />)}</div>
      <div className="skeleton-results">
        <div className="skeleton-result-header">
          <SkeletonBlock className="skeleton-heading" delay={0.12} />
          <SkeletonBlock className="skeleton-sort" delay={0.16} />
        </div>
        {[0, 1, 2, 3].map(index => <SkeletonBlock key={index} className="skeleton-row" delay={0.18 + index * 0.07} />)}
      </div>
    </div>
  </motion.section>;
}
