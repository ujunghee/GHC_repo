import type { HelperCategory } from "./types";

import reportsSource from './reports-source.json';

// Snapshot of the existing v1.0 catalog; sourceId preserves the upstream identifier.
export const reportData = reportsSource.items;

export const filterChips = ["부산", "테스트123", "통일신라", "테스트456", "동일신라", "동일신라", "동일신라", "1234", "삼한시대"];
export const suggestions = ["좌표 있음 보고서", "토기가마", "왕흥사지 보고서"];

export const helperCategories: HelperCategory[] = [
  { key: "region", label: "지역", options: ["서울", "부산", "대구", "인천", "광주", "대전", "경기"] },
  { key: "location", label: "소재지", options: ["함안", "김해", "창녕", "고성", "합천", "의령", "산청"] },
  { key: "era", label: "시대", options: ["삼한시대", "가야", "삼국시대", "통일신라", "고려", "조선"] },
];
