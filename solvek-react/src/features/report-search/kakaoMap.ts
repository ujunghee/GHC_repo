// MapLibre GL JS + VWorld 타일 어댑터.
// 기존 호출부(MapPageView, MainSearchSections, MapPanel, V1MapEmbed)의 인터페이스를 유지하면서
// WebGL 기반 부드러운 줌/팬과 VWorld 공공 바탕지도(일반/백지도/위성+하이브리드)를 제공한다.
import * as maplibregl from "maplibre-gl";

// Parcel v2에서 MapLibre 인라인 Blob Worker가 깨지는 이슈를 피하기 위해 별도 CSP Worker URL을 지정한다.
maplibregl.setWorkerUrl(new URL("../../../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).toString());

export type LatLngTuple = [number, number];
export type LatLngLike = { lat: number; lng: number };
export type PointLike = { x: number; y: number };
export type MapTypeName = "general" | "soft" | "satellite" | "terrain";

const VECTOR_STYLE_URLS = {
  general: "https://tiles.openfreemap.org/styles/bright",
  soft: "https://tiles.openfreemap.org/styles/positron",
} as const;

const VWORLD_TILES = {
  // 위성지도: VWorld 항공사진 + 지명/도로 하이브리드(같은 EPSG:3857 좌표계)
  satellite: ["https://xdworld.vworld.kr/2d/Satellite/service/{z}/{x}/{y}.jpeg"],
  hybrid: ["https://xdworld.vworld.kr/2d/Hybrid/service/{z}/{x}/{y}.png"],
};

const MIN_ZOOM = 5;
const MAX_ZOOM = 18;

export function distanceMeters(a: LatLngTuple, b: LatLngTuple) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

// 호출부 호환용 로더. MapLibre는 번들에 포함되어 있어 즉시 resolve한다.
export function loadKakaoMaps(): Promise<typeof maplibregl> {
  return Promise.resolve(maplibregl);
}

// 영역 경계(south, west, north, east). contains는 좌표 한 점 또는 다른 영역을 받는다.
export class GeoBounds {
  constructor(readonly south: number, readonly west: number, readonly north: number, readonly east: number) {}

  static fromPoints(points: LatLngTuple[]) {
    let south = Infinity;
    let west = Infinity;
    let north = -Infinity;
    let east = -Infinity;
    points.forEach(([lat, lng]) => {
      if (lat < south) south = lat;
      if (lat > north) north = lat;
      if (lng < west) west = lng;
      if (lng > east) east = lng;
    });
    return new GeoBounds(south, west, north, east);
  }

  contains(target: LatLngTuple | GeoBounds): boolean {
    if (target instanceof GeoBounds) {
      return target.south >= this.south && target.north <= this.north && target.west >= this.west && target.east <= this.east;
    }
    const [lat, lng] = target;
    return lat >= this.south && lat <= this.north && lng >= this.west && lng <= this.east;
  }
}

const toTuple = (value: LatLngTuple | LatLngLike): LatLngTuple => (Array.isArray(value) ? value : [value.lat, value.lng]);
const toLngLat = (value: LatLngTuple | LatLngLike): [number, number] => {
  const [lat, lng] = toTuple(value);
  return [lng, lat];
};

// 벡터 스타일 로드 후 VWorld 위성·하이브리드 래스터 레이어를 추가한다.
function ensureVWorldLayers(map: maplibregl.Map) {
  if (!map.getSource("vworld-satellite")) {
    map.addSource("vworld-satellite", { type: "raster", tiles: VWORLD_TILES.satellite, tileSize: 256, maxzoom: 19 });
    map.addLayer({ id: "layer-satellite", type: "raster", source: "vworld-satellite", layout: { visibility: "none" } });
  }
  if (!map.getSource("vworld-hybrid")) {
    map.addSource("vworld-hybrid", { type: "raster", tiles: VWORLD_TILES.hybrid, tileSize: 256, maxzoom: 19 });
    map.addLayer({ id: "layer-hybrid", type: "raster", source: "vworld-hybrid", layout: { visibility: "none" } });
  }
}

// 지리적 반경(m)을 GeoJSON 폴리곤(64각형)으로 생성한다.
function createCircleGeoJSON(center: LatLngTuple, radiusMeters: number, steps = 64) {
  const [lat, lng] = center;
  const latRad = (lat * Math.PI) / 180;
  const dLat = radiusMeters / 111320;
  const dLng = radiusMeters / (111320 * Math.cos(latRad));
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    ring.push([lng + dLng * Math.cos(theta), lat + dLat * Math.sin(theta)]);
  }
  return {
    type: "Feature" as const,
    properties: {},
    geometry: { type: "Polygon" as const, coordinates: [ring] },
  };
}

function resolveAnchor(xAnchor: number, yAnchor: number): { anchor: maplibregl.PositionAnchor; offset?: [number, number] } {
  if (xAnchor === 0 && yAnchor === 0) return { anchor: "top-left" };
  if (xAnchor === 0.5 && yAnchor === 0.5) return { anchor: "center" };
  if (xAnchor === 0.5 && yAnchor === 1) return { anchor: "bottom" };
  // 32x40 핀의 끝점(yAnchor 0.875 → 바닥에서 5px 위)을 정확히 좌표에 맞춘다.
  if (xAnchor === 0.5 && yAnchor === 0.875) return { anchor: "bottom", offset: [0, 5] };
  return { anchor: "center" };
}

let circleSeq = 0;

export class KakaoMap {
  readonly native: maplibregl.Map;
  private container: HTMLElement;
  private popupOverlay: KakaoOverlay | null = null;
  private popupMarker: KakaoMarker | null = null;
  private currentMapType: MapTypeName = "general";
  private currentStyleKey: "general" | "soft" = "general";

  constructor(_lib: unknown, container: HTMLElement, center: LatLngTuple, zoom: number) {
    this.container = container;
    this.native = new maplibregl.Map({
      container,
      style: VECTOR_STYLE_URLS.general,
      center: toLngLat(center),
      zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)),
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      attributionControl: false,
      pitchWithRotate: false,
    });
    this.native.on("load", () => {
      ensureVWorldLayers(this.native);
      this.applyMapTypeVisibility(this.currentMapType);
    });
    // 지도 빈 곳을 누르면 열린 팝업을 닫는다.
    this.native.on("click", () => this.closePopup());
  }

  getContainer() {
    return this.container;
  }

  private applyMapTypeVisibility(type: MapTypeName) {
    const show = (id: string, visible: boolean) => {
      if (this.native.getLayer(id)) {
        this.native.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
      }
    };
    const isSatellite = type === "satellite";
    // 위성지도는 래스터가 바탕을 덮으므로 벡터 스타일 레이어를 숨겨 타일 로딩과 겹침을 줄인다.
    (this.native.getStyle()?.layers ?? [])
      .filter(layer => !layer.id.startsWith("layer-"))
      .forEach(layer => show(layer.id, !isSatellite));
    show("layer-satellite", isSatellite);
    show("layer-hybrid", isSatellite);
    this.native.triggerRepaint();
  }

  setMapType(type: MapTypeName) {
    this.currentMapType = type;
    const targetStyleKey: "general" | "soft" = type === "soft" ? "soft" : "general";
    const apply = () => {
      ensureVWorldLayers(this.native);
      this.applyMapTypeVisibility(this.currentMapType);
    };
    if (targetStyleKey !== this.currentStyleKey) {
      this.currentStyleKey = targetStyleKey;
      this.native.once("style.load", apply);
      this.native.setStyle(VECTOR_STYLE_URLS[targetStyleKey]);
      return;
    }
    if (this.native.isStyleLoaded()) apply();
    else this.native.once("idle", apply);
  }

  getZoom() {
    return Math.round(this.native.getZoom());
  }

  getCenter() {
    const center = this.native.getCenter();
    const lat = center.lat;
    const lng = center.lng;
    return { lat, lng, distanceTo: (target: LatLngTuple) => distanceMeters([lat, lng], target) };
  }

  getBounds() {
    const bounds = this.native.getBounds();
    return new GeoBounds(bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast());
  }

  setView(center: LatLngTuple, zoom: number, options?: { animate?: boolean }) {
    const clampedZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    if (options?.animate === false) {
      this.native.jumpTo({ center: toLngLat(center), zoom: clampedZoom });
      return;
    }
    this.native.easeTo({ center: toLngLat(center), zoom: clampedZoom, duration: 500, essential: true });
  }

  flyTo(center: LatLngTuple, zoom: number, options?: { duration?: number }) {
    const clampedZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    this.native.flyTo({
      center: toLngLat(center),
      zoom: clampedZoom,
      duration: Math.round((options?.duration ?? 0.7) * 1000),
      essential: true,
    });
  }

  fitBounds(bounds: GeoBounds, options?: { padding?: [number, number]; maxZoom?: number; animate?: boolean }) {
    const [padX, padY] = options?.padding ?? [0, 0];
    this.native.fitBounds(
      [[bounds.west, bounds.south], [bounds.east, bounds.north]],
      {
        padding: { top: padY, bottom: padY, left: padX, right: padX },
        maxZoom: options?.maxZoom ?? MAX_ZOOM,
        duration: options?.animate === false ? 0 : 600,
      },
    );
  }

  flyToBounds(bounds: GeoBounds, options?: { padding?: [number, number]; maxZoom?: number; duration?: number }) {
    const [padX, padY] = options?.padding ?? [0, 0];
    this.native.fitBounds(
      [[bounds.west, bounds.south], [bounds.east, bounds.north]],
      {
        padding: { top: padY, bottom: padY, left: padX, right: padX },
        maxZoom: options?.maxZoom ?? MAX_ZOOM,
        duration: Math.round((options?.duration ?? 0.7) * 1000),
      },
    );
  }

  zoomIn() {
    this.native.zoomIn({ duration: 250 });
  }

  zoomOut() {
    this.native.zoomOut({ duration: 250 });
  }

  invalidateSize() {
    this.native.resize();
  }

  // 위경도 → 지도 컨테이너 기준 픽셀 좌표
  pointFromLatLng(value: LatLngTuple | LatLngLike): PointLike {
    const point = this.native.project(toLngLat(value));
    return { x: point.x, y: point.y };
  }

  // 지도 컨테이너 기준 픽셀 좌표 → 위경도
  latLngFromPoint(x: number, y: number): LatLngLike {
    const coords = this.native.unproject([x, y]);
    return { lat: coords.lat, lng: coords.lng };
  }

  on(type: string, fn: () => void) {
    this.native.on(type as keyof maplibregl.MapEventType, fn);
  }

  once(type: string, fn: () => void) {
    this.native.once(type as keyof maplibregl.MapEventType, fn);
  }

  off(type: string, fn?: () => void) {
    if (!fn) return;
    this.native.off(type as keyof maplibregl.MapEventType, fn);
  }

  addOverlay(position: LatLngTuple, element: HTMLElement, options: { xAnchor: number; yAnchor: number; zIndex?: number; offsetY?: number }) {
    return new KakaoOverlay(this, position, element, options);
  }

  addCircle(center: LatLngTuple, options: { radius: number; strokeColor: string; strokeWeight: number; strokeStyle?: string; fillColor: string; fillOpacity: number }) {
    const id = `vworld-circle-${++circleSeq}`;
    const fillId = `${id}-fill`;
    const lineId = `${id}-line`;
    let removed = false;

    const add = () => {
      if (removed) return;
      this.native.addSource(id, {
        type: "geojson",
        data: createCircleGeoJSON(center, options.radius),
      });
      this.native.addLayer({
        id: fillId,
        type: "fill",
        source: id,
        paint: {
          "fill-color": options.fillColor,
          "fill-opacity": options.fillOpacity,
        },
      });
      this.native.addLayer({
        id: lineId,
        type: "line",
        source: id,
        paint: {
          "line-color": options.strokeColor,
          "line-width": options.strokeWeight,
          ...(options.strokeStyle === "shortdash" ? { "line-dasharray": [4, 4] } : {}),
        },
      });
    };

    if (this.native.isStyleLoaded()) add();
    else this.native.once("load", add);

    return {
      remove: () => {
        removed = true;
        if (this.native.getLayer(lineId)) this.native.removeLayer(lineId);
        if (this.native.getLayer(fillId)) this.native.removeLayer(fillId);
        if (this.native.getSource(id)) this.native.removeSource(id);
      },
    };
  }

  openPopupFor(marker: KakaoMarker) {
    this.closePopup();
    if (!marker.popupContent) return;
    const root = document.createElement("div");
    const bubble = document.createElement("div");
    bubble.className = marker.popupOptions.bubbleClass;
    bubble.appendChild(marker.popupContent);
    root.appendChild(bubble);
    // 팝업 내부 클릭이 지도 빈 곳 클릭으로 번지지 않게 막는다.
    root.addEventListener("click", event => event.stopPropagation());
    this.popupOverlay = this.addOverlay(marker.latLng, root, {
      xAnchor: 0.5,
      yAnchor: 1,
      zIndex: 2000,
      offsetY: marker.popupOptions.offsetY,
    });
    this.popupMarker = marker;
  }

  isPopupOf(marker: KakaoMarker) {
    return this.popupMarker === marker;
  }

  closePopup() {
    this.popupOverlay?.remove();
    this.popupOverlay = null;
    this.popupMarker = null;
  }

  addMarker(position: LatLngTuple, html: string, options: { className: string; xAnchor: number; yAnchor: number }) {
    return new KakaoMarker(this, position, html, options);
  }

  remove() {
    this.closePopup();
    this.native.remove();
  }
}

