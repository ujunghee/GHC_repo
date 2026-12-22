import { useEffect, useRef, useState } from "react";
import type * as maplibregl from "maplibre-gl";
import { distanceMeters, type KakaoMap, type LatLngTuple } from "../kakaoMap";

export type MeasureTool = "radius" | "distance" | null;

const SOURCE_IDS = {
  circle: "measure-circle-src",
  line: "measure-line-src",
  points: "measure-points-src",
} as const;

const LAYER_IDS = {
  circleFill: "layer-measure-circle-fill",
  circleLine: "layer-measure-circle-line",
  line: "layer-measure-line",
  points: "layer-measure-points",
} as const;

// 디자인 토큰 --blue-500 (#1a76ff)
const COLOR_DISTANCE = "#1a76ff";
// 디자인 토큰 --blue-purple-500 (#5b1bc2)
const COLOR_RADIUS = "#5b1bc2";

function formatDistance(meters: number) {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

function formatBadgeDistance(meters: number) {
  if (meters < 1000) return `${Math.round(meters)}m`;
  const km = meters / 1000;
  return km >= 10 ? `${Math.round(km)}km` : `${km.toFixed(1)}km`;
}

// 도보 분당 67m(약 4km/h), 차량 분당 667m(약 40km/h, 일반 도로 평균 기준)
function formatDuration(meters: number, metersPerMinute: number) {
  const totalMinutes = Math.round(meters / metersPerMinute);
  if (totalMinutes < 1) return "1분 미만";
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}분`;
  return minutes === 0 ? `${hours}시간` : `${hours}시간 ${minutes}분`;
}

// 구면 측지선 공식으로 중심에서 정확히 radiusMeters 떨어진 72개 좌표를 계산한다.
function createCircleRing(center: LatLngTuple, radiusMeters: number, steps = 72): [number, number][] {
  const R = 6371000;
  const lat1 = (center[0] * Math.PI) / 180;
  const lng1 = (center[1] * Math.PI) / 180;
  const angularDist = radiusMeters / R;
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const bearing = (i / steps) * Math.PI * 2;
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(angularDist) +
      Math.cos(lat1) * Math.sin(angularDist) * Math.cos(bearing),
    );
    const lng2 = lng1 + Math.atan2(
      Math.sin(bearing) * Math.sin(angularDist) * Math.cos(lat1),
      Math.cos(angularDist) - Math.sin(lat1) * Math.sin(lat2),
    );
    ring.push([(lng2 * 180) / Math.PI, (lat2 * 180) / Math.PI]);
  }
  return ring;
}

const EMPTY_FC = { type: "FeatureCollection" as const, features: [] };

function ensureMeasureLayers(native: maplibregl.Map) {
  if (!native.getSource(SOURCE_IDS.circle)) {
    native.addSource(SOURCE_IDS.circle, { type: "geojson", data: EMPTY_FC });
  }
  if (!native.getLayer(LAYER_IDS.circleFill)) {
    native.addLayer({
      id: LAYER_IDS.circleFill,
      type: "fill",
      source: SOURCE_IDS.circle,
      paint: { "fill-color": COLOR_RADIUS, "fill-opacity": 0.18 },
    });
  }
  if (!native.getLayer(LAYER_IDS.circleLine)) {
    native.addLayer({
      id: LAYER_IDS.circleLine,
      type: "line",
      source: SOURCE_IDS.circle,
      paint: { "line-color": COLOR_RADIUS, "line-width": 2, "line-opacity": 0.7 },
    });
  }
  if (!native.getSource(SOURCE_IDS.line)) {
    native.addSource(SOURCE_IDS.line, { type: "geojson", data: EMPTY_FC });
  }
  if (!native.getLayer(LAYER_IDS.line)) {
    native.addLayer({
      id: LAYER_IDS.line,
      type: "line",
      source: SOURCE_IDS.line,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["coalesce", ["get", "color"], COLOR_DISTANCE], "line-width": 3 },
    });
  }
  if (!native.getSource(SOURCE_IDS.points)) {
    native.addSource(SOURCE_IDS.points, { type: "geojson", data: EMPTY_FC });
  }
  if (!native.getLayer(LAYER_IDS.points)) {
    native.addLayer({
      id: LAYER_IDS.points,
      type: "circle",
      source: SOURCE_IDS.points,
      paint: {
        "circle-radius": 5,
        "circle-color": "#ffffff",
        "circle-stroke-width": 3,
        "circle-stroke-color": ["coalesce", ["get", "color"], COLOR_DISTANCE],
      },
    });
  }
}

export function MapMeasureOverlay({
  map,
  activeTool,
  onFinishTool,
}: {
  map: KakaoMap | null;
  activeTool: MeasureTool;
  onFinishTool: () => void;
}) {
  const [mode, setMode] = useState<MeasureTool>(null);
  const [points, setPoints] = useState<LatLngTuple[]>([]);
  const [cursor, setCursor] = useState<LatLngTuple | null>(null);
  const [finished, setFinished] = useState(false);
  const [, setRenderTick] = useState(0);

  const stateRef = useRef({ mode, points, cursor, finished });
  stateRef.current = { mode, points, cursor, finished };
  const onFinishRef = useRef(onFinishTool);
  onFinishRef.current = onFinishTool;

  const clearAll = () => {
    setMode(null);
    setPoints([]);
    setCursor(null);
    setFinished(false);
    if (activeTool) onFinishRef.current();
  };

  // 반경/거리 버튼을 누르면 새 측정을 시작한다.
  useEffect(() => {
    if (!activeTool) return;
    setMode(activeTool);
    setPoints([]);
    setCursor(null);
    setFinished(false);
  }, [activeTool]);

  // 측정 모드일 때 커서를 crosshair로 표시한다.
  useEffect(() => {
    if (!map) return;
    const canvas = map.native.getCanvas();
    const measuring = !!activeTool && !finished;
    canvas.style.cursor = measuring ? "crosshair" : "";
    return () => {
      canvas.style.cursor = "";
    };
  }, [map, activeTool, finished]);

  // 지도 클릭·이동·우클릭 및 키보드(ESC, Backspace) 이벤트 처리.
  useEffect(() => {
    if (!map) return;
    const native = map.native;

    const finishMeasuring = () => {
      const { mode: curMode, points: curPoints, cursor: curCursor, finished: curFinished } = stateRef.current;
      if (!curMode || curFinished) return;
      if (curMode === "radius") {
        if (curPoints.length === 1 && curCursor) {
          setPoints([curPoints[0], curCursor]);
          setCursor(null);
          setFinished(true);
        } else if (curPoints.length === 0) {
          setMode(null);
        } else {
          setFinished(true);
        }
      } else {
        if (curPoints.length < 2) {
          setMode(null);
          setPoints([]);
          setCursor(null);
          setFinished(false);
        } else {
          setCursor(null);
          setFinished(true);
        }
      }
      onFinishRef.current();
    };

    const handleClick = (event: maplibregl.MapMouseEvent) => {
      const { mode: curMode, points: curPoints, finished: curFinished } = stateRef.current;
      if (!curMode || curFinished) return;
      const latLng: LatLngTuple = [event.lngLat.lat, event.lngLat.lng];
      if (curMode === "radius") {
        if (curPoints.length === 0) {
          setPoints([latLng]);
          setCursor(latLng);
        } else {
          setPoints([curPoints[0], latLng]);
          setCursor(null);
          setFinished(true);
          onFinishRef.current();
        }
      } else {
        setPoints(prev => [...prev, latLng]);
        setCursor(latLng);
      }
    };

    const handleMouseMove = (event: maplibregl.MapMouseEvent) => {
      const { mode: curMode, finished: curFinished } = stateRef.current;
      if (!curMode || curFinished) return;
      setCursor([event.lngLat.lat, event.lngLat.lng]);
    };

    const handleContextMenu = (event: maplibregl.MapMouseEvent) => {
      const { mode: curMode, finished: curFinished } = stateRef.current;
      if (!curMode || curFinished) return;
      event.preventDefault();
      finishMeasuring();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const { mode: curMode, finished: curFinished } = stateRef.current;
      if (!curMode || curFinished) return;
      if (event.key === "Escape") {
        event.preventDefault();
        finishMeasuring();
      } else if (event.key === "Backspace" && curMode === "distance") {
        event.preventDefault();
        setPoints(prev => prev.slice(0, -1));
      }
    };

    const handleMove = () => setRenderTick(n => n + 1);

    native.on("click", handleClick);
    native.on("mousemove", handleMouseMove);
    native.on("contextmenu", handleContextMenu);
    native.on("move", handleMove);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      native.off("click", handleClick);
      native.off("mousemove", handleMouseMove);
      native.off("contextmenu", handleContextMenu);
      native.off("move", handleMove);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [map]);

  // 측정 도형(원, 선, 점)을 MapLibre GeoJSON 소스에 실시간 반영한다.
  useEffect(() => {
    if (!map) return;
    const native = map.native;

    const syncGeometry = () => {
      ensureMeasureLayers(native);
      const circleSrc = native.getSource(SOURCE_IDS.circle) as maplibregl.GeoJSONSource | undefined;
      const lineSrc = native.getSource(SOURCE_IDS.line) as maplibregl.GeoJSONSource | undefined;
      const pointsSrc = native.getSource(SOURCE_IDS.points) as maplibregl.GeoJSONSource | undefined;
      if (!circleSrc || !lineSrc || !pointsSrc) return;

      if (!mode || points.length === 0) {
        circleSrc.setData(EMPTY_FC);
        lineSrc.setData(EMPTY_FC);
        pointsSrc.setData(EMPTY_FC);
        return;
      }

      if (mode === "radius") {
        const center = points[0];
        const edge = finished ? points[1] : cursor;
        const radiusMeters = edge ? distanceMeters(center, edge) : 0;
        circleSrc.setData(
          radiusMeters > 0
            ? {
                type: "FeatureCollection",
                features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [createCircleRing(center, radiusMeters)] } }],
              }
            : EMPTY_FC,
        );
        lineSrc.setData(
          edge && radiusMeters > 0
            ? {
                type: "FeatureCollection",
                features: [
                  {
                    type: "Feature",
                    properties: { color: COLOR_RADIUS },
                    geometry: { type: "LineString", coordinates: [[center[1], center[0]], [edge[1], edge[0]]] },
                  },
                ],
              }
            : EMPTY_FC,
        );
        const dotCoords = edge ? [center, edge] : [center];
        pointsSrc.setData({
          type: "FeatureCollection",
          features: dotCoords.map(pt => ({
            type: "Feature",
            properties: { color: COLOR_RADIUS },
            geometry: { type: "Point", coordinates: [pt[1], pt[0]] },
          })),
        });
      } else {
        circleSrc.setData(EMPTY_FC);
        const allPts = !finished && cursor ? [...points, cursor] : points;
        lineSrc.setData(
          allPts.length >= 2
            ? {
                type: "FeatureCollection",
                features: [
                  {
                    type: "Feature",
                    properties: { color: COLOR_DISTANCE },
                    geometry: { type: "LineString", coordinates: allPts.map(pt => [pt[1], pt[0]]) },
                  },
                ],
              }
            : EMPTY_FC,
        );
        pointsSrc.setData({
          type: "FeatureCollection",
          features: points.map(pt => ({
            type: "Feature",
            properties: { color: COLOR_DISTANCE },
            geometry: { type: "Point", coordinates: [pt[1], pt[0]] },
          })),
        });
      }
    };

    if (native.isStyleLoaded()) syncGeometry();
    native.on("style.load", syncGeometry);
    return () => {
      native.off("style.load", syncGeometry);
    };
  }, [map, mode, points, cursor, finished]);

  if (!map || !mode) return null;

  // 첫 클릭 전에는 커서를 따라다니는 시작 안내 팝업을 표시한다.
  if (points.length === 0) {
    if (!cursor || finished) return null;
    const tipPt = map.pointFromLatLng(cursor);
    return (
      <div className="report-map-measure-layer" aria-live="polite">
        <div
          className="report-map-measure-popup"
          style={{ left: `${tipPt.x + 14}px`, top: `${tipPt.y + 14}px` }}
        >
          <p className="body4-r-13" style={{ margin: 0, color: "var(--slate-700)", whiteSpace: "nowrap" }}>
            {mode === "radius" ? "지도를 클릭해 반경 중심을 지정하세요" : "지도를 클릭해 거리 측정을 시작하세요"}
          </p>
        </div>
      </div>
    );
  }

  const anchor = mode === "radius"
    ? (finished ? points[1] : cursor)
    : (!finished && cursor ? cursor : points[points.length - 1]);
  if (!anchor) return null;

  const anchorPt = map.pointFromLatLng(anchor);

  // 거리 측정 계산
  let segmentMeters = 0;
  let totalMeters = 0;
  const segmentBadges: Array<{ pos: { x: number; y: number }; label: string }> = [];

  if (mode === "radius") {
    totalMeters = distanceMeters(points[0], anchor);
  } else {
    let acc = 0;
    for (let i = 1; i < points.length; i++) {
      acc += distanceMeters(points[i - 1], points[i]);
      segmentBadges.push({
        pos: map.pointFromLatLng(points[i]),
        label: formatBadgeDistance(acc),
      });
    }
    if (!finished && cursor) {
      segmentMeters = distanceMeters(points[points.length - 1], cursor);
      totalMeters = acc + segmentMeters;
    } else {
      segmentMeters = points.length >= 2 ? distanceMeters(points[points.length - 2], points[points.length - 1]) : 0;
      totalMeters = acc;
    }
  }

  return (
    <div className="report-map-measure-layer" aria-live="polite">
      {mode === "distance" && segmentBadges.map((badge, index) => (
        <span
          key={index}
          className="report-map-measure-badge body5-sb-12"
          style={{ left: `${badge.pos.x}px`, top: `${badge.pos.y - 22}px` }}
        >
          {badge.label}
        </span>
      ))}

      <div
        className={`report-map-measure-popup${mode === "radius" ? " is-radius" : ""}`}
        style={{ left: `${anchorPt.x + 14}px`, top: `${anchorPt.y + 14}px` }}
        onClick={event => event.stopPropagation()}
      >
        <button type="button" className="report-map-measure-close" aria-label="측정 닫기" onClick={clearAll}>
          ✕
        </button>
        <dl className="report-map-measure-list">
          {mode === "distance" ? (
            <>
              <div>
                <dt>상대거리</dt>
                <dd>{formatDistance(segmentMeters)}</dd>
              </div>
              <div>
                <dt>총거리</dt>
                <dd>{formatDistance(totalMeters)}</dd>
              </div>
              <div>
                <dt>도보</dt>
                <dd>{formatDuration(totalMeters, 67)}</dd>
              </div>
              <div>
                <dt>차량</dt>
                <dd>{formatDuration(totalMeters, 667)}</dd>
              </div>
            </>
          ) : (
            <>
              <div>
                <dt>반경</dt>
                <dd>{formatDistance(totalMeters)}</dd>
              </div>
              <div>
                <dt>도보</dt>
                <dd>{formatDuration(totalMeters, 67)}</dd>
              </div>
              <div>
                <dt>차량</dt>
                <dd>{formatDuration(totalMeters, 667)}</dd>
              </div>
            </>
          )}
        </dl>
        {!finished && (
          <div className="report-map-measure-guide">
            {mode === "distance" && <p>부분취소 : 백스페이스</p>}
            <p>지정완료 : 마우스 오른쪽, ESC</p>
          </div>
        )}
      </div>
    </div>
  );
}
