import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import * as L from "leaflet";

import { reportData } from "../data";
import { reportDisplayNames } from "../reportDisplayNames";
import { fadeEase, listCheckExit, listCheckIn, listCheckScaleIn, listCheckSlot, listCheckToggle } from "../motionConfig";
import { fetchReportsWithGeo, VWORLD_BASE, type V1Report } from "../v1Api";
import { highlight, MAX_SELECTED_REPORTS, rankPlaces, searchAsset, searchNearbyAddresses, SelectionLimitToast, SortSelect, StrokeLoader, type AddressHit, type SortOption } from "./MainSearchSections";

const DEFAULT_CENTER: [number, number] = [35.825, 128.741];
const DEFAULT_ZOOM = 12;
const NEARBY_KM = 80;
const VWORLD_SATELLITE = "https://xdworld.vworld.kr/2d/Satellite/service/{z}/{x}/{y}.jpeg";
const REPORT_ICON = "./image/icon/default/report.svg";
const REPORT_NOTE_ICON = "./image/icon/generated/sticky-note-text.svg";
const LOCATION_PREF_KEY = "report-map-location-pref";
const TOAST_MS = 2400;
const LOCATE_MIN_MS = 400;
const LOCATE_TIMEOUT_MS = 4000;
const MAP_SORT_OPTIONS: SortOption[] = [
  { value: "relevance", label: "관련순" },
  { value: "newest", label: "최신순" },
  { value: "oldest", label: "오래된 순" },
  { value: "title", label: "가나다순" },
];

type MapType = "general" | "satellite";
type MapTool = "radius" | "distance" | null;
type LocationPref = {
  allowed: boolean;
  lat?: number;
  lng?: number;
};