export class KakaoOverlay {
  readonly element: HTMLElement;
  private marker: maplibregl.Marker;

  constructor(map: KakaoMap, position: LatLngTuple, element: HTMLElement, options: { xAnchor: number; yAnchor: number; zIndex?: number; offsetY?: number }) {
    this.element = element;
    if (options.zIndex !== undefined) element.style.zIndex = String(options.zIndex);
    const { anchor, offset } = resolveAnchor(options.xAnchor, options.yAnchor);
    const finalOffset: [number, number] | undefined =
      options.offsetY !== undefined ? [offset?.[0] ?? 0, (offset?.[1] ?? 0) + options.offsetY] : offset;
    this.marker = new maplibregl.Marker({ element, anchor, offset: finalOffset })
      .setLngLat(toLngLat(position))
      .addTo(map.native);
  }

  setPosition(position: LatLngTuple) {
    this.marker.setLngLat(toLngLat(position));
  }

  setZIndex(zIndex: number) {
    this.element.style.zIndex = String(zIndex);
  }

  show() {
    this.element.style.display = "";
  }

  hide() {
    this.element.style.display = "none";
  }

  remove() {
    this.marker.remove();
  }
}

export class KakaoMarker {
  readonly element: HTMLElement;
  popupContent: HTMLElement | null = null;
  popupOptions: { bubbleClass: string; offsetY: number } = { bubbleClass: "report-map-popup-bubble", offsetY: -43 };
  private overlay: KakaoOverlay;
  private map: KakaoMap;
  private tooltip: KakaoOverlay | null = null;
  latLng: LatLngTuple;

