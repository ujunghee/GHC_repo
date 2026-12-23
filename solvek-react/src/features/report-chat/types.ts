import type { Report } from "../report-search/types";

export type ChatCitation = {
  reportId: string;
  reportTitle: string;
  page: string;
  pageLabel: string;
  score: number;
  imageUrl: string;
  highlight?: string;
};

export type CompareReportAnswer = {
  reportId: string;
  title: string;
  answer: string;
  citations: ChatCitation[];
};

export type ChatMessage = {
  id: number;
  role: "assistant" | "user";
  text: string;
  imageUrl?: string;
  loading?: boolean;
  isError?: boolean;
  hasEvidence?: boolean;
  citations?: ChatCitation[];
  compareReports?: CompareReportAnswer[];
  drawingCandidates?: DrawingCandidate[];
};

export type DrawingCandidate = {
  id: number;
  pageLabel: string;
  typeLabel: string;
  similarity: number;
  reportTitle: string;
  title: string;
  thumbnailUrl?: string;
  mapOverlayImageUrl?: string;
  hasSource?: boolean;
};

export type AnswerEvidenceAction = "source" | "map";

export type AnswerFact = {
  label: string;
  value: string;
  actions: AnswerEvidenceAction[];
};

export type SourceDocument = {
  title: string;
  pageLabel: string;
  pageImageUrl?: string;
  similarityScore: number;
};

export type MapBaseLayer = {
  label: string;
  tone: "pin" | "survey" | "ruins" | "drawing";
};

export type MapLayerNode = {
  label: string;
  checked?: boolean;
  children?: MapLayerNode[];
};

export type MapDocument = {
  title: string;
  location: string;
  baseLayers: MapBaseLayer[];
  activeLayers: string[];
  advancedTabs: string[];
  layerRoots: MapLayerNode[];
};

export type RightPanelMode = "none" | "source" | "map";

export type ChatPageProps = {
  sessionId?: string;
  reports: Report[];
  initialMessages?: ChatMessage[];
  onSessionChange?: (reportIds: number[], messages: ChatMessage[]) => void;
  onBack: () => void;
};
