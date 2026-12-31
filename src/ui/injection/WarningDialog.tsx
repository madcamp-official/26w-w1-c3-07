/**
 * S3-L2 확인 다이얼로그 — 배경 딤 + 중앙 모달, 재생 유지 (FR-004).
 * 선택지: 돌아가기(추천) / 이 목적으로 계속(30분 면제) / 목적 교체.
 * 마스코트 의아 표정, 카피 2줄 이내.
 */
import { useStore } from "zustand";
import { Owl } from "../components/Owl";
import { btnGhost, btnGoal } from "../components/controls";
import { koreanParticle, shortGoal } from "../format";
import type { WarningResponse } from "../../core/types";
import type { ActiveWarning, TtokbaroStore } from "../store";
import { OVERLAY_Z } from "./OverlayRoot";

export interface WarningDialogViewProps {
  goal: string;
  score: number;
  videoTitle: string;
  onRespond(response: WarningResponse): void;
}

export function WarningDialogView({ goal, score, videoTitle, onRespond }: WarningDialogViewProps) {
  return (
    <div
      role="dialog"
      aria-label="딴길 감지 확인창"
      className="anim-fade-in absolute inset-0 flex items-center justify-center bg-black/45 p-6"
      style={{ zIndex: OVERLAY_Z.dialog, pointerEvents: "none" }}
    >
      <div className="anim-pop-in pointer-events-auto w-[340px] rounded-[14px] bg-white p-5 shadow-float">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-drift/10 px-2 py-0.5 text-[11px] font-bold text-drift-deep">딴길 감지</span>
          <span className="text-[11px] font-semibold text-ink-soft">관련도 {score}%</span>
          <Owl mood="curious" size={34} className="ml-auto" />
        </div>
        <p className="mt-3 text-[14px] font-bold leading-snug text-ink">
          &lsquo;{shortGoal(videoTitle, 20)}&rsquo;{koreanParticle(videoTitle, "는", "은")} 지금 목적과 무관해 보여요.
        </p>
        <p className="mt-1 text-[12px] text-ink-soft">
          지금 목적: <span className="font-semibold text-ink">{goal}</span>
        </p>
        <div className="mt-4 flex flex-col gap-1.5">
          <button type="button" autoFocus className={btnGoal} onClick={() => onRespond("return-to-goal")}>
            목적으로 돌아가기 (추천)
          </button>
          <button type="button" className={btnGhost} onClick={() => onRespond("keep-watching")}>
            이 목적으로 계속 보기
          </button>
          <button type="button" className={btnGhost} onClick={() => onRespond("change-goal")}>
            목적을 &lsquo;{shortGoal(videoTitle, 10)}&rsquo;{koreanParticle(videoTitle, "로", "으로")} 바꾸기
          </button>
        </div>
        <p className="mt-2.5 text-center text-[11px] text-ink-soft">
          계속 보면 이 영상·채널은 30분간 조용히 해드려요 · 뒤의 유튜브 화면은 그대로 누를 수 있어요
        </p>
      </div>
    </div>
  );
}

/** 컨테이너 — 스토어의 L2 경고를 뷰로 승격 */
export function WarningDialog({ store }: { store: TtokbaroStore }) {
  const warning = useStore(store, (s) => s.warning);
  const active: ActiveWarning | null = warning && warning.payload.level === 2 ? warning : null;
  if (!active) return null;
  return (
    <WarningDialogView
      goal={active.payload.goal}
      score={active.payload.assessment.score}
      videoTitle={active.video?.title ?? "이 영상"}
      onRespond={(response) => store.getState().respondWarning(2, response)}
    />
  );
}