  constructor(map: KakaoMap, position: LatLngTuple, html: string, options: { className: string; xAnchor: number; yAnchor: number }) {
    this.map = map;
    this.latLng = position;
    this.element = document.createElement("div");
    this.element.className = options.className;
    this.element.innerHTML = html;
    this.overlay = map.addOverlay(position, this.element, { xAnchor: options.xAnchor, yAnchor: options.yAnchor, zIndex: 0 });
  }

  getElement() {
    return this.element;
  }

  setLatLng(position: LatLngTuple) {
    this.latLng = position;
    this.overlay.setPosition(position);
  }

  setSelected(selected: boolean) {
    this.element.classList.toggle("is-selected", selected);
    this.overlay.setZIndex(selected ? 1000 : 0);
  }

  bindPopup(content: HTMLElement, options?: { bubbleClass?: string; offsetY?: number }) {
    this.popupContent = content;
    this.popupOptions = { bubbleClass: options?.bubbleClass ?? "report-map-popup-bubble", offsetY: options?.offsetY ?? -43 };
    this.element.addEventListener("click", event => {
      event.stopPropagation();
      this.openPopup();
    });
  }

  openPopup() {
    this.map.openPopupFor(this);
  }

  bindTooltip(html: string, className: string) {
    this.element.addEventListener("mouseenter", () => {
      if (!this.tooltip) {
        const wrap = document.createElement("div");
        wrap.className = "report-map-tooltip-overlay";
        const body = document.createElement("div");
        body.className = className;
        body.innerHTML = html;
        wrap.appendChild(body);
        this.tooltip = this.map.addOverlay(this.latLng, wrap, { xAnchor: 0.5, yAnchor: 1, zIndex: 1500, offsetY: -43 });
        return;
      }
      this.tooltip.setPosition(this.latLng);
      this.tooltip.show();
    });
    this.element.addEventListener("mouseleave", () => {
      this.tooltip?.hide();
    });
  }

  remove() {
    if (this.map.isPopupOf(this)) this.map.closePopup();
    this.tooltip?.remove();
    this.tooltip = null;
    this.overlay.remove();
  }
}
