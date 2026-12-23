import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { GeoBounds, KakaoMap, KakaoMarker, loadKakaoMaps } from "../kakaoMap";
import { MapMeasureOverlay } from "./MapMeasureOverlay";

import { reportData } from "../data";
import { reportDisplayNames } from "../reportDisplayNames";
import { fadeEase, listCheckExit, listCheckIn, listCheckScaleIn, listCheckSlot, listCheckToggle } from "../motionConfig";
import { fetchReportsWithGeo, type V1Report } from "../v1Api";
import { AppleSpinner, highlight, MAX_SELECTED_REPORTS, rankPlaces, searchAsset, searchNearbyAddresses, SelectionLimitToast, SortSelect, type AddressHit, type SortOption } from "./MainSearchSections";

const DEFAULT_CENTER: [number, number] = [37.5665, 126.978];
const DEFAULT_ZOOM = 12;
const NEARBY_KM = 80;
const WIDE_AREA_ZOOM = 8;
const REPORT_ICON = "./image/icon/default/report.svg";
const REPORT_ACTIVE_ICON = "./image/icon/default/report-active.svg";
const REPORT_NOTE_ICON = "./image/icon/generated/sticky-note-text.svg";
const LOCATION_PREF_KEY = "report-map-location-pref";
const TOAST_MS = 2400;
const ADDRESS_DEBOUNCE_MS = 200;
const SUGGESTION_MAX = 5;
const SUGGESTION_MIN_REPORTS = 3;
const LOCATE_MIN_MS = 400;
const LOCATE_TIMEOUT_MS = 4000;
const MAP_SORT_OPTIONS: SortOption[] = [
  { value: "relevance", label: "관련순" },
  { value: "newest", label: "최신순" },
  { value: "oldest", label: "오래된 순" },
  { value: "title", label: "가나다순" },
];

type MapType = "general" | "soft" | "satellite";
type MapTool = "radius" | "distance" | null;
type LocationPref = {
  allowed: boolean;
};

