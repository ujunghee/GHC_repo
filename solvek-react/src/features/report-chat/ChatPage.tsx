import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

import {
  getSuggestionLabels,
  panelCollapseDelay,
  panelDefaultWidth,
  panelMaxWidth,
  panelMinWidth,
  sourceDocument,
  getRightPanelMaxWidth,
  getRightPanelDefaultWidth,
  getRightPanelWidth,
  sourcePanelMinWidth,
} from "./data";
import { fetchReportHints, fileToBase64, postChatAnswer, type HistoryTurn } from "./chatApi";
import { sanitizeMessagesForStorage } from "./chatHistory";
import type { ChatCitation, ChatMessage, ChatPageProps, DrawingCandidate, RightPanelMode, SourceDocument } from "./types";
import { reportData } from "../report-search/data";
import { buildGroupedReports, filterReportsByKeyword } from "../report-search/searchUtils";
import { springSoft, tapScale } from "../report-search/motionConfig";
import { ChatConversation } from "./components/ChatConversation";
import { ChatSearchModal } from "./components/ChatSearchModal";
import { MapPanel, type MapOverlayRequest } from "./components/MapPanel";
import { ReportChatSidePanel } from "./components/ReportChatSidePanel";
import { ResizeHandle } from "./components/ResizeHandle";
import { SourcePanel } from "./components/SourcePanel";

