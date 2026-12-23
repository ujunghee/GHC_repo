import type { ChatMessage } from "./types";

export type ChatSessionRecord = {
  id: string;
  reportIds: number[];
  messages: ChatMessage[];
  updatedAt: number;
};

const SESSIONS_KEY = "solvek.report-chat-sessions.v1";
const MAX_SESSIONS = 20;

export function createChatSession(reportIds: number[]): ChatSessionRecord {
  const uniqueIds = Array.from(new Set(reportIds));
  return {
    id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    reportIds: uniqueIds,
    messages: [],
    updatedAt: Date.now(),
  };
}

export function sanitizeMessagesForStorage(messages: ChatMessage[]): ChatMessage[] {
  return messages
    .filter((msg) => !msg.loading)
    .map((msg) => {
      // blob: URL은 새로고침 후 만료되므로 저장 시 제외한다.
      if (msg.imageUrl?.startsWith("blob:")) {
        const { imageUrl: _ignored, ...rest } = msg;
        return rest;
      }
      return msg;
    });
}

export function loadChatSessions(): ChatSessionRecord[] {
  try {
    const raw = window.localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ChatSessionRecord =>
          Boolean(item) &&
          typeof item.id === "string" &&
          Array.isArray(item.reportIds) &&
          item.reportIds.length > 0 &&
          item.reportIds.every((id: unknown) => typeof id === "number") &&
          Array.isArray(item.messages),
      )
      .slice(0, MAX_SESSIONS);
  } catch {
    return [];
  }
}

export function saveChatSessions(sessions: ChatSessionRecord[]): void {
  try {
    window.localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions.slice(0, MAX_SESSIONS)));
  } catch {
    // Private mode or full storage: keep in-memory only.
  }
}