function readLocationPref(): LocationPref | null {
  try {
    const raw = window.sessionStorage.getItem(LOCATION_PREF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocationPref;
    if (typeof parsed?.allowed !== "boolean") return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeLocationPref(pref: LocationPref) {
  try {
    window.sessionStorage.setItem(LOCATION_PREF_KEY, JSON.stringify(pref));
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

function locationLabelFrom(reports: NearbyReport[], fallback: string) {
  const sample = reports[0];
  if (!sample?.address) return fallback;
  const parts = sample.address.replace(/\s+/g, " ").trim().split(" ");
  if (parts.length >= 2) return `${parts[0]} ${parts[1]}`;
  return sample.address;
}

function toRanked(items: V1Report[], center: [number, number]): NearbyReport[] {
  const catalogBySource = new Map(reportData.map(item => [item.sourceId, item]));
  const ranked = items
    .filter(item => item.rep_coord && Number.isFinite(item.rep_coord.lat) && Number.isFinite(item.rep_coord.lng))
    .map(item => {
      const coord = item.rep_coord!;
      const catalog = catalogBySource.get(item.id);
      const distanceKm = haversineKm(center, [coord.lat, coord.lng]);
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

const SIDO_PATTERN = /(특별시|광역시|특별자치시|특별자치도|도)$/;

// 주소에서 시·도와 시·군·구만 뽑는다. 도로명·건물명 같은 나머지 단어로는 지역을 거르지 않는다.
function regionOf(address: string) {
  const parts = address.trim().split(/\s+/).filter(Boolean);
  const sido = parts[0] && SIDO_PATTERN.test(parts[0]) ? parts[0] : "";
  const district = parts.slice(sido ? 1 : 0, sido ? 3 : 2).find(part => /^[가-힣]{1,6}[시군구]$/.test(part)) ?? "";
  return { sido, district, label: [sido, district].filter(Boolean).join(" ") };
}

function regionKeys(name: string) {
  const short = name.match(/^(.{2,}?)(특별자치시|특별자치도|광역시|특별시|시|군|도)$/)?.[1];
  return short ? [name, short] : [name];
}

function inRegion(report: NearbyReport, region: string) {
  const { sido, district } = regionOf(region);
  const hay = report.regionText.replace(/\s+/g, " ");
  if (district) return regionKeys(district).some(key => hay.includes(key));
  if (sido) return regionKeys(sido).some(key => hay.includes(key));
  return false;
}

// 공백·괄호·가운뎃점·물결 같은 기호 차이와 무관하게 비교하기 위해 글자/숫자만 남긴다.
const norm = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function matchesReport(report: NearbyReport, rawQuery: string, includeAddress = true) {
  const compactQuery = norm(rawQuery);
  if (!compactQuery) return false;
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
  const pattern = [compactQuery, ...tokens].map(term => [...term].join(gap)).join("|");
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

function createPopupContent(report: NearbyReport, onChat: () => void) {
  const root = document.createElement("div");
  root.className = "report-map-popup-body";
  const head = document.createElement("div");
  head.className = "report-map-popup-head";
  const title = document.createElement("strong");
  title.className = "body2-sb-16";
  title.textContent = report.displayTitle;
  head.append(title);
  if (report.title) {
    const fullTitle = document.createElement("span");
    fullTitle.className = "body3-r-14";
    fullTitle.textContent = report.title;
    head.append(fullTitle);
  }
  const chat = document.createElement("button");
  chat.type = "button";
  chat.className = "report-map-popup-chat body3-m-14";
  chat.innerHTML = `<span>채팅하기</span><img src="${searchAsset("arrow-right-sm.svg")}" alt="" width="24" height="24" />`;
  chat.addEventListener("click", onChat);
  root.append(head, chat);
  return root;
}

function MapReportCard({ report, keyword, selected, selecting, motionOn, onToggle }: { report: NearbyReport; keyword: string; selected: boolean; selecting: boolean; motionOn: boolean; onToggle: () => void }) {
  return <button type="button" className={`report-map-card${selected ? " is-selected" : ""}`} aria-pressed={selected} onClick={onToggle}>
    <span className="report-map-card-head">
      <AnimatePresence initial={false}>
        {selecting && <motion.span key="check" className="report-main-row-check report-map-card-check" initial={motionOn ? { width: 0 } : false} animate={{ width: 28 }} exit={motionOn ? { width: 0, transition: listCheckSlot } : undefined} transition={motionOn ? listCheckSlot : { duration: 0 }} aria-hidden="true">
          <motion.span className="report-map-card-check-box" initial={motionOn ? { opacity: 0, scale: 0.55 } : false} animate={{ opacity: 1, scale: 1 }} exit={motionOn ? { opacity: 0, scale: 0.75, transition: listCheckExit } : undefined} transition={motionOn ? { opacity: listCheckIn, scale: listCheckScaleIn } : { duration: 0 }}>
            <img src={searchAsset("list-check-inactive-m.svg")} alt="" width="20" height="20" />
            <motion.img src={searchAsset("list-check-active-m.svg")} alt="" width="20" height="20" initial={false} animate={{ opacity: selected ? 1 : 0 }} transition={motionOn ? listCheckToggle : { duration: 0 }} />
          </motion.span>
        </motion.span>}
      </AnimatePresence>
      <span className="report-map-card-title body2-sb-16">{highlightLoose(report.displayTitle, keyword)}</span>
    </span>
    <span className="report-map-card-full-title body3-r-14">{highlightLoose(report.title, keyword)}</span>
    {(report.year || report.publisher) && <span className="report-map-card-meta body5-r-12">{[report.year, report.publisher].filter(Boolean).join(" · ")}</span>}
    {report.tags.length > 0 && <span className="report-map-card-tags">{report.tags.map(tag => <span className="report-map-card-tag body3-sb-14" key={tag}>{tag}</span>)}</span>}
  </button>;
}

export function MapPageView({ onStartChat }: { onStartChat?: (ids: number[]) => void }) {
  const reducedMotion = useReducedMotion();
  const canvasRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);
  const markerByIdRef = useRef(new Map<string, L.Marker>());
  const moveEndRef = useRef<(() => void) | null>(null);
  const startChatRef = useRef(onStartChat);
  startChatRef.current = onStartChat;
  const toastTimer = useRef<number | null>(null);
  const userMarkerRef = useRef<L.CircleMarker | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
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
  const [selected, setSelected] = useState<string[]>([]);
  const [sort, setSort] = useState("relevance");
  const [limitToast, setLimitToast] = useState(false);
  const [locateTip, setLocateTip] = useState(false);
  const [addressHits, setAddressHits] = useState<AddressHit[]>([]);
  const [addressOpen, setAddressOpen] = useState(false);
  const [pickedAddress, setPickedAddress] = useState("");
  const [locating, setLocating] = useState(false);
  const locateTokenRef = useRef(0);

  useEffect(() => {
    const keyword = query.trim();
    if (!keyword || keyword === pickedAddress) {
      setAddressHits([]);
      return;
    }
    const localHits = rankPlaces(keyword);
    setAddressHits(localHits);
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const remoteHits = await searchNearbyAddresses(keyword, controller.signal);
        if (!remoteHits.length) return;
        setAddressHits(remoteHits);
      } catch {
        // Keep local suggestions when the geocoder is unavailable.
      }
    }, 300);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, pickedAddress]);

  const keywordTrimmed = query.trim();
  const hasSearchQuery = keywordTrimmed.length > 0 && keywordTrimmed !== pickedAddress;
  const reportHits = useMemo(
    () => (hasSearchQuery ? rankReportHits(reports, keywordTrimmed) : []),
    [hasSearchQuery, reports, keywordTrimmed],
  );
  const showSuggestions = addressOpen && hasSearchQuery && (reportHits.length > 0 || addressHits.length > 0);
  const optionCount = reportHits.length + addressHits.length;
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
    else if (addressHits[index - reportHits.length]) pickAddress(addressHits[index - reportHits.length]);
  };

  const rerankFrom = (target: [number, number]) => {
    setReports(current =>
      current
        .map(item => ({ ...item, distanceKm: haversineKm(target, [item.lat, item.lng]) }))
        .sort((a, b) => a.distanceKm - b.distanceKm),
    );
  };

  const pickAddress = (hit: AddressHit) => {
    setAskLocation(false);
    setLoading(false);
    setPickedAddress(hit.label);
    setQuery(hit.label);
    setAddressOpen(false);
    setAppliedQuery("");
    const region = regionOf(hit.detail && hit.detail !== hit.label ? hit.detail : hit.label);
    setRegionFilter(region.label);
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

  const waitForMarker = (id: string, token: number) => new Promise<L.Marker | null>(resolve => {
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

  const whenTilesReady = (token: number, done: () => void) => {
    const tile = tileRef.current as (L.TileLayer & { isLoading?: () => boolean }) | null;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      tile?.off("load", finish);
      window.clearTimeout(timer);
      if (token === locateTokenRef.current) done();
    };
    const timer = window.setTimeout(finish, LOCATE_TIMEOUT_MS);
    if (!tile || !tile.isLoading?.()) finish();
    else tile.once("load", finish);
  };

  const moveMap = (target: [number, number], zoom: number, token: number, onArrive: () => void) => {
    const map = mapRef.current;
    if (!map) return;
    map.off("moveend", moveEndRef.current ?? undefined);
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

  const flyToReport = async (report: NearbyReport) => {
    const map = mapRef.current;
    if (!map) return;
    const token = ++locateTokenRef.current;
    map.closePopup();
    setLocating(true);
    const marker = await waitForMarker(report.id, token);
    if (token !== locateTokenRef.current) return;
    moveMap([report.lat, report.lng], Math.max(map.getZoom(), DEFAULT_ZOOM), token, () => {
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
    setAskLocation(false);
    setLoading(false);
    setPickedAddress(report.displayTitle);
    setQuery(report.displayTitle);
    setAddressOpen(false);
    setAppliedQuery("");
    setRegionFilter("");
    setLocationName(locationLabelFrom([report], report.displayTitle));
    rerankFrom([report.lat, report.lng]);
    flyToReport(report);
  };

  const shown = useMemo(() => {
    let list = regionFilter ? reports.filter(item => inRegion(item, regionFilter)) : reports;
    if (appliedQuery.trim()) list = list.filter(item => matchesReport(item, appliedQuery));
    return sortReports(list, sort);
  }, [reports, appliedQuery, regionFilter, sort]);

  useEffect(() => {
    markerByIdRef.current.forEach((marker, id) => {
      marker.getElement()?.classList.toggle("is-selected", selected.includes(id));
    });
  }, [selected, reports]);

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
    if (!canvasRef.current || mapRef.current) return;
    const map = L.map(canvasRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: false,
      attributionControl: false,
    });
    tileRef.current = L.tileLayer(VWORLD_BASE, { maxZoom: 19, attribution: "© VWorld" }).addTo(map);
    markersRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const frame = window.requestAnimationFrame(() => map.invalidateSize());
    restoreLocation();
    return () => {
      window.cancelAnimationFrame(frame);
      loadAbortRef.current?.abort();
      loadAbortRef.current = null;
      // Leaflet finishes zoom animations on a 250ms timer that would touch the removed panes.
      (map as L.Map & { _animatingZoom?: boolean })._animatingZoom = false;
      map.stop();
      map.remove();
      mapRef.current = null;
      markersRef.current = null;
      userMarkerRef.current = null;
      tileRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !tileRef.current) return;
    map.removeLayer(tileRef.current);
    tileRef.current = L.tileLayer(mapType === "satellite" ? VWORLD_SATELLITE : VWORLD_BASE, {
      maxZoom: 19,
      attribution: "© VWorld",
    }).addTo(map);
  }, [mapType]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    window.requestAnimationFrame(() => map.invalidateSize());
  }, [panelOpen]);

  const applyUserMarker = (next: [number, number]) => {
    const map = mapRef.current;
    if (!map) return;
    if (userMarkerRef.current) {
      userMarkerRef.current.setLatLng(next);
      return;
    }
    userMarkerRef.current = L.circleMarker(next, {
      radius: 8,
      color: "#ffffff",
      weight: 3,
      fillColor: "#1A76FF",
      fillOpacity: 1,
      className: "report-map-user-marker",
    }).addTo(map);
  };

  const syncMarkers = (list: NearbyReport[]) => {
    const group = markersRef.current;
    if (!group) return;
    group.clearLayers();
    markerByIdRef.current.clear();
    list.forEach(report => {
      const marker = L.marker([report.lat, report.lng], {
        icon: L.divIcon({
          html: `<span class="report-map-marker-pin"><img src="${REPORT_ICON}" alt="" width="32" height="40" /></span>`,
          iconSize: [32, 40],
          iconAnchor: [16, 35],
          popupAnchor: [0, -35],
          className: "report-map-marker",
        }),
        title: report.title,
      });
      marker.on("click", () => {
        const pin = marker.getElement()?.querySelector(".report-map-marker-pin");
        if (!pin || reducedMotion) return;
        pin.classList.remove("is-popping");
        void (pin as HTMLElement).offsetWidth;
        pin.classList.add("is-popping");
      });
      marker.bindPopup(createPopupContent(report, () => {
        const catalogId = report.catalogId;
        if (typeof catalogId === "number") startChatRef.current?.([catalogId]);
      }), {
        className: "report-map-popup",
        closeButton: false,
        offset: L.point(0, -8),
        maxWidth: 280,
      });
      marker.addTo(group);
      markerByIdRef.current.set(report.id, marker);
    });
  };

  const loadNearby = (nextCenter: [number, number], labelFallback: string) => {
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    setLoading(true);
    setCenter(nextCenter);
    applyUserMarker(nextCenter);
    mapRef.current?.setView(nextCenter, DEFAULT_ZOOM, { animate: !reducedMotion });

    fetchReportsWithGeo(controller.signal)
      .then(items => {
        if (controller.signal.aborted) return;
        const list = toRanked(items, nextCenter);
        setReports(list);
        setLocationName(locationLabelFrom(list, labelFallback));
        const map = mapRef.current;
        if (!map) return;
        const bounds = map.getBounds();
        if (list.length && !list.some(item => bounds.contains([item.lat, item.lng]))) {
          const closest = list.filter(item => item.distanceKm <= NEARBY_KM).slice(0, 5);
          const targets = closest.length ? closest : list.slice(0, 3);
          map.fitBounds(L.latLngBounds([nextCenter, ...targets.map(item => [item.lat, item.lng] as [number, number])]), {
            padding: [48, 48],
            maxZoom: DEFAULT_ZOOM,
            animate: !reducedMotion,
          });
        }
        syncMarkers(list);
      })
      .catch(error => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setReports([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
  };

  const useDefaultLocation = (label = "기본 위치 주변") => {
    writeLocationPref({ allowed: false });
    loadNearby(DEFAULT_CENTER, label);
  };

  const useCurrentLocation = (persistDecision: boolean) => {
    setAskLocation(false);
    setLoading(true);
    if (!navigator.geolocation) {
      if (persistDecision) writeLocationPref({ allowed: true, lat: DEFAULT_CENTER[0], lng: DEFAULT_CENTER[1] });
      loadNearby(DEFAULT_CENTER, "기본 위치 주변");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      position => {
        const next: [number, number] = [position.coords.latitude, position.coords.longitude];
        if (persistDecision) writeLocationPref({ allowed: true, lat: next[0], lng: next[1] });
        loadNearby(next, "현재 위치 주변");
      },
      () => {
        if (persistDecision) writeLocationPref({ allowed: true, lat: DEFAULT_CENTER[0], lng: DEFAULT_CENTER[1] });
        loadNearby(DEFAULT_CENTER, "기본 위치 주변");
      },
      { enableHighAccuracy: true, timeout: 8000 },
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
          const list = toRanked(items, DEFAULT_CENTER);
          setReports(list);
          syncMarkers(list);
        })
        .catch(() => {});
      return;
    }
    setAskLocation(false);
    if (pref.allowed && Number.isFinite(pref.lat) && Number.isFinite(pref.lng)) {
      loadNearby([pref.lat as number, pref.lng as number], "현재 위치 주변");
      return;
    }
    if (pref.allowed) {
      useCurrentLocation(false);
      return;
    }
    loadNearby(DEFAULT_CENTER, "기본 위치 주변");
  }

  const acceptLocation = () => useCurrentLocation(true);

  const denyLocation = () => {
    setAskLocation(false);
    useDefaultLocation();
  };

  const goToUser = () => {
    mapRef.current?.setView(center, Math.max(mapRef.current.getZoom(), DEFAULT_ZOOM), { animate: !reducedMotion });
    applyUserMarker(center);
  };

  const toggleReport = (report: NearbyReport) => {
    if (selected.includes(report.id)) {
      setSelected(current => current.filter(id => id !== report.id));
      return;
    }
    if (appliedQuery.trim()) void flyToReport(report);
    if (selected.length >= MAX_SELECTED_REPORTS) {
      showLimitToast();
      return;
    }
    setSelected(current => [...current, report.id]);
  };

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
              const matchesByName = reports.some(report => matchesReport(report, keyword, false));
              if (!matchesByName && addressHits[0]) {
                pickAddress(addressHits[0]);
                return;
              }
              setAppliedQuery(keyword);
              setRegionFilter("");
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
                  setAppliedQuery("");
                  setRegionFilter("");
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
                ? <StrokeLoader label="위치로 이동 중" size={20} />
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
              {addressHits.map((hit, hitIndex) => {
                const detail = hit.detail && hit.detail !== hit.label ? hit.detail : "";
                const optionIndex = reportHits.length + hitIndex;
                return (
                  <li key={`addr-${hit.label}-${hit.lat}-${hit.lng}`}>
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
            </ul>
          )}
        </div>

        <div className="report-map-side-meta">
          <p className="report-map-side-title body1-sb-18">{locationName || "00시 00동"}</p>
          <div className="report-map-side-count-row">
            <p className="report-map-side-count body3-m-14">
              {appliedQuery ? "검색 결과" : regionFilter ? "지역 보고서" : "전체 보고서"} <strong className="body3-m-14">{loading ? "00" : shown.length}</strong> 건
              {selected.length > 0 && <> · <strong className="body3-m-14">{selected.length}</strong> 건 선택 됨</>}
            </p>
            <SortSelect value={sort} onChange={setSort} options={MAP_SORT_OPTIONS} />
          </div>
        </div>
        <div className="report-map-side-body">
          {loading || askLocation ? (
            <div className="report-map-side-loading">
              <StrokeLoader label="주변 보고서 불러오는 중" size={32} />
            </div>
          ) : shown.length ? (
            <ul className="report-map-list">
              {shown.map(report => (
                <li key={report.id}>
                  <MapReportCard report={report} keyword={appliedQuery} selected={selected.includes(report.id)} selecting={selected.length > 0} motionOn={!reducedMotion} onToggle={() => toggleReport(report)} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="report-map-side-empty body3-r-14">{appliedQuery ? `‘${appliedQuery}’ 검색 결과가 없어요.` : regionFilter ? "이 지역에는 보고서가 없어요." : "표시할 보고서가 없어요."}</p>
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
                            <span className="report-map-chat-item-name">
                              <img src="./image/icon/default/document-1.svg" alt="" width={20} height={20} />
                              <span className="body3-m-14">{report.displayTitle}</span>
                            </span>
                            <button type="button" aria-label={`${report.displayTitle} 선택 해제`} onClick={() => toggleReport(report)}>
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
        <img src={searchAsset("select-chevron.svg")} alt="" width={16} height={16} />
      </button>

      <div className="report-map-viewport">
        <div ref={canvasRef} className="report-map-canvas" aria-label="유적 지도" />

        <div className="report-map-type" role="group" aria-label="지도 유형">
          <button type="button" className={mapType === "general" ? "is-active" : undefined} onClick={() => setMapType("general")}>
            <span className="report-map-type-thumb report-map-type-thumb--general" aria-hidden="true" />
            <span className="body5-r-12">일반지도</span>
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
            <button type="button" className="map-control__btn" aria-label="확대" onClick={() => mapRef.current?.zoomIn()}>
              <i className="plus-icon" aria-hidden="true" />
            </button>
            <button type="button" className="map-control__btn" aria-label="축소" onClick={() => mapRef.current?.zoomOut()}>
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