export function ChatPage({ sessionId, reports, initialMessages = [], onSessionChange, onBack }: ChatPageProps) {
  const [viewportWidth, setViewportWidth] = useState(() => (typeof window === "undefined" ? 1440 : window.innerWidth));
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>(() => initialMessages);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [focusedReportId, setFocusedReportId] = useState<number | null>(null);
  const [panelWidth, setPanelWidth] = useState(300);
  const [isPanelResizing, setIsPanelResizing] = useState(false);
  const [isPanelResizeHover, setIsPanelResizeHover] = useState(false);
  const [rightPanelMode, setRightPanelMode] = useState<RightPanelMode>("none");
  const [lastRightPanelMode, setLastRightPanelMode] = useState<Exclude<RightPanelMode, "none">>("source");
  const [sourcePanelWidth, setSourcePanelWidth] = useState(() =>
    getRightPanelWidth(typeof window === "undefined" ? 1440 : window.innerWidth, panelDefaultWidth),
  );
  const [isSourcePanelResizing, setIsSourcePanelResizing] = useState(false);
  const [isSourcePanelResizeHover, setIsSourcePanelResizeHover] = useState(false);
  const [activeSourceTitle, setActiveSourceTitle] = useState(sourceDocument.title);
  const [activeSource, setActiveSource] = useState<SourceDocument | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [remoteHints, setRemoteHints] = useState<string[]>([]);
  const [mapOverlayRequest, setMapOverlayRequest] = useState<MapOverlayRequest | null>(null);
  const isRightPanelOpen = rightPanelMode !== "none";
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHelperOpen, setSearchHelperOpen] = useState(false);
  const [searchClues, setSearchClues] = useState<string[]>([]);
  const [checkedSearchClues, setCheckedSearchClues] = useState<string[]>([]);
  const [panelReportIds, setPanelReportIds] = useState<number[]>(() => reports.map((report) => report.id));
  const [activeReportIds, setActiveReportIds] = useState<number[]>(() => reports.map((report) => report.id));
  const selectAllRef = useRef<HTMLInputElement>(null);
  const searchHelperPopupRef = useRef<HTMLDivElement>(null);
  const searchResultListRef = useRef<HTMLUListElement>(null);
  const pendingSearchScrollTopRef = useRef<number | null>(null);
  const panelCollapseTimerRef = useRef<number | null>(null);
  const chatAbortRef = useRef<AbortController | null>(null);
  const nextMessageIdRef = useRef(
    initialMessages.reduce((max, item) => Math.max(max, item.id), 0) + 1,
  );
  const onSessionChangeRef = useRef(onSessionChange);
  onSessionChangeRef.current = onSessionChange;
  const isChatCompact = viewportWidth <= 1100;
  const shouldPreferConversation = viewportWidth <= 1280;

  const panelReports = useMemo(
    () => reportData.filter((report) => panelReportIds.includes(report.id)),
    [panelReportIds],
  );
  const activeReports = useMemo(
    () => reportData.filter((report) => activeReportIds.includes(report.id)),
    [activeReportIds],
  );
  const baseSearchReports = useMemo(
    () => filterReportsByKeyword(reportData, searchQuery),
    [searchQuery],
  );
  const groupedSearchReports = useMemo(
    () => buildGroupedReports(baseSearchReports, checkedSearchClues),
    [baseSearchReports, checkedSearchClues],
  );
  const searchedReports = useMemo(() => {
    return [...baseSearchReports].sort((a, b) => {
      const aChecked = activeReportIds.includes(a.id);
      const bChecked = activeReportIds.includes(b.id);
      if (aChecked === bChecked) return 0;
      return aChecked ? -1 : 1;
    });
  }, [baseSearchReports, activeReportIds]);

  const hasPanelContent = panelReports.length > 0;
  const selectedCount = activeReports.length;
  const activePanelCount = panelReports.filter((report) => activeReportIds.includes(report.id)).length;
  const isAllChecked = panelReports.length > 0 && activePanelCount === panelReports.length;
  const isPartiallyChecked = activePanelCount > 0 && activePanelCount < panelReports.length;
  const reportTitle = activeReports[0]?.title ?? "보고서 선택";
  const fallbackSuggestionLabels = useMemo(() => getSuggestionLabels(activeReports), [activeReports]);
  const suggestionLabels = remoteHints.length > 0 ? remoteHints : fallbackSuggestionLabels;
  const hasSourceContent = messages.some(
    (item) =>
      item.role === "assistant" &&
      (item.hasEvidence || item.drawingCandidates?.length || (item.citations?.length ?? 0) > 0),
  );

  useEffect(() => {
    const controller = new AbortController();
    const singleSourceId = activeReports.length === 1 ? activeReports[0]?.sourceId : null;
    if (!singleSourceId) {
      setRemoteHints([]);
      return () => controller.abort();
    }

    fetchReportHints(singleSourceId, controller.signal).then((hints) => {
      if (!controller.signal.aborted) {
        setRemoteHints(hints.slice(0, 4));
      }
    });

    return () => controller.abort();
  }, [activeReports]);

  useEffect(() => {
    return () => {
      chatAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const handleResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  useEffect(() => {
    if (isChatCompact) {
      setIsPanelOpen(false);
      setIsPanelResizing(false);
      setRightPanelMode("none");
      setIsSourcePanelResizing(false);
      return;
    }

    if (shouldPreferConversation) {
      setRightPanelMode("none");
      setIsSourcePanelResizing(false);
    }
  }, [isChatCompact, shouldPreferConversation]);

  const clearPanelCollapseTimer = () => {
    if (panelCollapseTimerRef.current !== null) {
      window.clearTimeout(panelCollapseTimerRef.current);
      panelCollapseTimerRef.current = null;
    }
  };

  const schedulePanelCollapse = () => {
    if (panelCollapseTimerRef.current !== null) return;
    panelCollapseTimerRef.current = window.setTimeout(() => {
      panelCollapseTimerRef.current = null;
      setIsPanelOpen(false);
      setIsPanelResizing(false);
    }, panelCollapseDelay);
  };

  useEffect(() => {
    const nextReportIds = reports.map((report) => report.id);
    setPanelReportIds(nextReportIds);
    setActiveReportIds(nextReportIds);
    setMessages(initialMessages);
    nextMessageIdRef.current = initialMessages.reduce((max, item) => Math.max(max, item.id), 0) + 1;
    const firstCitation = [...initialMessages]
      .reverse()
      .find((item) => item.role === "assistant" && item.citations?.length)
      ?.citations?.[0];
    if (firstCitation) {
      setActiveSourceTitle(firstCitation.reportTitle);
      setActiveSource({
        title: firstCitation.reportTitle,
        pageLabel: firstCitation.pageLabel,
        pageImageUrl: firstCitation.imageUrl,
        similarityScore: firstCitation.score,
      });
    } else {
      setActiveSource(null);
    }
    setRightPanelMode("none");
  }, [sessionId]);

  useEffect(() => {
    if (messages.some((item) => item.loading)) return;
    onSessionChangeRef.current?.(panelReportIds, sanitizeMessagesForStorage(messages));
  }, [panelReportIds, messages]);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = isPartiallyChecked;
    }
  }, [isPartiallyChecked]);

  useEffect(() => {
    if (!isPanelResizing) return;

    const handlePointerMove = (event: PointerEvent) => {
      if (event.clientX < panelMinWidth) {
        setPanelWidth(panelMinWidth);
        schedulePanelCollapse();
        return;
      }

      clearPanelCollapseTimer();
      setPanelWidth(Math.min(panelMaxWidth, Math.max(panelMinWidth, event.clientX)));
    };

    const handlePointerUp = () => setIsPanelResizing(false);
    return bindResizeEvents(handlePointerMove, handlePointerUp);
  }, [isPanelResizing]);

  useEffect(() => {
    if (isChatCompact) return;
    setSourcePanelWidth(getRightPanelWidth(viewportWidth, isPanelOpen ? panelWidth : 0));
  }, [viewportWidth, isChatCompact]);

  useEffect(() => {
    if (isChatCompact) return;
    setSourcePanelWidth((current) =>
      Math.min(current, getRightPanelMaxWidth(viewportWidth, isPanelOpen ? panelWidth : 0)),
    );
  }, [isPanelOpen, panelWidth, viewportWidth, isChatCompact]);

  useEffect(() => {
    if (!isSourcePanelResizing) return;

    const handlePointerMove = (event: PointerEvent) => {
      const nextWidth = window.innerWidth - event.clientX;
      // Figma 245:10032: 오른쪽 경계를 일정 폭 이하로 드래그하면 지도를 끔
      if (nextWidth < 260) {
        setRightPanelMode("none");
        setIsSourcePanelResizing(false);
        setIsSourcePanelResizeHover(false);
        return;
      }
      const dynamicMaxWidth = getRightPanelMaxWidth(window.innerWidth, isPanelOpen ? panelWidth : 0);
      setSourcePanelWidth(Math.min(dynamicMaxWidth, Math.max(sourcePanelMinWidth, nextWidth)));
    };

    const handlePointerUp = () => setIsSourcePanelResizing(false);
    return bindResizeEvents(handlePointerMove, handlePointerUp);
  }, [isPanelOpen, isSourcePanelResizing, panelWidth]);

  useEffect(() => {
    if (isPanelOpen) clearPanelCollapseTimer();
  }, [isPanelOpen]);

  useEffect(() => () => clearPanelCollapseTimer(), []);

  useEffect(() => {
    if (!searchHelperOpen) return;

    const handlePointerDown = (event: globalThis.MouseEvent) => {
      const target = event.target as Node;
      if (searchHelperPopupRef.current?.contains(target)) return;
      if ((event.target as Element).closest?.("[data-chat-filter-trigger]")) return;
      setSearchHelperOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown, true);
    return () => document.removeEventListener("mousedown", handlePointerDown, true);
  }, [searchHelperOpen]);

  useLayoutEffect(() => {
    if (pendingSearchScrollTopRef.current === null) return;
    if (searchResultListRef.current) {
      searchResultListRef.current.scrollTop = pendingSearchScrollTopRef.current;
    }
    pendingSearchScrollTopRef.current = null;
  }, [searchedReports]);

  const toggleSearchClue = (value: string) => {
    setSearchClues((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value],
    );
    setCheckedSearchClues((current) => current.filter((item) => item !== value));
  };

  const toggleSearchClueChecked = (value: string) => {
    setCheckedSearchClues((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value],
    );
  };

  const resetSearchClues = () => {
    setSearchClues([]);
    setCheckedSearchClues([]);
  };

  const toggleReport = (reportId: number) => {
    setActiveReportIds((currentIds) => {
      const isSelected = currentIds.includes(reportId);
      if (!isSelected) return [...currentIds, reportId];
      if (currentIds.length <= 1) return currentIds;
      return currentIds.filter((id) => id !== reportId);
    });
  };

  const toggleAllReports = () => {
    setActiveReportIds((currentIds) => {
      const panelIds = panelReports.map((report) => report.id);
      if (panelIds.length === 0) return currentIds;
      if (panelIds.every((id) => currentIds.includes(id))) return [panelIds[0]];
      return Array.from(new Set([...currentIds, ...panelIds]));
    });
  };

  const toggleSearchReport = (reportId: number) => {
    pendingSearchScrollTopRef.current = searchResultListRef.current?.scrollTop ?? null;
    setPanelReportIds((currentIds) => (currentIds.includes(reportId) ? currentIds : [...currentIds, reportId]));
    toggleReport(reportId);
  };

  const removePanelReport = (reportId: number) => {
    const nextPanelReportIds = panelReportIds.filter((id) => id !== reportId);
    setPanelReportIds(nextPanelReportIds);

    setActiveReportIds((currentIds) => {
      const nextActiveIds = currentIds.filter((id) => id !== reportId);
      if (nextActiveIds.length > 0) return nextActiveIds;
      return nextPanelReportIds.length > 0 ? [nextPanelReportIds[0]] : [];
    });

    setFocusedReportId((current) => (current === reportId ? null : current));
  };

  const handleToggleSidePanel = () => {
    setIsPanelOpen((prev) => {
      const next = !prev;
      if (next && !isChatCompact) {
        setLastRightPanelMode("map");
        setRightPanelMode("map");
        setSourcePanelWidth(Math.min(600, getRightPanelMaxWidth(viewportWidth, 300)));
      }
      return next;
    });
  };

  const handleSelectSideReport = (reportId: number) => {
    setFocusedReportId((current) => (current === reportId ? null : reportId));
    if (!isChatCompact) {
      setLastRightPanelMode("map");
      setRightPanelMode("map");
    }
  };

  const openSourcePanel = (citation?: ChatCitation) => {
    if (isChatCompact) return;
    if (citation) {
      setActiveSourceTitle(citation.reportTitle);
      setActiveSource({
        title: citation.reportTitle,
        pageLabel: citation.pageLabel,
        pageImageUrl: citation.imageUrl,
        similarityScore: citation.score,
      });
    } else {
      setActiveSourceTitle(activeSource?.title ?? activeReports[0]?.title ?? sourceDocument.title);
    }
    setLastRightPanelMode("source");
    setRightPanelMode("source");
  };

  const openMapPanel = (candidate?: DrawingCandidate) => {
    if (isChatCompact) return;

    if (candidate) {
      setMapOverlayRequest({
        requestId: `${candidate.id}-${Date.now()}`,
        candidateId: candidate.id,
        imageUrl: candidate.mapOverlayImageUrl ?? "./image/sample/report-page-map.svg",
        title: candidate.title,
        reportTitle: candidate.reportTitle,
        pageLabel: candidate.pageLabel,
      });
    } else {
      setMapOverlayRequest(null);
    }

    setLastRightPanelMode("map");
    setRightPanelMode("map");
  };

  const closeRightPanel = () => {
    setRightPanelMode("none");
  };

  const toggleRightPanel = () => {
    if (isRightPanelOpen) {
      closeRightPanel();
      return;
    }

    if (lastRightPanelMode === "source") {
      setActiveSourceTitle(activeReports[0]?.title ?? sourceDocument.title);
    }

    setRightPanelMode(lastRightPanelMode);
  };

  const sendMessage = async (text: string, imageUrl?: string, imageFile?: File) => {
    const nextMessage = text.trim();
    if ((!nextMessage && !imageUrl) || activeReports.length === 0 || isSending) return;

    const reportIds = activeReports
      .map((report) => report.sourceId)
      .filter((id): id is string => Boolean(id));
    if (reportIds.length === 0) return;

    const titleBySourceId = new Map<string, string>();
    for (const report of activeReports) {
      if (report.sourceId) titleBySourceId.set(report.sourceId, report.title);
    }

    const history: HistoryTurn[] = [];
    for (let i = 0; i < messages.length - 1; i += 1) {
      const userMsg = messages[i];
      const assistantMsg = messages[i + 1];
      if (userMsg?.role === "user" && assistantMsg?.role === "assistant" && !assistantMsg.loading && !assistantMsg.isError && assistantMsg.text) {
        history.push({ q: userMsg.text, a: assistantMsg.text });
      }
    }

    const userMsgId = nextMessageIdRef.current++;
    const assistantMsgId = nextMessageIdRef.current++;

    setMessages((current) => [
      ...current,
      {
        id: userMsgId,
        role: "user",
        text: nextMessage,
        ...(imageUrl ? { imageUrl } : {}),
      },
      {
        id: assistantMsgId,
        role: "assistant",
        text: "",
        loading: true,
      },
    ]);
    setMessage("");
    setIsSending(true);

    chatAbortRef.current?.abort();
    const controller = new AbortController();
    chatAbortRef.current = controller;

    try {
      const encodedImage = imageFile ? await fileToBase64(imageFile) : null;
      const result = await postChatAnswer({
        reportIds,
        query: nextMessage || "첨부한 이미지와 관련된 내용을 찾아주세요.",
        history: history.slice(-6),
        image: encodedImage,
        titleBySourceId,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      const firstCitation = result.citations[0];
      if (firstCitation) {
        setActiveSourceTitle(firstCitation.reportTitle);
        setActiveSource({
          title: firstCitation.reportTitle,
          pageLabel: firstCitation.pageLabel,
          pageImageUrl: firstCitation.imageUrl,
          similarityScore: firstCitation.score,
        });
      }

      setMessages((current) =>
        current.map((item) =>
          item.id === assistantMsgId
            ? {
                ...item,
                loading: false,
                text: result.text,
                citations: result.citations,
                compareReports: result.compareReports,
                hasEvidence: result.citations.length > 0,
              }
            : item,
        ),
      );
    } catch (error) {
      if ((error as Error)?.name === "AbortError") return;
      const errorText = error instanceof Error ? error.message : "답변 생성 중 오류가 발생했습니다.";
      setMessages((current) =>
        current.map((item) =>
          item.id === assistantMsgId
            ? {
                ...item,
                loading: false,
                isError: true,
                text: errorText,
              }
            : item,
        ),
      );
    } finally {
      if (chatAbortRef.current === controller) {
        chatAbortRef.current = null;
      }
      setIsSending(false);
    }
  };

  return (
    <main className="bg-white h-screen overflow-hidden flex">
      <ReportChatSidePanel
        isOpen={!isChatCompact && isPanelOpen}
        reports={panelReports}
        focusedReportId={focusedReportId}
        onBack={onBack}
        onTogglePanel={handleToggleSidePanel}
        onClosePanel={() => setIsPanelOpen(false)}
        onSelectReport={handleSelectSideReport}
        onRemoveReport={removePanelReport}
      />

      <section className="relative flex-1 h-screen overflow-hidden" aria-label="보고서 채팅" style={{ minWidth: 0 }}>
        {!isChatCompact && (hasSourceContent || isRightPanelOpen) && (
          <motion.button
            className="absolute top-0 right-16 flex align-center justify-center z-index-2"
            type="button"
            aria-label={isRightPanelOpen ? "오른쪽 패널 접기" : "오른쪽 패널 펼치기"}
            aria-pressed={isRightPanelOpen}
            onClick={toggleRightPanel}
            style={{ top: "1.8rem" }}
            {...tapScale}
          >
            <i className={isRightPanelOpen ? "layout-right-active-icon" : "layout-right-inactive-icon"} aria-hidden="true"></i>
          </motion.button>
        )}

        <ChatConversation
          reportTitle={reportTitle}
          selectedCount={selectedCount}
          activeReports={activeReports}
          messages={messages}
          suggestionLabels={suggestionLabels}
          message={message}
          isSending={isSending}
          onBack={onBack}
          onMessageChange={setMessage}
          onSend={sendMessage}
          onOpenSource={openSourcePanel}
          onOpenMap={openMapPanel}
        />
      </section>

      <AnimatePresence initial={false}>
        {!isChatCompact && isRightPanelOpen && (
          <motion.aside
            key="right-panel"
            className="relative bg-white border-l border-slate-200 h-screen overflow-hidden"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: sourcePanelWidth, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={isSourcePanelResizing ? { duration: 0 } : springSoft}
            style={{ flexShrink: 0 }}
            aria-label={rightPanelMode === "source" ? "원문 보기" : "지도 보기"}
          >
            <ResizeHandle
              side="left"
              label="오른쪽 패널 너비 조절"
              active={isSourcePanelResizing}
              hovered={isSourcePanelResizeHover}
              onPointerDown={(event) => {
                event.preventDefault();
                setIsSourcePanelResizing(true);
              }}
              onMouseEnter={() => setIsSourcePanelResizeHover(true)}
              onMouseLeave={() => setIsSourcePanelResizeHover(false)}
            />
            <div className="h-full w-full overflow-hidden">
              <div className={rightPanelMode === "source" ? "h-full" : "hidden"} aria-hidden={rightPanelMode !== "source"}>
                <SourcePanel embedded title={activeSourceTitle} source={activeSource} />
              </div>
              <div className={rightPanelMode === "map" ? "h-full" : "hidden"} aria-hidden={rightPanelMode !== "map"}>
                <MapPanel
                  embedded
                  reports={panelReports}
                  focusedReportId={focusedReportId}
                  onFocusReport={setFocusedReportId}
                  overlayRequest={mapOverlayRequest}
                  onOverlayClear={() => setMapOverlayRequest(null)}
                />
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isSearchOpen && (
          <ChatSearchModal
            searchQuery={searchQuery}
            searchHelperOpen={searchHelperOpen}
            searchClues={searchClues}
            checkedSearchClues={checkedSearchClues}
            searchedReports={searchedReports}
            groupedSearchReports={groupedSearchReports}
            activeReportIds={activeReportIds}
            helperPopupRef={searchHelperPopupRef}
            resultListRef={searchResultListRef}
            onClose={() => setIsSearchOpen(false)}
            onQueryChange={setSearchQuery}
            onSubmit={() => setSearchHelperOpen(false)}
            onToggleHelper={() => setSearchHelperOpen((open) => !open)}
            onToggleClue={toggleSearchClue}
            onToggleClueChecked={toggleSearchClueChecked}
            onResetClues={resetSearchClues}
            onToggleReport={toggleSearchReport}
          />
        )}
      </AnimatePresence>
    </main>
  );
}

function bindResizeEvents(onMove: (event: PointerEvent) => void, onUp: () => void) {
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);

  return () => {
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
  };
}
