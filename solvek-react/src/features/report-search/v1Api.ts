/** v1.0 backend (same host as the map app). */
export const V1_ORIGIN = "http://192.168.0.75:5173";
export const VWORLD_BASE = "https://xdworld.vworld.kr/2d/Base/service/{z}/{x}/{y}.png";

export type ReportCoord = {
  lat: number;
  lng: number;
  pnu?: string | null;
  source?: string;
};

export type V1Report = {
  id: string;
  title: string;
  address?: string | null;
  has_geo?: boolean;
  rep_coord?: ReportCoord | null;
  region_label?: string;
  region_labels?: string[];
  region?: {
    sido?: string | null;
    sigungu?: string | null;
    eupmyeondong?: string | null;
    ri?: string[] | null;
  } | null;
  publication_year?: number;
  publisher?: string | null;
};

type ReportsResponse = {
  items?: V1Report[];
};

let geoCache: V1Report[] | null = null;
let geoInflight: Promise<V1Report[]> | null = null;

export function v1MapUrl(center: [number, number] = [36.36, 128], zoom = 8) {
  const [lat, lng] = center;
  return `${V1_ORIGIN}/v1.0/map?c=${lat.toFixed(5)}%2C${lng.toFixed(5)}&z=${zoom}`;
}

export async function fetchReportsWithGeo(signal?: AbortSignal): Promise<V1Report[]> {
  if (geoCache) return geoCache;
  if (!geoInflight) {
    geoInflight = fetch(`${V1_ORIGIN}/api/v1/reports`)
      .then(async response => {
        if (!response.ok) throw new Error(`reports ${response.status}`);
        const data = (await response.json()) as ReportsResponse | V1Report[];
        const items = Array.isArray(data) ? data : data.items ?? [];
        geoCache = items.filter(item => item.has_geo && item.rep_coord && Number.isFinite(item.rep_coord.lat) && Number.isFinite(item.rep_coord.lng));
        return geoCache;
      })
      .finally(() => {
        geoInflight = null;
      });
  }
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  if (!signal) return geoInflight;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    geoInflight!.then(
      value => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      error => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

export function filterReportsByRegionLabels(reports: V1Report[], labels: string[]): V1Report[] {
  const active = labels.filter(label => label && label !== "전체" && !label.endsWith(" 전체"));
  if (!active.length) return reports;
  return reports.filter(report => {
    const hay = [
      report.address,
      report.region_label,
      ...(report.region_labels ?? []),
      report.region?.sido,
      report.region?.sigungu,
      report.region?.eupmyeondong,
      ...(report.region?.ri ?? []),
    ]
      .filter(Boolean)
      .join(" ");
    return active.every(label => hay.includes(label));
  });
}
