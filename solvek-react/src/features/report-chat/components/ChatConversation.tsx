import { FormEvent, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

import { answerFacts } from "../data";
import type { ChatCitation, ChatMessage, DrawingCandidate } from "../types";
import { springSnappy, springSoft, tapScale } from "../../report-search/motionConfig";
import { ChatAttachPreview } from "./ChatAttachPreview";
import type { Report } from "../../report-search/types";

type AttachedImage = {
  url: string;
  name: string;
  file: File;
};

type ChatConversationProps = {
  reportTitle: string;
  selectedCount: number;
  activeReports: Report[];
  messages: ChatMessage[];
  suggestionLabels: string[];
  message: string;
  isSending?: boolean;
  onBack: () => void;
  onMessageChange: (value: string) => void;
  onSend: (text: string, imageUrl?: string, imageFile?: File) => void;
  onOpenSource: (citation?: ChatCitation) => void;
  onOpenMap: (candidate?: DrawingCandidate) => void;
};

function renderFormattedText(text: string) {
  return text.split("\n").map((line, lineIdx, arr) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <span key={lineIdx}>
        {parts.map((part, idx) =>
          part.startsWith("**") && part.endsWith("**") ? (
            <strong key={idx} style={{ fontWeight: 600 }}>
              {part.slice(2, -2)}
            </strong>
          ) : (
            <span key={idx}>{part}</span>
          ),
        )}
        {lineIdx < arr.length - 1 && <br />}
      </span>
    );
  });
}

const ATTACHED_PLACEHOLDER = "이 이미지가 보고서 어디에 나오는지 찾아줘";
const DEFAULT_PLACEHOLDER = "보고서명, 유적명, 지역, 유물명으로 질문하기";
const AGENT_MODES = ["Agent", "요약 모드", "비교 모드"] as const;

