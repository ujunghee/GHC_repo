import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import type { MouseEvent } from "react";

import { springSoft, tapScale } from "../../report-search/motionConfig";
import type { Report } from "../../report-search/types";

export type ReportChatSidePanelProps = {
  isOpen: boolean;
  reports: Report[];
  focusedReportId: number | null;
  onBack: () => void;
  onTogglePanel: () => void;
  onClosePanel: () => void;
  onSelectReport: (reportId: number) => void;
  onRemoveReport: (reportId: number) => void;
};

type TooltipState = {
  title: string;
  x: number;
  y: number;
};

export function ReportChatSidePanel({
  isOpen,
  reports,
  focusedReportId,
  onBack,
  onTogglePanel,
  onClosePanel,
  onSelectReport,
  onRemoveReport,
}: ReportChatSidePanelProps) {
  const [isDocHover, setIsDocHover] = useState(false);
  const [hoveredTrashId, setHoveredTrashId] = useState<number | null>(null);
  const [pendingDeleteReport, setPendingDeleteReport] = useState<Report | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const handleItemMouseMove = (event: MouseEvent<HTMLLIElement>, report: Report) => {
    setTooltip({
      title: report.title,
      x: event.clientX + 14,
      y: event.clientY + 14,
    });
  };

  const handleConfirmDelete = () => {
    if (!pendingDeleteReport) return;
    onRemoveReport(pendingDeleteReport.id);
    setPendingDeleteReport(null);
    setHoveredTrashId(null);
  };

  return (
    <>
      {/* 좌측 고정 60px 슬림 레일 (Figma 245:5751) */}
      <nav className="chat-rail" aria-label="채팅 탐색 메뉴">
        <div className="chat-rail__stack">
          <motion.button
            type="button"
            className="chat-rail__icon-btn"
            aria-label="홈으로"
            title="홈으로"
            onClick={onBack}
            {...tapScale}
          >
            <img src="./image/icon/chat/house-simple.svg" alt="" width={24} height={24} />
          </motion.button>

          <div className="chat-rail__divider" aria-hidden="true" />

          <motion.button
            type="button"
            className={`chat-rail__icon-btn${isOpen ? " is-active" : ""}`}
            aria-label={isOpen ? "보고서 목록 닫기" : "보고서 목록 열기"}
            aria-expanded={isOpen}
            onMouseEnter={() => setIsDocHover(true)}
            onMouseLeave={() => setIsDocHover(false)}
            onClick={() => {
              setIsDocHover(false);
              onTogglePanel();
            }}
            {...tapScale}
          >
            <img src="./image/icon/chat/sticky-note-text.svg" alt="" width={24} height={24} />
            <span className="chat-rail__badge">{reports.length}</span>
          </motion.button>
        </div>
      </nav>

      {/* 서류 아이콘 호버 시 다크 미니 팝업 (Figma 245:5751) */}
      <AnimatePresence>
        {!isOpen && isDocHover && reports.length > 0 && (
          <motion.div
            key="chat-rail-mini-popup"
            className="chat-rail__mini-popup"
            role="tooltip"
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -6 }}
            transition={{ duration: 0.14 }}
          >
            {reports.map((report) => (
              <div key={report.id} className="chat-rail__mini-popup-item">
                {report.title}
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* 서류 아이콘 클릭 시 열리는 300px 보고서 목록 패널 (Figma 245:5550, 245:6419) */}
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.aside
            key="chat-nav-panel"
            className="chat-nav-panel"
            aria-label="선택한 보고서 목록"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 300, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={springSoft}
          >
            <header className="chat-nav-panel__header">
              <h2 className="chat-nav-panel__title">
                <span>보고서 목록</span>
                <span>
                  <span className="chat-nav-panel__count">{reports.length}</span> 건
                </span>
              </h2>
              <button
                type="button"
                className="chat-nav-panel__close"
                aria-label="보고서 목록 닫기"
                onClick={onClosePanel}
              >
                <img src="./image/icon/chat/panel-close.svg" alt="" width={30} height={30} />
              </button>
            </header>

            <ul className="chat-nav-panel__list">
              {reports.map((report) => {
                const isFocused = focusedReportId === report.id;
                const isDeleting = pendingDeleteReport?.id === report.id;
                const isTrashActive = isDeleting || hoveredTrashId === report.id;

                return (
                  <li
                    key={report.id}
                    className={`chat-nav-item${isFocused ? " is-active" : ""}${isDeleting ? " is-deleting" : ""}`}
                    onMouseMove={(event) => handleItemMouseMove(event, report)}
                    onMouseLeave={() => setTooltip(null)}
                  >
                    <button
                      type="button"
                      className="chat-nav-item__main"
                      onClick={() => onSelectReport(report.id)}
                    >
                      <span className="chat-nav-item__pin" aria-hidden="true">
                        <img src="./image/icon/chat/location-pin-line.svg" alt="" width={18} height={18} />
                      </span>
                      <span className="chat-nav-item__label">{report.title}</span>
                    </button>

                    <button
                      type="button"
                      className="chat-nav-item__delete"
                      aria-label={`${report.title} 삭제`}
                      onMouseEnter={() => {
                        setHoveredTrashId(report.id);
                        setTooltip(null);
                      }}
                      onMouseLeave={() => setHoveredTrashId((cur) => (cur === report.id ? null : cur))}
                      onClick={(event) => {
                        event.stopPropagation();
                        setTooltip(null);
                        setPendingDeleteReport(report);
                      }}
                    >
                      <img
                        src={isTrashActive ? "./image/icon/chat/trash-simple-active.svg" : "./image/icon/chat/trash-simple.svg"}
                        alt=""
                        width={24}
                        height={24}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* 리스트 항목 호버 시 전체 보고서명 다크 툴팁 (Figma 245:6419) */}
      {isOpen && tooltip && !pendingDeleteReport && (
        <div
          className="chat-nav-tooltip"
          style={{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }}
          role="tooltip"
        >
          {tooltip.title}
        </div>
      )}

      {/* 삭제 아이콘 클릭 시 상단 중앙 확인 모달 (Figma 245:6185) */}
      <AnimatePresence>
        {pendingDeleteReport && (
          <motion.div
            key="chat-delete-modal"
            className="chat-delete-modal"
            role="dialog"
            aria-modal="true"
            aria-label="보고서 삭제 확인"
            initial={{ opacity: 0, y: -12, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%" }}
            exit={{ opacity: 0, y: -12, x: "-50%" }}
            transition={{ duration: 0.16 }}
          >
            <p className="chat-delete-modal__message">
              {pendingDeleteReport.title}을 삭제하시겠습니까?
            </p>
            <div className="chat-delete-modal__actions">
              <button
                type="button"
                className="chat-delete-modal__btn chat-delete-modal__btn--cancel"
                onClick={() => setPendingDeleteReport(null)}
              >
                아니오
              </button>
              <button
                type="button"
                className="chat-delete-modal__btn chat-delete-modal__btn--confirm"
                onClick={handleConfirmDelete}
              >
                예
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
