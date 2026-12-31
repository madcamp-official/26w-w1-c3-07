/**
 * S5-A 세션 종료 배너 — 하단 슬라이드업, 6초 자동 소멸 (FR-005).
 * 총 시청/부합 시간·비율, 이탈·복귀, 최대 이탈. 마스코트 "잘 다녀왔어요" 표정.
 */
import { useEffect, type CSSProperties } from "react";
import { useStore } from "zustand";
import { Owl } from "../components/Owl";
import { btnGhost, btnGoal } from "../components/controls";
import { fmtDuration, fmtPercent, openOptionsPage } from "../format";
import type { SessionLog } from "../../core/types";
import type { TtokbaroStore } from "../store";
import { OVERLAY_Z } from "./OverlayRoot";

const AUTO_DISMISS_MS = 6000;

export interface SessionEndBannerViewProps {
  log: SessionLog;
  onViewReport(): void;
  onClose(): void;
}

export function SessionEndBannerView({ log, onViewReport, onClose }: SessionEndBannerViewProps) {
  useEffect(() => {
    const id = window.setTimeout(onClose, AUTO_DISMISS_MS);
    return () => window.clearTimeout(id);
  }, [onClose]);

  const ratio = log.watchMs > 0 ? log.onGoalMs / log.watchMs : 0;

  return (
    <div className="pointer-events-none absolute inset-0" style={{ zIndex: OVERLAY_Z.banner }}>
      <div
        role="status"
        aria-live="polite"
        className="anim-slide-up pointer-events-auto absolute bottom-6 left-1/2 w-[min(480px,calc(100%-48px))] -translate-x-1/2 rounded-[14px] bg-white p-4 shadow-float"
      >
        <div className="flex items-center gap-2.5">
          <Owl mood="proud" size={40} className="shrink-0" />
          <div className="min-w-0">
            <p className="text-[14px] font-bold text-ink">세션 종료! 잘 다녀왔어요</p>
            <p className="mt-0.5 truncate text-[12px] text-ink-soft">
              {fmtDuration(log.watchMs)} 중 {fmtDuration(log.onGoalMs)}을 목적으로 시청 ({fmtPercent(ratio)})
            </p>
          </div>
        </div>
        <p className="mt-1.5 text-[11px] text-ink-soft">
          이탈 {log.driftCount}회 · 복귀 성공 {log.returnedCount}회 · 최대 이탈 {fmtDuration(log.maxDriftMs)}
        </p>
        <div className="mt-2.5 flex gap-1.5">
          <button type="button" className={`${btnGoal} flex-1 py-1.5 text-[12px]`} onClick={onViewReport}>
            리포트 보기
          </button>
          <button type="button" className={`${btnGhost} flex-1 py-1.5 text-[12px]`} onClick={onClose}>
            닫기
          </button>
        </div>
        <div
          aria-hidden
          className="ttok-drain mt-2 h-0.5 rounded-full bg-ongoal"
          style={{ "--drain-ms": `${AUTO_DISMISS_MS}ms` } as CSSProperties}
        />
      </div>
    </div>
  );
}

/** 컨테이너 — 스토어의 세션 종료 이벤트를 배너로 승격 (close는 안정 참조 → 6초 타이머 보장) */
export function SessionEndBanner({ store }: { store: TtokbaroStore }) {
  const endBanner = useStore(store, (s) => s.endBanner);
  const dismissEndBanner = useStore(store, (s) => s.dismissEndBanner);
  if (!endBanner) return null;
  return (
    <SessionEndBannerView
      log={endBanner}
      onViewReport={() => {
        openOptionsPage("report");
        dismissEndBanner();
      }}
      onClose={dismissEndBanner}
    />
  );
}
