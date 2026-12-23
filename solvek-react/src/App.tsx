import { useCallback, useMemo, useState } from "react";

import { ChatPage } from "./features/report-chat/ChatPage";
import {
  createChatSession,
  loadChatSessions,
  saveChatSessions,
  type ChatSessionRecord,
} from "./features/report-chat/chatHistory";
import type { ChatMessage } from "./features/report-chat/types";
import { MainSearchPage } from "./features/report-search/MainSearchPage";
import { reportData } from "./features/report-search/data";

type AppView = "search" | "chat";

export function App() {
  const [view, setView] = useState<AppView>("search");
  const [sessions, setSessions] = useState<ChatSessionRecord[]>(loadChatSessions);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);

  const activeSession = useMemo(
    () => sessions.find((session) => session.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );

  const activeReports = useMemo(() => {
    if (!activeSession) return [];
    return activeSession.reportIds
      .map((id) => reportData.find((report) => report.id === id))
      .filter((report): report is (typeof reportData)[number] => Boolean(report));
  }, [activeSession]);

  const startChat = useCallback((reportIds: number[]) => {
    const uniqueIds = Array.from(new Set(reportIds));
    if (uniqueIds.length === 0) return;
    const nextSession = createChatSession(uniqueIds);
    setSessions((current) => {
      const next = [nextSession, ...current];
      saveChatSessions(next);
      return next;
    });
    setActiveSessionId(nextSession.id);
    setView("chat");
  }, []);

  const openSession = useCallback((sessionId: string) => {
    setActiveSessionId(sessionId);
    setView("chat");
  }, []);

  const handleSessionChange = useCallback(
    (reportIds: number[], messages: ChatMessage[]) => {
      if (!activeSessionId) return;
      setSessions((current) => {
        const target = current.find((session) => session.id === activeSessionId);
        if (!target) return current;
        if (reportIds.length === 0) {
          const filtered = current.filter((session) => session.id !== activeSessionId);
          saveChatSessions(filtered);
          return filtered;
        }
        const sameReports =
          target.reportIds.length === reportIds.length &&
          target.reportIds.every((id, index) => id === reportIds[index]);
        const sameMessages =
          target.messages.length === messages.length &&
          JSON.stringify(target.messages) === JSON.stringify(messages);
        if (sameReports && sameMessages) return current;

        const updated: ChatSessionRecord = {
          ...target,
          reportIds,
          messages,
          updatedAt: Date.now(),
        };
        const next = [updated, ...current.filter((session) => session.id !== activeSessionId)];
        saveChatSessions(next);
        return next;
      });
    },
    [activeSessionId],
  );

  const removeSession = useCallback((sessionId: string) => {
    setSessions((current) => {
      const next = current.filter((session) => session.id !== sessionId);
      saveChatSessions(next);
      return next;
    });
    setActiveSessionId((current) => (current === sessionId ? null : current));
  }, []);

  const clearSessions = useCallback(() => {
    saveChatSessions([]);
    setSessions([]);
    setActiveSessionId(null);
  }, []);

  if (view === "chat" && activeSession) {
    return (
      <ChatPage
        key={activeSession.id}
        sessionId={activeSession.id}
        reports={activeReports}
        initialMessages={activeSession.messages}
        onSessionChange={handleSessionChange}
        onBack={() => setView("search")}
      />
    );
  }

  return (
    <MainSearchPage
      onStartChat={startChat}
      recentSessions={sessions}
      onOpenSession={openSession}
      onRemoveSession={removeSession}
      onClearSessions={clearSessions}
    />
  );
}
