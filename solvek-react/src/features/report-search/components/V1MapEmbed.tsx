import { useEffect, useRef, useState } from "react";
import * as L from "leaflet";
import { fetchReportsWithGeo, VWORLD_BASE, type V1Report } from "../v1Api";

const DEFAULT_CENTER: [number, number] = [36.36, 128];
const DEFAULT_ZOOM = 8;

type V1MapEmbedProps = {
  center?: [number, number];
  zoom?: number;
};

export function V1MapEmbed({ center = DEFAULT_CENTER, zoom = DEFAULT_ZOOM }: V1MapEmbedProps) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);
  const [status, setStatus] = useState("보고서 위치 불러오는 중…");

  useEffect(() => {
    if (!canvasRef.current || mapRef.current) return;
    const map = L.map(canvasRef.current, {
      center,
      zoom,
      zoomControl: true,
      attributionControl: false,
    });
    L.tileLayer(VWORLD_BASE, { maxZoom: 19, attribution: "© VWorld" }).addTo(map);
    markersRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const frame = window.requestAnimationFrame(() => map.invalidateSize());
    return () => {
      window.cancelAnimationFrame(frame);
      // Leaflet finishes zoom animations on a 250ms timer that would touch the removed panes.
      (map as L.Map & { _animatingZoom?: boolean })._animatingZoom = false;
      map.stop();
      map.remove();
      mapRef.current = null;
      markersRef.current = null;
    };
  }, []);

  useEffect(() => {
    mapRef.current?.setView(center, zoom, { animate: false });
  }, [center, zoom]);

  useEffect(() => {
    const controller = new AbortController();
    fetchReportsWithGeo(controller.signal)
      .then((reports: V1Report[]) => {
        const group = markersRef.current;
        const map = mapRef.current;
        if (!group || !map) return;
        group.clearLayers();
        const bounds: L.LatLngExpression[] = [];
        reports.forEach(report => {
          const coord = report.rep_coord;
          if (!coord) return;
          const latLng: L.LatLngExpression = [coord.lat, coord.lng];
          bounds.push(latLng);
          L.marker(latLng, {
            icon: L.icon({
              iconUrl: "./image/icon/default/report.svg",
              iconSize: [32, 40],
              iconAnchor: [16, 35],
              popupAnchor: [0, -35],
              className: "report-map-marker",
            }),
            keyboard: true,
            title: report.title,
          })
            .bindPopup(`<strong>${escapeHtml(report.title)}</strong>${report.address ? `<br/><span>${escapeHtml(report.address)}</span>` : ""}`)
            .addTo(group);
        });
        setStatus(`좌표 있는 보고서 ${reports.length}건`);
        if (bounds.length > 1) map.fitBounds(L.latLngBounds(bounds), { padding: [40, 40], maxZoom: 12 });
        else if (bounds.length === 1) map.setView(bounds[0], 11, { animate: false });
      })
      .catch(err => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setStatus("보고서 좌표를 불러오지 못했습니다.");
      });
    return () => controller.abort();
  }, []);

  return (
    <div className="report-main-map-embed">
      <div ref={canvasRef} className="report-main-map-canvas report-main-map-canvas--full" aria-label="유적 지도" />
      <p className="report-main-map-embed-meta" aria-live="polite">{status}</p>
    </div>
  );
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
