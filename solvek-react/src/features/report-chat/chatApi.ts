import type { ChatCitation, CompareReportAnswer } from "./types";

const API_BASE = "/api/v1";

type RawCitation = {
  page_range?: string | number | null;
  page?: string | number | null;
  score?: number | null;
  report_id?: string | null;
  highlights?: string[] | null;
  image_url?: string | null;
};

type SingleAnswerResponse = {
  mode?: string;
  answer?: string;
  grounded?: boolean;
  citations?: RawCitation[];
  report_id?: string;
  title?: string;
  available?: boolean;
  error?: string | null;
};

type CompareAnswerResponse = {
  mode: "compare";
  summary?: { status?: string; text?: string };
  reports?: SingleAnswerResponse[];
};

export type NormalizedChatAnswer = {
  text: string;
  citations: ChatCitation[];
  compareReports?: CompareReportAnswer[];
};

export type HistoryTurn = {
  q: string;
  a: string;
};

export function pageImageUrl(reportId: string, page: string | number) {
  const cleanPage = String(page).replace(/^p\.\s*/i, "").trim();
  const num = Number.parseInt(cleanPage, 10);
  const pageSeg = Number.isFinite(num) && num > 0 ? String(num) : cleanPage;
  return `${API_BASE}/reports/${encodeURIComponent(reportId)}/pages/${encodeURIComponent(pageSeg)}`;
}

function normalizeCitations(
  rawList: RawCitation[] | undefined,
  fallbackReportId: string,
  titleBySourceId: Map<string, string>,
): ChatCitation[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const result: ChatCitation[] = [];

  for (const item of rawList) {
    const rawPage = item.page_range ?? item.page;
    if (rawPage == null || String(rawPage).trim() === "") continue;
    const pageText = String(rawPage).trim();
    const firstPage = pageText.split(/[-~,]/)[0]?.trim() || pageText;
    const reportId = item.report_id || fallbackReportId;
    const key = `${reportId}:${firstPage}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const rawScore = typeof item.score === "number" ? item.score : 0;
    const score = rawScore <= 1 ? Math.round(rawScore * 100) : Math.round(rawScore);

    result.push({
      reportId,
      reportTitle: titleBySourceId.get(reportId) ?? reportId,
      page: firstPage,
      pageLabel: `p.${pageText}`,
      score: Math.max(0, Math.min(100, score)),
      imageUrl: item.image_url ? (item.image_url.startsWith("/") ? item.image_url : item.image_url) : pageImageUrl(reportId, firstPage),
      highlight: item.highlights?.[0],
    });
  }

  return result;
}

export async function fileToBase64(file: File): Promise<{ b64: string; mime: string } | null> {
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx < 0) return null;
    return { b64: dataUrl.slice(commaIdx + 1), mime: file.type || "image/png" };
  } catch {
    return null;
  }
}

export async function fetchReportHints(reportId: string, signal?: AbortSignal): Promise<string[]> {
  try {
    const response = await fetch(`${API_BASE}/reports/${encodeURIComponent(reportId)}/hints`, { signal });
    if (!response.ok) return [];
    const data = (await response.json()) as { hints?: unknown };
    if (!Array.isArray(data.hints)) return [];
    return data.hints.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  } catch {
    return [];
  }
}

export async function postChatAnswer({
  reportIds,
  query,
  titleBySourceId,
  history = [],
  image,
  signal,
}: {
  reportIds: string[];
  query: string;
  titleBySourceId: Map<string, string>;
  history?: HistoryTurn[];
  image?: { b64: string; mime: string } | null;
  signal?: AbortSignal;
}): Promise<NormalizedChatAnswer> {
  // v1.0 백엔드 비교 모드는 최대 2건 기준이므로 3건 이상이면 상위 2건으로 조회한다.
  const targetIds = reportIds.slice(0, 2);
  const body: Record<string, unknown> = {
    report_ids: targetIds,
    query: query.trim() || "이 이미지가 보고서 어디에 나오는지 찾아줘",
    top_k: 5,
  };
  if (history.length > 0 && !image) {
    body.history = history.slice(-6);
  }
  if (image) {
    body.image = image.b64;
    body.image_mime = image.mime;
  }

  const response = await fetch(`${API_BASE}/answer`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    let detail = "";
    try {
      const errJson = (await response.json()) as { detail?: string; message?: string };
      detail = errJson.detail || errJson.message || "";
    } catch {
      // ignore
    }
    throw new Error(detail || `챗봇 서버 응답 오류 (${response.status})`);
  }

  const data = (await response.json()) as SingleAnswerResponse & Partial<CompareAnswerResponse>;

  if (data.mode === "compare" && Array.isArray(data.reports)) {
    const compareReports: CompareReportAnswer[] = data.reports.map((item, idx) => {
      const reportId = item.report_id || targetIds[idx] || "";
      const title = item.title || titleBySourceId.get(reportId) || reportId;
      const citations = normalizeCitations(item.citations, reportId, titleBySourceId);
      return {
        reportId,
        title,
        answer: item.answer?.trim() || item.error || "해당 보고서에서 관련 내용을 찾지 못했습니다.",
        citations,
      };
    });
    const allCitations = compareReports.flatMap(r => r.citations);
    return {
      text: data.summary?.text?.trim() || "선택한 보고서 비교 결과입니다.",
      citations: allCitations,
      compareReports,
    };
  }

  const reportId = data.report_id || targetIds[0] || "";
  const citations = normalizeCitations(data.citations, reportId, titleBySourceId);
  const answerText =
    data.available === false
      ? "이 보고서는 아직 대화용 색인이 준비되지 않았습니다."
      : (data.answer?.trim() || "관련 내용을 찾지 못했습니다.");

  return {
    text: answerText,
    citations,
  };
}
