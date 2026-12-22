import { useEffect, useRef, useState } from "react";
import { fetchReportsWithGeo, type V1Report } from "../v1Api";
import { GeoBounds, KakaoMap, loadKakaoMaps, type LatLngTuple } from "../kakaoMap";

const DEFAULT_CENTER: [number, number] = [36.36, 128];
const DEFAULT_ZOOM = 8;

type V1MapEmbedProps = {
  center?: [number, number];
  zoom?: number;
};

export function V1MapEmbed({ center = DEFAULT_CENTER, zoom = DEFAULT_ZOOM }: V1MapEmbedProps) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<KakaoMap | null>(null);
  const markersRef = useRef<Array<{ remove: () => void }>>([]);
  const [mapReady, setMapReady] = useState(false);
  const [status, setStatus] = useState("보고서 위치 불러오는 중…");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mapRef.current) return;
    let cancelled = false;
    loadKakaoMaps()
      .then(kakao => {
        const target = canvasRef.current;
        if (cancelled || !target || mapRef.current) return;
        mapRef.current = new KakaoMap(kakao, target, center, zoom);
        setMapReady(true);
      })
      .catch(() => {
        if (!cancelled) setStatus("지도를 불러오지 못했습니다.");
      });
    return () => {
      cancelled = true;
      markersRef.current.forEach(marker => marker.remove());
      markersRef.current = [];
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // 지도는 한 번만 만들고, 아래 effect가 center/zoom 변화를 반영한다.
  }, []);

  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.setView(center, zoom, { animate: false });
  }, [center, zoom, mapReady]);

  useEffect(() => {
    if (!mapReady) return;
    const controller = new AbortController();
    fetchReportsWithGeo(controller.signal)
      .then((reports: V1Report[]) => {
        const map = mapRef.current;
        if (!map) return;
        markersRef.current.forEach(marker => marker.remove());
        markersRef.current = [];
        const points: LatLngTuple[] = [];
        reports.forEach(report => {
          const coord = report.rep_coord;
          if (!coord) return;
          const position: LatLngTuple = [coord.lat, coord.lng];
          points.push(position);
          const marker = map.addMarker(position, "", { className: "report-map-marker", xAnchor: 0.5, yAnchor: 0.875 });
          marker.getElement().title = report.title;
          marker.bindPopup(buildPopup(report));
          markersRef.current.push(marker);
        });
        setStatus(`좌표 있는 보고서 ${reports.length}건`);
        if (points.length > 1) map.fitBounds(GeoBounds.fromPoints(points), { padding: [40, 40], maxZoom: 12 });
        else if (points.length === 1) map.setView(points[0], 11, { animate: false });
      })
      .catch(err => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setStatus("보고서 좌표를 불러오지 못했습니다.");
      });
    return () => controller.abort();
  }, [mapReady]);

  return (
    <div className="report-main-map-embed">
      <div ref={canvasRef} className="report-main-map-canvas report-main-map-canvas--full" aria-label="유적 지도" />
      <p className="report-main-map-embed-meta" aria-live="polite">{status}</p>
    </div>
  );
}

function buildPopup(report: V1Report) {
  const root = document.createElement("div");
  root.className = "report-main-map-popup-body";
  const title = document.createElement("strong");
  title.textContent = report.title;
  root.appendChild(title);
  if (report.address) {
    const address = document.createElement("span");
    address.textContent = report.address;
    root.appendChild(address);
  }
  return root;
}