function readLocationPref(): LocationPref | null {
  try {
    const raw = window.sessionStorage.getItem(LOCATION_PREF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocationPref;
    if (typeof parsed?.allowed !== "boolean") return null;
    return { allowed: parsed.allowed };
  } catch {
    return null;
  }
}

function writeLocationPref(pref: LocationPref) {
  try {
    window.sessionStorage.setItem(LOCATION_PREF_KEY, JSON.stringify({ allowed: pref.allowed }));
  } catch {
    // Ignore quota / private mode failures; modal may show again next visit.
  }
}
type NearbyReport = {
  id: string;
  catalogId?: number;
  title: string;
  displayTitle: string;
  year?: string;
  publisher?: string | null;
  summary: string;
  tags: string[];
  address?: string | null;
  sido: string;
  sigungu: string;
  regionLabel: string;
  regionText: string;
  lat: number;
  lng: number;
  distanceKm: number;
};

function haversineKm(a: [number, number], b: [number, number]) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

const SIDO_GROUPS: Array<{ canonical: string; aliases: string[] }> = [
  { canonical: "서울특별시", aliases: ["서울특별시", "서울시", "서울"] },
  { canonical: "부산광역시", aliases: ["부산광역시", "부산시", "부산"] },
  { canonical: "대구광역시", aliases: ["대구광역시", "대구시", "대구"] },
  { canonical: "인천광역시", aliases: ["인천광역시", "인천시", "인천"] },
  { canonical: "광주광역시", aliases: ["광주광역시"] },
  { canonical: "대전광역시", aliases: ["대전광역시", "대전시", "대전"] },
  { canonical: "울산광역시", aliases: ["울산광역시", "울산시", "울산"] },
  { canonical: "세종특별자치시", aliases: ["세종특별자치시", "세종시", "세종"] },
  { canonical: "경기도", aliases: ["경기도", "경기"] },
  { canonical: "강원특별자치도", aliases: ["강원특별자치도", "강원도", "강원"] },
  { canonical: "충청북도", aliases: ["충청북도", "충북"] },
  { canonical: "충청남도", aliases: ["충청남도", "충남"] },
  { canonical: "전북특별자치도", aliases: ["전북특별자치도", "전라북도", "전북"] },
  { canonical: "전라남도", aliases: ["전라남도", "전남", "전남광주통합특별시"] },
  { canonical: "경상북도", aliases: ["경상북도", "경북"] },
  { canonical: "경상남도", aliases: ["경상남도", "경남"] },
  { canonical: "제주특별자치도", aliases: ["제주특별자치도", "제주도", "제주"] },
];

const METRO_SIDO_PATTERN = /(특별시|광역시|특별자치시)$/;
const DISTRICT_TOKEN_PATTERN = /^[가-힣]{1,6}[시군구]$/;

function canonicalSido(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return SIDO_GROUPS.find(group => group.aliases.includes(trimmed))?.canonical ?? "";
}

// 주소에서 시·도와 시·군·구만 뽑는다. 도로명·건물명 같은 나머지 단어로는 지역을 거르지 않는다.
function regionOf(address: string) {
  const parts = address.trim().split(/\s+/).filter(Boolean);
  let sido = parts[0] ? canonicalSido(parts[0]) : "";
  if (!sido && parts[0] === "광주" && parts[1] && /구$/.test(parts[1])) sido = "광주광역시";
  if (sido === "전라남도" && parts[0] === "광주광역시") sido = "광주광역시";
  const rest = sido ? parts.slice(1, 4) : parts.slice(0, 2);
  const district = rest.find(part => DISTRICT_TOKEN_PATTERN.test(part)) ?? "";
  if (sido === "전라남도" && parts[0] === "전남광주통합특별시" && /구$/.test(district)) sido = "광주광역시";
  return { sido, district, label: [sido, district].filter(Boolean).join(" ") };
}

type ReverseRegion = {
  sido: string;
  district: string;
  label: string;
};

async function reverseGeocodeRegion(coord: [number, number], signal?: AbortSignal): Promise<ReverseRegion | null> {
  const params = new URLSearchParams({
    format: "jsonv2",
    lat: String(coord[0]),
    lon: String(coord[1]),
    zoom: "14",
    addressdetails: "1",
    "accept-language": "ko",
  });
  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`, {
      signal,
      headers: { "Accept-Language": "ko" },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      display_name?: string;
      address?: Record<string, string | undefined>;
    };
    const addr = data.address;
    if (addr) {
      const rawProvince = addr.province ?? addr.state ?? "";
      const rawCity = addr.city ?? "";
      const sido = rawProvince
        ? canonicalSido(rawProvince) || rawProvince
        : canonicalSido(rawCity) || canonicalSido(addr.county ?? "");
      const districtCandidates = rawProvince
        ? [addr.city, addr.county, addr.municipality, addr.borough]
        : [addr.borough, addr.county, addr.city_district, addr.municipality];
      const district = districtCandidates.find(value => value && value !== rawCity && DISTRICT_TOKEN_PATTERN.test(value)) ?? "";
      const label = [sido, district].filter(Boolean).join(" ");
      if (label) return { sido, district, label };
    }
    if (data.display_name) {
      const reversed = data.display_name
        .split(",")
        .map(part => part.trim())
        .filter(part => part && part !== "대한민국" && part !== "한국" && !/^\d{5}$/.test(part))
        .reverse()
        .join(" ");
      const parsed = regionOf(reversed);
      if (parsed.label) return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function toRanked(items: V1Report[], center: [number, number]): NearbyReport[] {
  const catalogBySource = new Map(reportData.map(item => [item.sourceId, item]));
  const ranked = items
    .filter(item => item.rep_coord && Number.isFinite(item.rep_coord.lat) && Number.isFinite(item.rep_coord.lng))
    .map(item => {
      const coord = item.rep_coord!;
      const catalog = catalogBySource.get(item.id);
      const distanceKm = haversineKm(center, [coord.lat, coord.lng]);
      const fromAddr = item.address ? regionOf(item.address) : { sido: "", district: "", label: "" };
      const rawSido = fromAddr.sido || canonicalSido(item.region?.sido ?? "") || (item.region?.sido ?? "");
      const sigungu = fromAddr.district || (item.region?.sigungu?.trim().split(/\s+/).find(part => DISTRICT_TOKEN_PATTERN.test(part)) ?? "");
      const sido = (item.region?.sido === "전남광주통합특별시" || item.address?.startsWith("전남광주통합특별시")) && /구$/.test(sigungu)
        ? "광주광역시"
        : rawSido;
      const regionLabel = [sido, sigungu].filter(Boolean).join(" ");
      return {
        id: item.id,
        catalogId: catalog?.id,
        title: catalog?.title ?? item.title,
        displayTitle: reportDisplayNames[item.id] ?? catalog?.title ?? item.title,
        year: item.publication_year ? String(item.publication_year) : catalog?.year,
        publisher: item.publisher,
        summary: catalog?.summary ?? item.address ?? "해당 보고서에 대한 부가 설명",
        tags: catalog?.tags?.slice(0, 3) ?? (item.region_labels ?? []).slice(0, 3),
        address: item.address,
        sido,
        sigungu,
        regionLabel,
        regionText: [
          item.address,
          item.region_label,
          ...(item.region_labels ?? []),
          item.region?.sido,
          item.region?.sigungu,
          item.region?.eupmyeondong,
          ...(item.region?.ri ?? []),
        ].filter(Boolean).join(" "),
        lat: coord.lat,
        lng: coord.lng,
        distanceKm,
      };
    })
    .sort((a, b) => a.distanceKm - b.distanceKm);
  return ranked;
}

function sortReports(list: NearbyReport[], sort: string) {
  const year = (item: NearbyReport) => Number(item.year) || 0;
  const next = [...list];
  if (sort === "newest") next.sort((a, b) => year(b) - year(a));
  else if (sort === "oldest") next.sort((a, b) => year(a) - year(b));
  else if (sort === "title") next.sort((a, b) => a.displayTitle.localeCompare(b.displayTitle, "ko"));
  else next.sort((a, b) => a.distanceKm - b.distanceKm);
  return next;
}

function regionKeys(name: string) {
  const short = name.match(/^(.{2,}?)(특별자치시|특별자치도|광역시|특별시|시|군|도)$/)?.[1];
  return short ? [name, short] : [name];
}

function inRegion(report: NearbyReport, region: string) {
  const { sido, district } = regionOf(region);
  const hay = ` ${report.regionText.replace(/\s+/g, " ")} `;
  if (sido && report.sido && report.sido !== sido) return false;
  if (sido && !report.sido) {
    const aliases = SIDO_GROUPS.find(group => group.canonical === sido)?.aliases ?? [sido];
    if (!aliases.some(alias => hay.includes(alias))) return false;
  }
  if (district) {
    if (report.sigungu === district) return true;
    return regionKeys(district).some(key => new RegExp(`(^|[\\s·,(])${key}`).test(hay));
  }
  return Boolean(sido);
}

// 공백·괄호·가운뎃점·물결 같은 기호 차이와 무관하게 비교하기 위해 글자/숫자만 남긴다.
const norm = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function matchesReport(report: NearbyReport, rawQuery: string, includeAddress = true) {
  const compactQuery = norm(rawQuery);
  if (!compactQuery) return false;
  // 한 글자 검색은 "보고서"의 "서"처럼 흔한 글자가 거의 모든 보고서에 걸리므로 단어의 첫 글자만 비교한다.
  if (Array.from(compactQuery).length === 1) {
    const words = [report.displayTitle, report.title, ...(includeAddress ? [report.address ?? ""] : [])]
      .flatMap(field => field.toLowerCase().split(/[^\p{L}\p{N}]+/u));
    return words.some(word => word.startsWith(compactQuery));
  }
  const fields = [report.displayTitle, report.title, ...(includeAddress ? [report.address ?? ""] : [])].map(norm);
  if (fields.some(field => field.includes(compactQuery))) return true;
  const tokens = rawQuery.trim().split(/\s+/).map(norm).filter(Boolean);
  const hay = fields.join(" ");
  return tokens.every(token => hay.includes(token));
}

function highlightLoose(text: string, rawQuery: string) {
  const compactQuery = norm(rawQuery);
  if (!compactQuery) return text;
  const tokens = rawQuery.trim().split(/\s+/).map(norm).filter(Boolean).sort((a, b) => b.length - a.length);
  const gap = "[^\\p{L}\\p{N}]*";
  const wordStart = Array.from(compactQuery).length === 1 ? "(?<![\\p{L}\\p{N}])" : "";
  const pattern = [compactQuery, ...tokens].map(term => wordStart + [...term].join(gap)).join("|");
  const regex = new RegExp(pattern, "giu");
  const nodes: Array<string | JSX.Element> = [];
  let last = 0;
  for (const match of text.matchAll(regex)) {
    const start = match.index ?? 0;
    if (start > last) nodes.push(text.slice(last, start));
    nodes.push(<mark key={start}>{match[0]}</mark>);
    last = start + match[0].length;
  }
  if (!nodes.length) return text;
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function rankReportHits(list: NearbyReport[], rawQuery: string): NearbyReport[] {
  const compactQuery = norm(rawQuery);
  if (!compactQuery) return [];
  return list
    .map(report => {
      if (!matchesReport(report, rawQuery)) return null;
      const display = norm(report.displayTitle);
      const full = norm(report.title);
      let score = 100;
      if (display.startsWith(compactQuery)) score = 500;
      else if (display.includes(compactQuery)) score = 400;
      else if (full.startsWith(compactQuery)) score = 350;
      else if (full.includes(compactQuery)) score = 250;
      return { report, score };
    })
    .filter((entry): entry is { report: NearbyReport; score: number } => entry !== null)
    .sort((a, b) => b.score - a.score || a.report.distanceKm - b.report.distanceKm)
    .slice(0, 5)
    .map(entry => entry.report);
}

function createPopupContent(report: NearbyReport, selected: boolean, onToggle: () => void, onChat: () => void) {
  const root = document.createElement("div");
  root.className = "report-map-popup-body";
  const head = document.createElement("div");
  head.className = "report-map-popup-head";
  const titleRow = document.createElement("div");
  titleRow.className = "report-map-popup-title-row";
  const check = document.createElement("button");
  check.type = "button";
  check.className = `report-map-popup-check${selected ? " is-selected" : ""}`;
  check.setAttribute("role", "checkbox");
  check.setAttribute("aria-checked", String(selected));
  check.setAttribute("aria-label", `${report.displayTitle} 선택`);
  check.innerHTML = `<img class="report-map-popup-check-inactive" src="${searchAsset("list-check-inactive-m.svg")}" alt="" width="20" height="20" /><img class="report-map-popup-check-active" src="${searchAsset("list-check-active-m.svg")}" alt="" width="20" height="20" />`;
  check.addEventListener("click", event => {
    event.stopPropagation();
    onToggle();
  });
  const title = document.createElement("strong");
  title.className = "body3-m-14";
  title.textContent = report.title || report.displayTitle;
  titleRow.append(check, title);
  head.append(titleRow);
  const chat = document.createElement("button");
  chat.type = "button";
  chat.className = "report-map-popup-chat body3-m-14";
  chat.innerHTML = `<span>바로 채팅하기</span><img src="${searchAsset("arrow-right-sm.svg")}" alt="" width="24" height="24" />`;
  chat.addEventListener("click", event => {
    event.stopPropagation();
    onChat();
  });
  root.append(head, chat);
  return { root, check };
}

// 카드 본문을 누르면 해당 위치로 이동하고, 체크박스만 따로 눌러 선택한다.
function MapReportCard({ report, keyword, selected, active, motionOn, onToggle, onLocate }: { report: NearbyReport; keyword: string; selected: boolean; active: boolean; motionOn: boolean; onToggle: () => void; onLocate: () => void }) {
  return <div className={`report-map-card${selected ? " is-selected" : ""}${active ? " is-active" : ""}`}>
    <button type="button" className="report-map-card-check-btn" role="checkbox" aria-checked={selected} aria-label={`${report.displayTitle} 선택`} onClick={onToggle}>
      <motion.span
        className="report-map-card-check-box"
        whileTap={motionOn ? { scale: 0.86 } : undefined}
        animate={motionOn ? { scale: selected ? [1, 1.18, 0.94, 1] : 1 } : undefined}
        transition={motionOn ? { duration: 0.28, ease: [0.22, 1, 0.36, 1] } : { duration: 0 }}
      >
        <img src={searchAsset("list-check-inactive-m.svg")} alt="" width="20" height="20" />
        <motion.img
          src={searchAsset("list-check-active-m.svg")}
          alt=""
          width="20"
          height="20"
          initial={false}
          animate={{ opacity: selected ? 1 : 0, scale: selected ? 1 : 0.72 }}
          transition={motionOn ? listCheckToggle : { duration: 0 }}
        />
      </motion.span>
    </button>
    <button type="button" className="report-map-card-main" onClick={onLocate}>
      <span className="report-map-card-title body2-m-16">{highlightLoose(report.title || report.displayTitle, keyword)}</span>
      {(report.year || report.publisher) && <span className="report-map-card-meta body3-r-14">{[report.year, report.publisher].filter(Boolean).join(" · ")}</span>}
      {report.tags.length > 0 && <span className="report-map-card-tags">{report.tags.map(tag => <span className="report-map-card-tag body3-sb-14" key={tag}>{tag}</span>)}</span>}
    </button>
  </div>;
}

export function MapPageView({ onStartChat }: { onStartChat?: (ids: number[]) => void }) {
  const reducedMotion = useReducedMotion();
  const canvasRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<KakaoMap | null>(null);
  const markerByIdRef = useRef(new Map<string, KakaoMarker>());
  const popupCheckByIdRef = useRef(new Map<string, HTMLButtonElement>());
  const moveEndRef = useRef<(() => void) | null>(null);
  const startChatRef = useRef(onStartChat);
  startChatRef.current = onStartChat;
  const toggleReportRef = useRef<((report: NearbyReport, shouldFly?: boolean) => void) | null>(null);
  const toastTimer = useRef<number | null>(null);
  const userMarkerRef = useRef<KakaoMarker | null>(null);
  const loadAbortRef = useRef<AbortController | null>(null);

  const [panelOpen, setPanelOpen] = useState(true);
  const [query, setQuery] = useState("");
  const [mapType, setMapType] = useState<MapType>("general");
  const [activeTool, setActiveTool] = useState<MapTool>(null);
  const [askLocation, setAskLocation] = useState(() => !readLocationPref());
  const [loading, setLoading] = useState(() => !!readLocationPref());
  const [center, setCenter] = useState<[number, number]>(DEFAULT_CENTER);
  const [locationName, setLocationName] = useState("현재 위치 주변");
  const [reports, setReports] = useState<NearbyReport[]>([]);
  const [appliedQuery, setAppliedQuery] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [areaBounds, setAreaBounds] = useState<GeoBounds | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState("");
  const [mapMoved, setMapMoved] = useState(false);
  const [isWideZoom, setIsWideZoom] = useState(false);
  const userMoveRef = useRef(false);
  const ownRegionRef = useRef("");
  const ownLocationNameRef = useRef("현재 위치 주변");
  const hasUserLocationRef = useRef(false);
  const areaNameTokenRef = useRef(0);
  const areaAbortRef = useRef<AbortController | null>(null);
  const [areaSearching, setAreaSearching] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [activeReportId, setActiveReportId] = useState<string | null>(null);
  const focusReportInListRef = useRef<((id: string) => void) | null>(null);
  focusReportInListRef.current = (id: string) => {
    setActiveReportId(id);
    window.requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(`.report-map-list li[data-report-id="${CSS.escape(id)}"]`);
      row?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
    });
  };
  const [sort, setSort] = useState("relevance");
  const [limitToast, setLimitToast] = useState(false);
  const [locateTip, setLocateTip] = useState(false);
  const [addressHits, setAddressHits] = useState<AddressHit[]>([]);
  const [addressOpen, setAddressOpen] = useState(false);
  const [pickedAddress, setPickedAddress] = useState("");
  const [locating, setLocating] = useState(false);
  const [addressLoading, setAddressLoading] = useState(false);
  const addressCacheRef = useRef(new Map<string, AddressHit[]>());
  const locateTokenRef = useRef(0);

  useEffect(() => {
    const keyword = query.trim();
    if (!keyword || keyword === pickedAddress) {
      setAddressHits([]);
      return;
    }
    const cached = addressCacheRef.current.get(keyword);
    if (cached) {
      setAddressHits(cached);
      setAddressLoading(false);
      return;
    }
    const localHits = rankPlaces(keyword);
    setAddressHits(localHits);
    setAddressLoading(true);
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const remoteHits = await searchNearbyAddresses(keyword, controller.signal);
        if (remoteHits.length) {
          addressCacheRef.current.set(keyword, remoteHits);
          setAddressHits(remoteHits);
        }
      } catch {
        if (controller.signal.aborted) return;
        // Keep local suggestions when the geocoder is unavailable.
      }
      setAddressLoading(false);
    }, ADDRESS_DEBOUNCE_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, pickedAddress]);

  const keywordTrimmed = query.trim();
  const hasSearchQuery = keywordTrimmed.length > 0 && keywordTrimmed !== pickedAddress;
  const rankedReportHits = useMemo(
    () => (hasSearchQuery ? rankReportHits(reports, keywordTrimmed) : []),
    [hasSearchQuery, reports, keywordTrimmed],
  );
  // 드롭다운은 보고서·주소를 합쳐 최대 5개만 보여준다. 한쪽이 모자라면 남는 자리는 다른 쪽이 채운다.
  const { reportHits, addressOptions } = useMemo(() => {
    const reportCount = Math.min(rankedReportHits.length, Math.max(SUGGESTION_MIN_REPORTS, SUGGESTION_MAX - addressHits.length));
    const addressCount = Math.min(addressHits.length, SUGGESTION_MAX - Math.min(rankedReportHits.length, reportCount));
    return { reportHits: rankedReportHits.slice(0, reportCount), addressOptions: addressHits.slice(0, addressCount) };
  }, [rankedReportHits, addressHits]);
  const showSuggestions = addressOpen && hasSearchQuery && (reportHits.length > 0 || addressOptions.length > 0 || addressLoading);
  const optionCount = reportHits.length + addressOptions.length;
  const [activeOption, setActiveOption] = useState(-1);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    setActiveOption(-1);
  }, [keywordTrimmed, optionCount, addressOpen]);

  useEffect(() => {
    if (activeOption < 0) return;
    listRef.current?.querySelector<HTMLElement>(`#report-map-option-${activeOption}`)?.scrollIntoView({ block: "nearest" });
  }, [activeOption]);

  const pickOption = (index: number) => {
    if (index < reportHits.length) pickReport(reportHits[index]);
    else if (addressOptions[index - reportHits.length]) pickAddress(addressOptions[index - reportHits.length]);
  };

  const rerankFrom = (target: [number, number]) => {
    setReports(current =>
      current
        .map(item => ({ ...item, distanceKm: haversineKm(target, [item.lat, item.lng]) }))
        .sort((a, b) => a.distanceKm - b.distanceKm),
    );
  };

  // 지역 필터와 "이 지역 보고서 검색" 영역 필터는 동시에 걸지 않는다.
  const applyRegion = (label: string) => {
    setRegionFilter(label);
    setAreaBounds(null);
    setMapMoved(false);
  };

  const cancelAreaSearch = () => {
    ++areaNameTokenRef.current;
    areaAbortRef.current?.abort();
    areaAbortRef.current = null;
    setAreaSearching(false);
  };

  // 영역 검색의 데이터 조회 지점. 지금은 이미 받아 둔 전체 목록에서 걸러내지만,
  // 보고서가 많아지면 이 함수만 서버의 영역(bbox) 조회 API 호출로 바꾸면 로딩 UI는 그대로 쓸 수 있다.
  const fetchReportsInArea = async (bounds: GeoBounds, signal: AbortSignal) => {
    const items = await fetchReportsWithGeo(signal);
    return items.filter(item => item.rep_coord && bounds.contains([item.rep_coord.lat, item.rep_coord.lng]));
  };

  const searchThisArea = async () => {
    const map = mapRef.current;
    if (!map || areaSearching) return;
    const bounds = map.getBounds();
    const mid = map.getCenter();
    const zoom = map.getZoom();
    const target: [number, number] = [mid.lat, mid.lng];
    map.closePopup();

    areaAbortRef.current?.abort();
    const controller = new AbortController();
    areaAbortRef.current = controller;
    const nameToken = ++areaNameTokenRef.current;
    setAreaSearching(true);

    // 지역 이름 조회가 오래 걸려도 목록이 막히지 않도록 4초까지만 기다린다.
    const nameController = new AbortController();
    const nameTimer = window.setTimeout(() => nameController.abort(), 4000);
    controller.signal.addEventListener("abort", () => nameController.abort(), { once: true });
    try {
      const [areaItems, resolved] = await Promise.all([
        fetchReportsInArea(bounds, controller.signal),
        zoom <= WIDE_AREA_ZOOM ? Promise.resolve(null) : reverseGeocodeRegion(target, nameController.signal),
        new Promise<void>(resolve => window.setTimeout(resolve, LOCATE_MIN_MS)),
      ]);
      if (controller.signal.aborted || nameToken !== areaNameTokenRef.current) return;
      const nearest = toRanked(areaItems, target)[0];
      setRegionFilter("");
      setAppliedQuery("");
      setQuery("");
      setPickedAddress("");
      setAreaBounds(bounds);
      setMapMoved(false);
      rerankFrom(target);
      setLocationName(zoom <= WIDE_AREA_ZOOM ? "대한민국" : resolved?.label || nearest?.regionLabel || "지도 영역");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      // 조회에 실패하면 버튼을 그대로 두어 다시 누를 수 있게 한다.
    } finally {
      window.clearTimeout(nameTimer);
      if (areaAbortRef.current === controller) {
        areaAbortRef.current = null;
        setAreaSearching(false);
      }
    }
  };

  const pickAddress = (hit: AddressHit) => {
    cancelAreaSearch();
    setAskLocation(false);
    setLoading(false);
    setPickedAddress(hit.label);
    setQuery(hit.label);
    setAddressOpen(false);
    setAppliedQuery("");
    const region = regionOf(hit.detail && hit.detail !== hit.label ? hit.detail : hit.label);
    applyRegion(region.label);
    mapRef.current?.closePopup();
    setLocationName(region.label || hit.label);
    rerankFrom([hit.lat, hit.lng]);
    const token = ++locateTokenRef.current;
    setLocating(true);
    window.setTimeout(() => {
      if (token !== locateTokenRef.current) return;
      moveMap([hit.lat, hit.lng], DEFAULT_ZOOM, token, () => setLocating(false));
    }, LOCATE_MIN_MS);
  };

  const waitForMarker = (id: string, token: number) => new Promise<KakaoMarker | null>(resolve => {
    const startedAt = performance.now();
    const check = () => {
      if (token !== locateTokenRef.current) return resolve(null);
      const marker = markerByIdRef.current.get(id);
      const img = marker?.getElement()?.querySelector("img");
      const ready = !!marker && !!img && img.complete && img.naturalWidth > 0;
      const elapsed = performance.now() - startedAt;
      if ((ready && elapsed >= LOCATE_MIN_MS) || elapsed > LOCATE_TIMEOUT_MS) return resolve(marker ?? null);
      window.requestAnimationFrame(check);
    };
    check();
  });

  // 카카오맵은 이동이 끝나면(idle) 타일 로딩도 끝난 뒤에 알려주므로 별도 타일 대기가 필요 없다.
  const whenTilesReady = (token: number, done: () => void) => {
    if (token === locateTokenRef.current) done();
  };

  const moveMap = (target: [number, number], zoom: number, token: number, onArrive: () => void) => {
    const map = mapRef.current;
    if (!map) return;
    map.off("moveend", moveEndRef.current ?? undefined);
    userMoveRef.current = false;
    const arrive = () => whenTilesReady(token, onArrive);
    moveEndRef.current = arrive;
    const dist = map.getCenter().distanceTo(target);
    if (!reducedMotion && (dist > 50 || map.getZoom() !== zoom)) {
      map.once("moveend", arrive);
      map.flyTo(target, zoom, { duration: 0.7 });
    } else {
      map.setView(target, zoom, { animate: false });
      arrive();
    }
  };

  const flyToReport = async (report: NearbyReport, keepZoom = false) => {
    const map = mapRef.current;
    if (!map) return;
    const token = ++locateTokenRef.current;
    map.closePopup();
    setLocating(true);
    const marker = await waitForMarker(report.id, token);
    if (token !== locateTokenRef.current) return;
    const targetZoom = keepZoom ? map.getZoom() : Math.max(map.getZoom(), DEFAULT_ZOOM);
    moveMap([report.lat, report.lng], targetZoom, token, () => {
      setLocating(false);
      if (!marker) return;
      marker.openPopup();
      const pin = marker.getElement()?.querySelector(".report-map-marker-pin");
      if (pin && !reducedMotion) {
        pin.classList.remove("is-popping");
        void (pin as HTMLElement).offsetWidth;
        pin.classList.add("is-popping");
      }
    });
  };

  const pickReport = (report: NearbyReport) => {
    cancelAreaSearch();
    setAskLocation(false);
    setLoading(false);
    setPickedAddress(report.displayTitle);
    setQuery(report.displayTitle);
    setAddressOpen(false);
    setAppliedQuery("");
    applyRegion(report.regionLabel);
    setLocationName(report.regionLabel || report.displayTitle);
    rerankFrom([report.lat, report.lng]);
    flyToReport(report);
  };

  const shown = useMemo(() => {
    let list = regionFilter ? reports.filter(item => inRegion(item, regionFilter)) : reports;
    if (areaBounds) list = list.filter(item => areaBounds.contains([item.lat, item.lng]));
    if (appliedQuery.trim()) list = list.filter(item => matchesReport(item, appliedQuery));
    return sortReports(list, sort);
  }, [reports, appliedQuery, regionFilter, areaBounds, sort]);

  // 검색어로 찾은 보고서가 모두 한눈에 보이도록 지도를 맞춘다.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !appliedQuery.trim() || !shown.length) return;
    const bounds = GeoBounds.fromPoints(shown.map(item => [item.lat, item.lng] as [number, number]));
    userMoveRef.current = false;
    if (reducedMotion) map.fitBounds(bounds, { padding: [64, 64], maxZoom: DEFAULT_ZOOM, animate: false });
    else map.flyToBounds(bounds, { padding: [64, 64], maxZoom: DEFAULT_ZOOM, duration: 0.7 });
  }, [appliedQuery]);

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  const showLimitToast = () => {
    setLimitToast(true);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => {
      setLimitToast(false);
      toastTimer.current = null;
    }, TOAST_MS);
  };

  const startChat = (ids: string[]) => {
    const catalogIds = ids
      .map(id => reports.find(report => report.id === id)?.catalogId)
      .filter((id): id is number => typeof id === "number");
    if (catalogIds.length) startChatRef.current?.(catalogIds);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mapRef.current) return;
    let cancelled = false;
    let teardown: (() => void) | null = null;
    loadKakaoMaps()
      .then(kakao => {
        const target = canvasRef.current;
        if (cancelled || !target || mapRef.current) return;
        const map = new KakaoMap(kakao, target, DEFAULT_CENTER, DEFAULT_ZOOM);
        mapRef.current = map;
        // 사용자가 직접 끌거나 확대·축소한 이동만 "이 지역 보고서 검색" 버튼을 띄운다. 코드로 옮긴 이동(flyTo 등)은 제외한다.
        const markUserMove = () => { userMoveRef.current = true; };
        const markPinch = (event: TouchEvent) => { if (event.touches.length > 1) markUserMove(); };
        const container = map.getContainer();
        map.on("dragstart", markUserMove);
        container.addEventListener("wheel", markUserMove, { passive: true });
        container.addEventListener("dblclick", markUserMove);
        container.addEventListener("touchstart", markPinch, { passive: true });
        map.on("zoomend", () => {
          setIsWideZoom(map.getZoom() <= WIDE_AREA_ZOOM);
        });
        map.on("moveend", () => {
          setIsWideZoom(map.getZoom() <= WIDE_AREA_ZOOM);
          if (!userMoveRef.current) return;
          userMoveRef.current = false;
          setMapMoved(true);
        });
        const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => map.invalidateSize());
        observer?.observe(target);
        setMapReady(true);
        restoreLocation();
        teardown = () => {
          observer?.disconnect();
          container.removeEventListener("wheel", markUserMove);
          container.removeEventListener("dblclick", markUserMove);
          container.removeEventListener("touchstart", markPinch);
          loadAbortRef.current?.abort();
          loadAbortRef.current = null;
          map.remove();
          mapRef.current = null;
          userMarkerRef.current = null;
          markerByIdRef.current.clear();
        };
      })
      .catch(error => {
        if (cancelled) return;
        setMapError(error instanceof Error ? error.message : "지도를 불러오지 못했어요.");
      });
    return () => {
      cancelled = true;
      teardown?.();
    };
  }, []);

  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    mapRef.current.setMapType(mapType);
  }, [mapType, mapReady]);

  const applyUserMarker = (next: [number, number]) => {
    const map = mapRef.current;
    if (!map) return;
    if (userMarkerRef.current) {
      userMarkerRef.current.setLatLng(next);
      return;
    }
    userMarkerRef.current = map.addMarker(next, "", {
      className: "report-map-user-marker",
      xAnchor: 0.5,
      yAnchor: 0.5,
    });
  };

  const syncMarkers = (list: NearbyReport[]) => {
    const map = mapRef.current;
    if (!map) return;
    const nextIds = new Set(list.map(report => report.id));
    markerByIdRef.current.forEach((marker, id) => {
      if (!nextIds.has(id)) {
        marker.remove();
        markerByIdRef.current.delete(id);
        popupCheckByIdRef.current.delete(id);
      }
    });
    list.forEach(report => {
      if (markerByIdRef.current.has(report.id)) return;
      const marker = map.addMarker([report.lat, report.lng], `<span class="report-map-marker-pin"><img class="report-map-marker-default" src="${REPORT_ICON}" alt="" width="32" height="40" /><img class="report-map-marker-active" src="${REPORT_ACTIVE_ICON}" alt="" width="32" height="40" /></span>`, {
        className: "report-map-marker",
        xAnchor: 0.5,
        yAnchor: 0.875,
      });
      marker.getElement().addEventListener("click", () => {
        focusReportInListRef.current?.(report.id);
        const pin = marker.getElement().querySelector(".report-map-marker-pin");
        if (!pin || reducedMotion) return;
        pin.classList.remove("is-popping");
        void (pin as HTMLElement).offsetWidth;
        pin.classList.add("is-popping");
      });
      const popup = createPopupContent(
        report,
        selected.includes(report.id),
        () => toggleReportRef.current?.(report, false),
        () => {
          const catalogId = report.catalogId;
          if (typeof catalogId === "number") startChatRef.current?.([catalogId]);
        },
      );
      marker.bindPopup(popup.root);
      popupCheckByIdRef.current.set(report.id, popup.check);
      // 마커를 더블클릭하면 지도 기본 더블클릭 줌 대신 해당 보고서 위치로 이동한다.
      marker.getElement().addEventListener("dblclick", event => {
        event.stopPropagation();
        void flyToReport(report);
      });
      markerByIdRef.current.set(report.id, marker);
    });
  };

  // 지도에 표시되는 보고서 마커도 현재 활성 지역·검색 결과(shown)에만 맞춘다.
  useEffect(() => {
    if (!mapReady) return;
    if (askLocation || loading) {
      syncMarkers([]);
      return;
    }
    syncMarkers(shown);
    markerByIdRef.current.forEach((marker, id) => {
      const isSelected = selected.includes(id);
      marker.setSelected(isSelected);
      const check = popupCheckByIdRef.current.get(id);
      if (check) {
        check.classList.toggle("is-selected", isSelected);
        check.setAttribute("aria-checked", String(isSelected));
      }
    });
  }, [shown, askLocation, loading, selected, mapReady]);

  const loadNearby = (nextCenter: [number, number], labelFallback: string, focusOwnRegion = false) => {
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    setLoading(true);
    setCenter(nextCenter);
    if (focusOwnRegion) {
      hasUserLocationRef.current = true;
      applyUserMarker(nextCenter);
    }
    userMoveRef.current = false;
    mapRef.current?.setView(nextCenter, DEFAULT_ZOOM, { animate: !reducedMotion });

    Promise.all([
      fetchReportsWithGeo(controller.signal),
      focusOwnRegion ? reverseGeocodeRegion(nextCenter, controller.signal) : Promise.resolve(null),
    ])
      .then(([items, geoRegion]) => {
        if (controller.signal.aborted) return;
        const list = toRanked(items, nextCenter);
        setReports(list);
        let ownRegion = "";
        let displayLabel = labelFallback;
        if (focusOwnRegion) {
          const exactLabel = geoRegion?.label ?? "";
          displayLabel = exactLabel || list[0]?.regionLabel || labelFallback;
          // 실제 현재 위치(역지오코딩 시·군·구)를 우선하고, 특별시·광역시 내 해당 구에 보고서가 없을 때만 같은 시 전체로 넓힌다.
          if (exactLabel && list.some(item => inRegion(item, exactLabel))) {
            ownRegion = exactLabel;
          } else if (geoRegion?.sido && METRO_SIDO_PATTERN.test(geoRegion.sido) && list.some(item => inRegion(item, geoRegion.sido))) {
            ownRegion = geoRegion.sido;
          } else {
            ownRegion = exactLabel || (list[0]?.regionLabel ?? "");
          }
        }
        ownRegionRef.current = ownRegion;
        ownLocationNameRef.current = displayLabel;
        cancelAreaSearch();
        setLocationName(displayLabel);
        applyRegion(ownRegion);
        const regionList = ownRegion ? list.filter(item => inRegion(item, ownRegion)) : list;
        const map = mapRef.current;
        if (!map) return;
        const bounds = map.getBounds();
        if (regionList.length && !regionList.some(item => bounds.contains([item.lat, item.lng]))) {
          const closest = regionList.filter(item => item.distanceKm <= NEARBY_KM).slice(0, 5);
          const targets = closest.length ? closest : regionList.slice(0, 3);
          userMoveRef.current = false;
          map.fitBounds(GeoBounds.fromPoints([nextCenter, ...targets.map(item => [item.lat, item.lng] as [number, number])]), {
            padding: [48, 48],
            maxZoom: DEFAULT_ZOOM,
          });
        }
      })
      .catch(error => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setReports([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
  };

  const useDefaultLocation = (label = "전체 지역") => {
    writeLocationPref({ allowed: false });
    loadNearby(DEFAULT_CENTER, label, false);
  };

  const fallbackToIpLocation = (persistDecision: boolean) => {
    fetch("https://ipwho.is/")
      .then(response => (response.ok ? response.json() : null))
      .then((data: { success?: boolean; latitude?: number; longitude?: number } | null) => {
        const next: [number, number] =
          data?.success && typeof data.latitude === "number" && typeof data.longitude === "number"
            ? [data.latitude, data.longitude]
            : DEFAULT_CENTER;
        if (persistDecision) writeLocationPref({ allowed: true });
        loadNearby(next, "현재 위치 주변", true);
      })
      .catch(() => {
        if (persistDecision) writeLocationPref({ allowed: true });
        loadNearby(DEFAULT_CENTER, "현재 위치 주변", true);
      });
  };

  const useCurrentLocation = (persistDecision: boolean) => {
    setAskLocation(false);
    setLoading(true);
    // HTTP + 사설 IP(예: 192.168.x.x)에서는 브라우저가 geolocation을 강제 차단하므로 IP 위치로 대체한다.
    if (!window.isSecureContext || !navigator.geolocation) {
      fallbackToIpLocation(persistDecision);
      return;
    }
    const onLocated = (position: GeolocationPosition) => {
      const next: [number, number] = [position.coords.latitude, position.coords.longitude];
      if (persistDecision) writeLocationPref({ allowed: true });
      loadNearby(next, "현재 위치 주변", true);
    };
    navigator.geolocation.getCurrentPosition(
      onLocated,
      error => {
        if (error.code === error.PERMISSION_DENIED) {
          useDefaultLocation();
          return;
        }
        // 데스크톱에서 고정밀(GPS) 요청이 시간 초과될 때는 네트워크/Wi-Fi 위치로 한 번 더 시도한다.
        navigator.geolocation.getCurrentPosition(
          onLocated,
          () => fallbackToIpLocation(persistDecision),
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 },
        );
      },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 60000 },
    );
  };

  function restoreLocation() {
    const pref = readLocationPref();
    if (!pref) {
      const controller = new AbortController();
      loadAbortRef.current = controller;
      fetchReportsWithGeo(controller.signal)
        .then(items => {
          if (controller.signal.aborted) return;
          setReports(toRanked(items, DEFAULT_CENTER));
        })
        .catch(() => {});
      return;
    }
    setAskLocation(false);
    if (pref.allowed) {
      useCurrentLocation(false);
      return;
    }
    loadNearby(DEFAULT_CENTER, "전체 지역", false);
  }

  const acceptLocation = () => useCurrentLocation(true);

  const denyLocation = () => {
    setAskLocation(false);
    useDefaultLocation();
  };

  const goToUser = () => {
    if (!hasUserLocationRef.current) {
      useCurrentLocation(true);
      return;
    }
    cancelAreaSearch();
    setAppliedQuery("");
    setQuery("");
    setPickedAddress("");
    applyRegion(ownRegionRef.current);
    setLocationName(ownLocationNameRef.current);
    rerankFrom(center);
    userMoveRef.current = false;
    mapRef.current?.setView(center, Math.max(mapRef.current.getZoom(), DEFAULT_ZOOM), { animate: !reducedMotion });
    applyUserMarker(center);
  };

  const toggleReport = (report: NearbyReport, shouldFly = true) => {
    if (selected.includes(report.id)) {
      setSelected(current => current.filter(id => id !== report.id));
      return;
    }
    if (selected.length >= MAX_SELECTED_REPORTS) {
      showLimitToast();
      return;
    }
    setSelected(current => [...current, report.id]);
    if (shouldFly) void flyToReport(report, true);
  };
  toggleReportRef.current = toggleReport;

  return (
    <div className={`report-map-page${panelOpen ? "" : " is-panel-collapsed"}`}>
      <aside className="report-map-side" aria-label="주변 보고서">
        <div className="report-map-search-wrap">
          <form
            className="report-map-search"
            role="search"
            onSubmit={event => {
              event.preventDefault();
              const keyword = query.trim();
              if (!keyword || keyword === pickedAddress) return;
              // Enter는 입력한 글자와 관련된 보고서를 리스트에 보여준다. 관련 보고서가 하나도 없을 때만 첫 주소로 이동한다.
              const matched = reports.filter(report => matchesReport(report, keyword));
              if (!matched.length && addressHits[0]) {
                pickAddress(addressHits[0]);
                return;
              }
              setAppliedQuery(keyword);
              applyRegion("");
              setLocationName(matched.length === 1 ? (matched[0].regionLabel || "대한민국") : "대한민국");
              setAddressOpen(false);
              mapRef.current?.closePopup();
            }}
          >
            <label className="blind" htmlFor="report-map-search">보고서 또는 주소 찾기</label>
            <input
              id="report-map-search"
              className="body3-m-14"
              type="search"
              value={query}
              onChange={event => {
                setPickedAddress("");
                setQuery(event.target.value);
                setAddressOpen(true);
                if (!event.target.value.trim()) {
                  cancelAreaSearch();
                  setAppliedQuery("");
                  applyRegion(ownRegionRef.current);
                  setLocationName(ownLocationNameRef.current);
                }
              }}
              onFocus={() => setAddressOpen(true)}
              onBlur={() => setAddressOpen(false)}
              onKeyDown={event => {
                if (event.key === "Escape") {
                  setAddressOpen(false);
                  return;
                }
                if (!hasSearchQuery || !optionCount) return;
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  if (!showSuggestions) {
                    setAddressOpen(true);
                    return;
                  }
                  const step = event.key === "ArrowDown" ? 1 : -1;
                  setActiveOption(current => current < 0
                    ? (step === 1 ? 0 : optionCount - 1)
                    : (current + step + optionCount) % optionCount);
                  return;
                }
                if (event.key === "Enter" && showSuggestions && activeOption >= 0) {
                  event.preventDefault();
                  pickOption(activeOption);
                }
              }}
              placeholder="보고서 또는 주소 찾기"
              autoComplete="off"
              role="combobox"
              aria-expanded={showSuggestions}
              aria-controls="report-map-address-list"
              aria-autocomplete="list"
              aria-activedescendant={showSuggestions && activeOption >= 0 ? `report-map-option-${activeOption}` : undefined}
            />
            <button type="submit" aria-label="검색" disabled={locating} aria-busy={locating}>
              {locating
                ? <AppleSpinner label="위치로 이동 중" size={20} />
                : <img src={searchAsset("map-search.svg")} alt="" width={30} height={30} />}
            </button>
          </form>
          {showSuggestions && (
            <ul ref={listRef} id="report-map-address-list" className="report-map-address-list" role="listbox" aria-label="보고서 및 주소 검색 결과">
              {reportHits.map((report, reportIndex) => {
                const detail = report.title.trim() !== report.displayTitle.trim() ? report.title.trim() : (report.address?.trim() ?? "");
                return (
                  <li key={`report-${report.id}`}>
                    <button
                      type="button"
                      id={`report-map-option-${reportIndex}`}
                      tabIndex={-1}
                      className={[detail ? "" : "is-single", activeOption === reportIndex ? "is-active" : ""].filter(Boolean).join(" ") || undefined}
                      role="option"
                      aria-selected={activeOption === reportIndex}
                      onMouseEnter={() => setActiveOption(reportIndex)}
                      onMouseDown={event => event.preventDefault()}
                      onClick={() => pickReport(report)}
                    >
                      <span className="report-map-address-icon" aria-hidden="true">
                        <img src={REPORT_NOTE_ICON} alt="" width={18} height={18} />
                      </span>
                      <span className="report-map-address-text">
                        <span className="report-map-address-name body3-sb-14">{highlightLoose(report.displayTitle, keywordTrimmed)}</span>
                        {detail && <span className="report-map-address-detail body3-r-14">{highlightLoose(detail, keywordTrimmed)}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
              {addressOptions.map((hit, hitIndex) => {
                const detail = hit.detail && hit.detail !== hit.label ? hit.detail : "";
                const optionIndex = reportHits.length + hitIndex;
                return (
                  <li key={`addr-${hitIndex}-${hit.label}-${hit.lat}-${hit.lng}`}>
                    <button
                      type="button"
                      id={`report-map-option-${optionIndex}`}
                      tabIndex={-1}
                      className={[detail ? "" : "is-single", activeOption === optionIndex ? "is-active" : ""].filter(Boolean).join(" ") || undefined}
                      role="option"
                      aria-selected={activeOption === optionIndex}
                      onMouseEnter={() => setActiveOption(optionIndex)}
                      onMouseDown={event => event.preventDefault()}
                      onClick={() => pickAddress(hit)}
                    >
                      <span className="report-map-address-icon" aria-hidden="true">
                        <img src={searchAsset("location-pin.svg")} alt="" width={18} height={18} />
                      </span>
                      <span className="report-map-address-text">
                        <span className="report-map-address-name body3-sb-14">{highlight(hit.label, keywordTrimmed)}</span>
                        {detail && <span className="report-map-address-detail body3-r-14">{highlight(detail, keywordTrimmed)}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
              {addressLoading && (
                <li className="report-map-address-loading" role="presentation">
                  <AppleSpinner label="주소 찾는 중" size={20} />
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="report-map-side-meta">
          <p className="report-map-side-title body1-sb-18">{locationName || "00시 00동"}</p>
          <div className="report-map-side-count-row">
            <p className="report-map-side-count body3-m-14">
              {appliedQuery ? "검색된 보고서" : regionFilter || areaBounds ? "지역 보고서" : "전체 보고서"} <strong className="body3-m-14">{loading ? "00" : shown.length}</strong> 건
              {selected.length > 0 && <> · <strong className="body3-m-14">{selected.length}</strong> 건 선택 됨</>}
            </p>
            <SortSelect value={sort} onChange={setSort} options={MAP_SORT_OPTIONS} />
          </div>
        </div>
        <div className="report-map-side-body">
          {loading || askLocation ? (
            <div className="report-map-side-loading">
              <AppleSpinner label="주변 보고서 불러오는 중" size={16} />
            </div>
          ) : shown.length ? (
            <ul className="report-map-list">
              {shown.map(report => (
                <li key={report.id} data-report-id={report.id}>
                  <MapReportCard report={report} keyword={appliedQuery} selected={selected.includes(report.id)} active={activeReportId === report.id} motionOn={!reducedMotion} onToggle={() => toggleReport(report)} onLocate={() => { setActiveReportId(report.id); void flyToReport(report); }} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="report-map-side-empty body3-r-14">{appliedQuery ? `‘${appliedQuery}’ 검색 결과가 없어요.` : regionFilter || areaBounds ? "이 지역에는 보고서가 없어요." : "표시할 보고서가 없어요."}</p>
          )}
        </div>
        <AnimatePresence>
          {selected.length > 0 && (
            <motion.div
              className="report-map-chat"
              initial={reducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: 8 }}
              transition={reducedMotion ? { duration: 0 } : fadeEase}
            >
              <div className="report-map-chat-selected">
                <p className="report-map-chat-count body3-m-14">
                  선택한 보고서 <strong className="body3-m-14">{selected.length}</strong> 건
                </p>
                <ul className="report-map-chat-list">
                  <AnimatePresence initial={false}>
                    {selected.map(id => {
                      const report = reports.find(item => item.id === id);
                      if (!report) return null;
                      return (
                        <motion.li
                          key={id}
                          layout={!reducedMotion}
                          initial={reducedMotion ? false : { opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={reducedMotion ? undefined : { opacity: 0, height: 0 }}
                          transition={reducedMotion ? { duration: 0 } : fadeEase}
                        >
                          <div className="report-map-chat-item">
                            <button
                              type="button"
                              className="report-map-chat-item-name"
                              aria-label={`${report.displayTitle} 위치로 이동`}
                              onClick={() => {
                                const inShown = shown.some(item => item.id === report.id);
                                if (!inShown) {
                                  cancelAreaSearch();
                                  setAppliedQuery("");
                                  setQuery("");
                                  setPickedAddress("");
                                  applyRegion(report.regionLabel || "");
                                  if (report.regionLabel) setLocationName(report.regionLabel);
                                }
                                window.requestAnimationFrame(() => {
                                  const row = document.querySelector<HTMLElement>(`.report-map-list li[data-report-id="${CSS.escape(report.id)}"]`);
                                  row?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
                                });
                                void flyToReport(report, inShown);
                              }}
                            >
                              <img src="./image/icon/default/document-1.svg" alt="" width={20} height={20} />
                              <span className="body3-m-14">{report.displayTitle}</span>
                            </button>
                            <button type="button" className="report-map-chat-item-remove" aria-label={`${report.displayTitle} 선택 해제`} onClick={() => toggleReport(report)}>
                              <img src={searchAsset("selected-remove.svg")} alt="" width={24} height={24} />
                            </button>
                          </div>
                        </motion.li>
                      );
                    })}
                  </AnimatePresence>
                </ul>
              </div>
              <button type="button" className="blue-button-48 report-map-chat-button" onClick={() => startChat(selected)}>
                {selected.length} 건 채팅하기
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </aside>
      <SelectionLimitToast open={limitToast} />

      <button
        type="button"
        className="report-map-panel-toggle"
        aria-label={panelOpen ? "패널 접기" : "패널 펼치기"}
        aria-expanded={panelOpen}
        onClick={() => setPanelOpen(open => !open)}
      >
        <img src={searchAsset("panel-chevron-right.svg")} alt="" width={24} height={24} />
      </button>

      <div className="report-map-viewport">
        <div ref={canvasRef} className="report-map-canvas" aria-label="유적 지도" />
        <MapMeasureOverlay map={mapReady ? mapRef.current : null} activeTool={activeTool} onFinishTool={() => setActiveTool(null)} />
        {mapError && <p className="report-map-canvas-error body3-r-14" role="alert">{mapError}</p>}

        <AnimatePresence>
          {(mapMoved || areaSearching) && !askLocation && !loading && (
            <motion.button
              type="button"
              className={`report-map-area-search shadow-xs body3-m-14${areaSearching ? " is-loading" : ""}`}
              onClick={() => void searchThisArea()}
              aria-disabled={areaSearching || undefined}
              aria-busy={areaSearching || undefined}
              aria-label={areaSearching ? (isWideZoom ? "전체 보고서 검색 중" : "이 지역 보고서 검색 중") : undefined}
              initial={reducedMotion ? false : { opacity: 0, y: 8, x: "-50%" }}
              animate={{ opacity: 1, y: 0, x: "-50%" }}
              exit={reducedMotion ? undefined : { opacity: 0, y: 8, x: "-50%" }}
              transition={reducedMotion ? { duration: 0 } : fadeEase}
            >
              {areaSearching ? (
                <span className="report-map-area-search-loader">
                  <AppleSpinner label={isWideZoom ? "전체 보고서 검색 중" : "이 지역 보고서 검색 중"} size={16} />
                </span>
              ) : (
                <span>{isWideZoom ? "전체 보고서 검색" : "이 지역 보고서 검색"}</span>
              )}
            </motion.button>
          )}
        </AnimatePresence>

        <div className="report-map-type" role="group" aria-label="지도 유형">
          <button type="button" className={mapType === "general" ? "is-active" : undefined} onClick={() => setMapType("general")}>
            <span className="report-map-type-thumb report-map-type-thumb--general" aria-hidden="true" />
            <span className="body5-r-12">일반지도</span>
          </button>
          <button type="button" className={mapType === "soft" ? "is-active" : undefined} onClick={() => setMapType("soft")}>
            <span className="report-map-type-thumb report-map-type-thumb--soft" aria-hidden="true" />
            <span className="body5-r-12">백지도</span>
          </button>
          <button type="button" className={mapType === "satellite" ? "is-active" : undefined} onClick={() => setMapType("satellite")}>
            <span className="report-map-type-thumb report-map-type-thumb--satellite" aria-hidden="true" />
            <span className="body5-r-12">위성지도</span>
          </button>
        </div>

        <div className="report-map-controls map-control" aria-label="지도 도구">
          <div className="map-control__group">
            <button
              type="button"
              className={activeTool === "radius" ? "map-control__btn active" : "map-control__btn"}
              aria-pressed={activeTool === "radius"}
              onClick={() => setActiveTool(tool => (tool === "radius" ? null : "radius"))}
            >
              반경
            </button>
            <button
              type="button"
              className={activeTool === "distance" ? "map-control__btn active" : "map-control__btn"}
              aria-pressed={activeTool === "distance"}
              onClick={() => setActiveTool(tool => (tool === "distance" ? null : "distance"))}
            >
              거리
            </button>
          </div>

          <div className="report-map-locate-wrap">
            <button
              type="button"
              className="map-control__btn report-map-locate"
              aria-label="현재위치"
              onClick={goToUser}
              onMouseEnter={() => setLocateTip(true)}
              onMouseLeave={() => setLocateTip(false)}
              onFocus={() => setLocateTip(true)}
              onBlur={() => setLocateTip(false)}
            >
              <i className="gps-icon" aria-hidden="true" />
            </button>
            <AnimatePresence>
              {locateTip && (
                <motion.span
                  className="report-map-tooltip body3-m-14"
                  role="tooltip"
                  initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? undefined : { opacity: 0, y: 4 }}
                  transition={reducedMotion ? { duration: 0 } : fadeEase}
                >
                  현재위치
                </motion.span>
              )}
            </AnimatePresence>
          </div>

          <div className="map-control__group">
            <button type="button" className="map-control__btn" aria-label="확대" onClick={() => { userMoveRef.current = true; mapRef.current?.zoomIn(); }}>
              <i className="plus-icon" aria-hidden="true" />
            </button>
            <button type="button" className="map-control__btn" aria-label="축소" onClick={() => { userMoveRef.current = true; mapRef.current?.zoomOut(); }}>
              <i className="minus-icon" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {askLocation && (
          <motion.div
            className="report-map-permission"
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-map-permission-title"
            initial={reducedMotion ? false : { opacity: 0, y: -12, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%" }}
            exit={reducedMotion ? undefined : { opacity: 0, y: -8, x: "-50%" }}
            transition={reducedMotion ? { duration: 0 } : fadeEase}
          >
            <p id="report-map-permission-title" className="body2-m-16">현재 위치 제공하시겠습니까?</p>
            <div className="report-map-permission-actions">
              <button type="button" className="report-map-permission-no body2-m-16" onClick={denyLocation}>아니오</button>
              <button type="button" className="report-map-permission-yes body2-m-16" onClick={acceptLocation}>예</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