export function ChatConversation({
  reportTitle,
  selectedCount,
  activeReports,
  messages,
  suggestionLabels,
  message,
  isSending = false,
  onBack,
  onMessageChange,
  onSend,
  onOpenSource,
  onOpenMap,
}: ChatConversationProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null);
  const [agentMode, setAgentMode] = useState<(typeof AGENT_MODES)[number]>("Agent");
  const [isAgentMenuOpen, setIsAgentMenuOpen] = useState(false);
  const dragCounterRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const canAttach = selectedCount > 0;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const acceptImageFile = (file: File) => {
    if (!file.type.startsWith("image/")) return;

    setAttachedImage((current) => {
      if (current?.url) URL.revokeObjectURL(current.url);
      return { url: URL.createObjectURL(file), name: file.name, file };
    });

    if (!message.trim()) {
      onMessageChange(ATTACHED_PLACEHOLDER);
    }
  };

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canAttach || !event.dataTransfer.types.includes("Files")) return;

    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current += 1;
    setIsDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canAttach) return;

    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current -= 1;

    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setIsDragging(false);
    }
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canAttach || !event.dataTransfer.types.includes("Files")) return;

    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canAttach) return;

    event.preventDefault();
    event.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragging(false);

    const file = event.dataTransfer.files[0];
    if (file) acceptImageFile(file);
  };

  const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) acceptImageFile(file);
    event.target.value = "";
  };

  const removeAttachedImage = () => {
    setAttachedImage((current) => {
      if (current?.url) URL.revokeObjectURL(current.url);
      return null;
    });

    if (message === ATTACHED_PLACEHOLDER) {
      onMessageChange("");
    }
  };

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!canAttach || isSending) return;

    const text = message.trim();
    const imageUrl = attachedImage?.url;
    const imageFile = attachedImage?.file;

    if (!text && !imageUrl) return;

    onSend(text || ATTACHED_PLACEHOLDER, imageUrl, imageFile);
    setAttachedImage(null);
    onMessageChange("");
  };

  return (
    <div
      className="h-full flex flex-col relative"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <AnimatePresence>
        {isDragging && canAttach && (
          <motion.div
            key="chat-drop-overlay"
            className="chat-drop-overlay flex flex-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            aria-hidden="true"
          >
            <span className="chat-drop-overlay__message body2-m-16">드롭하여 첨부 해주세요.</span>
          </motion.div>
        )}
      </AnimatePresence>

      <header className="chat-topbar">
        <button
          type="button"
          className="chat-topbar__back"
          aria-label="이전 화면으로"
          onClick={onBack}
        >
          <img src="./image/icon/chat/arrow-left.svg" alt="" width={24} height={24} />
        </button>
        <h1 className="chat-topbar__title">
          <span className="chat-topbar__title-text">
            {reportTitle}
            {selectedCount > 1 ? " 외" : ""}
          </span>
          <span className="chat-topbar__title-count">
            <strong>{selectedCount > 1 ? selectedCount - 1 : selectedCount}</strong> 건
          </span>
        </h1>
      </header>

      <div className="flex-1 overflow-auto flex justify-center">
        <div className="w-full px-16" style={{ maxWidth: "76.4rem", paddingTop: "3.6rem" }}>
          {selectedCount === 0 ? (
            <div className="text-center" style={{ paddingTop: "12rem" }}>
              <p className="body2-sb-16 color-slate-900 mb-8">보고서를 선택해주세요</p>
              <p className="body2-r-16 color-slate-500">보고서를 1건 이상 선택해야 대화할 수 있습니다.</p>
            </div>
          ) : (
            <>
              <p className="body3-r-14 color-slate-700 mb-8 text-left">
                선택한 보고서는 총 {selectedCount} 건 입니다. 최대 2건까지 대화할 수 있어요.
              </p>
              <p className="body2-m-16 color-slate-900 mb-24 text-left">도움이 필요한가요?</p>

              {messages.length === 0 ? (
                <div className="chat-suggestion-list">
                  {suggestionLabels.map((label) => (
                    <motion.button
                      key={label}
                      className="chat-suggestion-item"
                      type="button"
                      disabled={isSending}
                      onClick={() => onSend(label)}
                      {...tapScale}
                    >
                      {label}
                    </motion.button>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col gap-16">
                  {messages.map((item) => (
                    <motion.div
                      key={item.id}
                      className={item.role === "user" ? "flex justify-end" : "flex justify-start"}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={springSnappy}
                    >
                      <div
                        className={
                          item.role === "user"
                            ? "bg-slate-50 radius-md-8 px-16 py-12 w-fit flex flex-col gap-8"
                            : "px-16 py-12 w-fit"
                        }
                        style={{ maxWidth: "64rem" }}
                      >
                        {item.loading ? (
                          <div className="flex align-center gap-8 body2-r-16 color-slate-500">
                            <span>답변을 생성하고 있습니다...</span>
                          </div>
                        ) : (
                          item.text && (
                            <p
                              className={`body2-r-16 line-160 ${item.isError ? "color-red-500" : "color-slate-900"}`}
                              style={{ whiteSpace: "pre-wrap" }}
                            >
                              {renderFormattedText(item.text)}
                            </p>
                          )
                        )}
                        {item.role === "user" && item.imageUrl && (
                          <div className="chat-message-image">
                            <img src={item.imageUrl} alt="첨부 이미지" />
                          </div>
                        )}
                        {item.role === "assistant" && item.compareReports && item.compareReports.length > 0 && (
                          <div className="mt-16 flex flex-col gap-12">
                            {item.compareReports.map((sub) => (
                              <div key={sub.reportId} className="border border-slate-200 radius-md-8 bg-slate-50 px-16 py-12">
                                <p className="body3-sb-14 color-slate-900 mb-6">{sub.title}</p>
                                <p className="body3-r-14 color-slate-700 line-160" style={{ whiteSpace: "pre-wrap" }}>
                                  {renderFormattedText(sub.answer)}
                                </p>
                                {sub.citations.length > 0 && (
                                  <div className="flex flex-wrap gap-6 mt-8">
                                    {sub.citations.map((citation) => (
                                      <button
                                        key={`${citation.reportId}-${citation.page}`}
                                        type="button"
                                        className="border border-slate-300 bg-white radius-sm-6 px-10 py-4 body5-m-12 color-blue-500"
                                        onClick={() => onOpenSource(citation)}
                                      >
                                        원문 {citation.pageLabel} ({citation.score}%)
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        {item.role === "assistant" && !item.compareReports?.length && item.citations && item.citations.length > 0 && (
                          <div className="flex flex-wrap align-center gap-8 mt-12">
                            {item.citations.map((citation) => (
                              <button
                                key={`${citation.reportId}-${citation.page}`}
                                type="button"
                                className="border border-slate-300 bg-white radius-sm-6 px-12 py-6 body4-m-13 color-slate-700 flex align-center gap-6"
                                onClick={() => onOpenSource(citation)}
                              >
                                <span>원문 {citation.pageLabel}</span>
                                <span className="color-blue-500">{citation.score}%</span>
                              </button>
                            ))}
                            <button
                              type="button"
                              className="border border-slate-300 bg-white radius-sm-6 px-12 py-6 body4-m-13 color-slate-700"
                              onClick={() => onOpenMap()}
                            >
                              지도 보기
                            </button>
                          </div>
                        )}
                        {item.role === "assistant" && item.hasEvidence && !item.citations?.length && (
                          <EvidenceSummary activeReports={activeReports} onOpenSource={() => onOpenSource()} onOpenMap={onOpenMap} />
                        )}
                        {item.role === "assistant" && item.drawingCandidates && (
                          <DrawingCandidateSummary
                            candidates={item.drawingCandidates}
                            onOpenSource={() => onOpenSource()}
                            onOpenMap={onOpenMap}
                          />
                        )}
                      </div>
                    </motion.div>
                  ))}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <form className="px-24 pb-24 flex justify-center" onSubmit={handleFormSubmit}>
        <div className="chat-compose-wrap">
          <p className="chat-compose-hint">
            예: 두 보고서의 조사 위치를 비교해줘 &nbsp;&nbsp;|&nbsp;&nbsp; A 보고서의 주요 유물은?
          </p>

          <label className="blind" htmlFor="chat-file-attach">
            파일 첨부
          </label>
          <input
            id="chat-file-attach"
            ref={fileInputRef}
            className="blind"
            type="file"
            accept="image/*"
            onChange={handleFileInputChange}
          />

          <div className="chat-compose-box">
            {attachedImage && (
              <ChatAttachPreview url={attachedImage.url} name={attachedImage.name} onRemove={removeAttachedImage} />
            )}

            <label className="blind" htmlFor="chat-message-input">
              채팅 메시지
            </label>
            <textarea
              id="chat-message-input"
              className="chat-compose-textarea"
              rows={2}
              value={message}
              onChange={(event) => onMessageChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  handleFormSubmit(event);
                }
              }}
              placeholder={attachedImage ? ATTACHED_PLACEHOLDER : DEFAULT_PLACEHOLDER}
            />

            <div className="chat-compose-toolbar">
              <div className="chat-compose-toolbar__left">
                <button
                  type="button"
                  className={`chat-agent-pill${isAgentMenuOpen ? " is-open" : ""}`}
                  aria-haspopup="menu"
                  aria-expanded={isAgentMenuOpen}
                  onClick={() => setIsAgentMenuOpen((open) => !open)}
                >
                  <span>{agentMode}</span>
                  <img
                    className="chat-agent-pill__caret"
                    src="./image/icon/chat/chevron-down.svg"
                    alt=""
                    width={8}
                    height={4}
                  />
                </button>

                {isAgentMenuOpen && (
                  <div className="chat-agent-menu" role="menu">
                    {AGENT_MODES.map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        role="menuitem"
                        className={`chat-agent-menu__item${agentMode === mode ? " is-selected" : ""}`}
                        onClick={() => {
                          setAgentMode(mode);
                          setIsAgentMenuOpen(false);
                        }}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                )}

                <motion.button
                  className="chat-compose-file-btn"
                  type="button"
                  aria-label="파일 첨부"
                  disabled={!canAttach || isSending}
                  onClick={() => fileInputRef.current?.click()}
                  {...tapScale}
                >
                  <img src="./image/icon/chat/file-add.svg" alt="" width={26} height={26} />
                </motion.button>
              </div>

              <motion.button
                className="chat-compose-send-btn"
                type="submit"
                aria-label="질문 전송"
                disabled={!canAttach || isSending || (!message.trim() && !attachedImage)}
                {...tapScale}
              >
                <img src="./image/icon/chat/arrow-up.svg" alt="" width={16} height={16} />
              </motion.button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}

function DrawingCandidateSummary({
  candidates,
  onOpenSource,
  onOpenMap,
}: {
  candidates: NonNullable<ChatMessage["drawingCandidates"]>;
  onOpenSource: () => void;
  onOpenMap: (candidate: DrawingCandidate) => void;
}) {
  const [activeCandidateId, setActiveCandidateId] = useState<number | null>(null);
  const [activeCandidateAction, setActiveCandidateAction] = useState<"map" | "source" | null>(null);

  return (
    <div className="mt-32 w-full" style={{ maxWidth: "56rem" }}>
      <p className="body2-sb-16 color-slate-900 mb-16">
        유사후보 <strong className="color-blue-500">{candidates.length}</strong> 건
      </p>

      <div className="flex flex-col gap-20">
        {candidates.map((candidate) => {
          const isMapActive = activeCandidateId === candidate.id && activeCandidateAction === "map";
          const isSourceActive = activeCandidateId === candidate.id && activeCandidateAction === "source";

          return (
            <div
              className={`border ${activeCandidateId === candidate.id ? "border-blue-500" : "border-slate-300"} radius-md-8 bg-white p-16 flex flex-wrap gap-16`}
              key={candidate.id}
            >
              <div
                className="bg-slate-50 radius-md-8 flex flex-center overflow-hidden flex-none"
                style={{ width: "15rem", height: "15rem" }}
                aria-hidden="true"
              >
                {candidate.thumbnailUrl ? (
                  <img className="w-full h-full" src={candidate.thumbnailUrl} alt="" style={{ objectFit: "cover" }} />
                ) : (
                  <i className="not-file" style={{ width: "3.2rem", height: "3.2rem", margin: 0 }}></i>
                )}
              </div>

              <div className="flex-1" style={{ flexBasis: "28rem", minWidth: 0, paddingTop: "0.2rem" }}>
                <div className="flex align-center gap-8 mb-12">
                  <span className="body3-m-14 color-slate-700">{candidate.pageLabel}</span>
                  <span className="border-l border-slate-300" style={{ height: "1.8rem" }} aria-hidden="true"></span>
                  <span className="body3-sb-14 color-slate-900">{candidate.typeLabel}</span>
                  <span className="body4-r-13 color-orange-500">유사도 {candidate.similarity}%</span>
                </div>

                <p className="body3-m-14 color-slate-700 mb-6">{candidate.reportTitle}</p>
                <p className="body2-sb-16 color-slate-900 mb-20">{candidate.title}</p>

                <div className="flex align-center gap-8 flex-wrap">
                  <motion.button
                    className={`${isMapActive ? "blue-button-32" : "slate-50-button-32"} gap-8`}
                    type="button"
                    onClick={() => {
                      setActiveCandidateId(candidate.id);
                      setActiveCandidateAction("map");
                      onOpenMap(candidate);
                    }}
                    {...tapScale}
                  >
                    <i className="map-icon" aria-hidden="true" style={isMapActive ? { filter: "brightness(0) invert(1)" } : undefined}></i>
                    <span>지도에서 보기</span>
                  </motion.button>

                  {candidate.hasSource && (
                    <motion.button
                      className={isSourceActive ? "blue-button-32" : "slate-50-button-32"}
                      type="button"
                      onClick={() => {
                        setActiveCandidateId(candidate.id);
                        setActiveCandidateAction("source");
                        onOpenSource();
                      }}
                      {...tapScale}
                    >
                      <span>원문 보기</span>
                    </motion.button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EvidenceSummary({
  activeReports,
  onOpenSource,
  onOpenMap,
}: {
  activeReports: Report[];
  onOpenSource: () => void;
  onOpenMap: () => void;
}) {
  const [toastVisible, setToastVisible] = useState(false);

  const reportTitle = activeReports[0]?.title ?? "함안 우거리 토기가마";
  const summaryTitle = "1. 조사 개요 및 환경";
  const summaryText = "조사 개요와 자연 및 역사 고고환경을 기준으로 보고서의 핵심 내용을 정리합니다.";

  const getCopyText = () => [summaryTitle, summaryText].join("\n\n");

  const handleCopySummary = async () => {
    const text = getCopyText();

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.left = "-9999px";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }

    setToastVisible(true);
    window.setTimeout(() => setToastVisible(false), 1800);
  };

  return (
    <>
      <AnimatePresence>
        {toastVisible && (
          <motion.div
            key="copy-toast"
            className="toast active bg-blue-50 radius-md-8 shadow-lg px-16 py-8 flex align-center gap-6 z-index-10"
            role="status"
            initial={{ opacity: 0, y: -32, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%" }}
            exit={{ opacity: 0, y: -24, x: "-50%" }}
            transition={springSoft}
            style={{ top: "3.2rem", left: "50%", visibility: "visible", transition: "none" }}
          >
            <span className="body2-sb-16 color-blue-500">복사 완료</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mt-20">
        <p className="body2-sb-16 color-slate-900 mb-8">{reportTitle}</p>
        <ul className="flex flex-col gap-8 mb-16">
          {answerFacts.map((fact) => (
            <li key={fact.label} className="body2-r-16 color-slate-900 line-160 flex align-center gap-8 flex-wrap">
              <span className="body2-m-16 color-slate-700">- {fact.label}:</span>
              <span>{fact.value}</span>
              {fact.actions.includes("source") && (
                <motion.button
                  className="evidence-action evidence-action--source radius-full px-10 h-28 flex align-center justify-center"
                  type="button"
                  onClick={onOpenSource}
                  {...tapScale}
                >
                  <span className="body3-r-14 color-slate-500">원문 p.12 ~ 16</span>
                </motion.button>
              )}
              {fact.actions.includes("map") && (
              <motion.button
                className="evidence-action evidence-action--map radius-full px-10 h-28 flex align-center justify-center"
                type="button"
                onClick={onOpenMap}
                {...tapScale}
              >
                  <span className="body3-r-14 color-blue-500">지도</span>
                </motion.button>
              )}
            </li>
          ))}
        </ul>

        <div className="bg-slate-50 radius-md-8 px-16 py-16">
          <div className="flex align-start justify-between gap-8">
            <div className="flex-1">
              <p className="body2-sb-16 color-slate-900 mb-8">{summaryTitle}</p>
              <p className="body2-r-16 color-slate-700 line-160">{summaryText}</p>
            </div>
            <motion.button
              className="flex align-center justify-center flex-none p-0"
              type="button"
              aria-label="핵심 내용 복사"
              onClick={handleCopySummary}
              {...tapScale}
            >
              <i className="copy-icon" aria-hidden="true"></i>
            </motion.button>
          </div>
        </div>
      </div>
    </>
  );
}
