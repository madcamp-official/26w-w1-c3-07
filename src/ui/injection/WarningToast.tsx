/**
 * S3-L1 경고 토스트 — 좌하단, 8초 자동 닫힘, 시청은 계속 (FR-004).
 * 마스코트 온화 표정 + 책망 없는 2줄 카피 + [목적으로 돌아가기][계속 보기][x]
 */
import { useEffect, type CSSProperties } from "react";
import { useStore } from "zustand";
import { Owl } from "../components/Owl";
import { btnGhost, btnGoal } from "../components/controls";
import { koreanParticle } from "../format";
import type { TtokbaroStore } from "../store";
import { OVERLAY_Z } from "./OverlayRoot";

const AUTO_CLOSE_MS = 8000;

export interface WarningToastViewProps {
  goal: string;
  onReturn(): void;
  onKeep(): void;
  onDismiss(): void;
}

export function WarningToastView({ goal, onReturn, onKeep, onDismiss }: WarningToastViewProps) {
  // 8초 자동 닫힘 (진행 바는 CSS 애니메이션)
  useEffect(() => {
    const id = window.setTimeout(onDismiss, AUTO_CLOSE_MS);
    return () => window.clearTimeout(id);
  }, [onDismiss]);

  return (
    <div className="pointer-events-none absolute inset-0" style={{ zIndex: OVERLAY_Z.toast }}>
      <div
        role="status"
        aria-live="polite"
        className="anim-toast-in pointer-events-auto absolute bottom-6 left-6 w-[300px] rounded-[14px] bg-white p-3.5 shadow-float"
      >
        <div className="flex items-start gap-2.5">
          <Owl mood="calm" size={36} className="mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="text-[13px] font-semibold leading-snug text-ink">
              이 영상은 &lsquo;{goal}&rsquo;{koreanParticle(goal, "와", "과")} 관련이 없어 보여요.
            </p>
            <p className="mt-0.5 text-[12px] text-ink-soft">보러 온 게 아니었죠?</p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="토스트 닫기"
            className="ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-black/10"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
              <path d="M1.5 1.5 L8.5 8.5 M8.5 1.5 L1.5 8.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="mt-2.5 flex gap-1.5">
          <button type="button" className={`${btnGoal} flex-1 py-1.5 text-[12px]`} onClick={onReturn}>
            목적으로 돌아가기
          </button>
          <button type="button" className={`${btnGhost} flex-1 py-1.5 text-[12px]`} onClick={onKeep}>
            계속 보기
          </button>
        </div>
        <div
          aria-hidden
          className="ttok-drain mt-2 h-0.5 rounded-full bg-goal"
          style={{ "--drain-ms": `${AUTO_CLOSE_MS}ms` } as CSSProperties}
        />
      </div>
    </div>
  );
}

/** 컨테이너 — 스토어의 L1 경고를 뷰로 승격 (dismiss는 안정 참조 → 8초 타이머 보장) */
export function WarningToast({ store }: { store: TtokbaroStore }) {
  const warning = useStore(store, (s) => s.warning);
  const dismiss = useStore(store, (s) => s.dismissWarning);
  const respond = useStore(store, (s) => s.respondWarning);
  if (!warning || warning.payload.level !== 1 || !warning.payload.goal) return null;
  return (
    <WarningToastView
      goal={warning.payload.goal}
      onReturn={() => respond(1, "return-to-goal")}
      onKeep={() => respond(1, "keep-watching")}
      onDismiss={dismiss}
    />
  );
}
