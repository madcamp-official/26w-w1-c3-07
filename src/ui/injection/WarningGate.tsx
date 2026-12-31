/**
 * S3-L3 전체화면 게이트 — 일시정지 상태 표시 + 목적 vs 영상 비교 (FR-004).
 * [목적 관련 영상으로 돌아가기] 즉시 활성 / [그래도 볼래요]는 overrideDelaySec(기본 10초)
 * 카운트다운 후 활성 — 충동 완충. 마스코트 단호 표정.
 */
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { Owl } from "../components/Owl";
import { btnGoal, btnOnDark } from "../components/controls";
import { shortGoal } from "../format";
import type { WarningResponse } from "../../core/types";
import type { ActiveWarning, TtokbaroStore } from "../store";
import { OVERLAY_Z } from "./OverlayRoot";

export interface WarningGateViewProps {
  goal: string;
  score: number;
  videoTitle: string;
  videoChannel: string;
  overrideDelaySec: number;
  onRespond(response: WarningResponse): void;
}

export function WarningGateView({
  goal,
  score,
  videoTitle,
  videoChannel,
  overrideDelaySec,
  onRespond,
}: WarningGateViewProps) {
  const [left, setLeft] = useState(overrideDelaySec);
  const ready = left <= 0;

  useEffect(() => {
    const id = window.setInterval(() => setLeft((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="이탈 확인 게이트"
      className="anim-fade-in pointer-events-auto absolute inset-0 flex flex-col items-center justify-center bg-[#101216]/95 p-8 text-center"
      style={{ zIndex: OVERLAY_Z.gate }}
    >
      <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[12px] font-semibold text-white/90">
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <rect x="1" y="1" width="3" height="8" rx="1" fill="currentColor" />
          <rect x="6" y="1" width="3" height="8" rx="1" fill="currentColor" />
        </svg>
        재생이 일시정지되었어요
      </span>
      <Owl mood="firm" size={76} className="mt-4" />
      <h2 className="mt-3 text-[20px] font-bold leading-snug text-white">
        이 영상을 보러 온 게 아니었죠?
      </h2>
      <div className="mt-4 w-[320px] rounded-[14px] bg-white/[.08] p-4 text-left">
        <div className="flex items-baseline gap-2 text-[12px]">
          <span className="w-12 shrink-0 font-bold text-goal">지금 목적</span>
          <span className="font-semibold text-white">{goal}</span>
        </div>
        <div className="mt-2 flex items-baseline gap-2 text-[12px]">
          <span className="w-12 shrink-0 font-bold text-[#ff8a80]">이 영상</span>
          <span className="text-white/90">
            &lsquo;{shortGoal(videoTitle, 18)}&rsquo; · {videoChannel} · 관련도 {score}%
          </span>
        </div>
      </div>
      <div className="mt-5 flex w-[320px] flex-col gap-2">
        <button type="button" className={btnGoal} onClick={() => onRespond("return-to-goal")}>
          목적 관련 영상으로 돌아가기
        </button>
        <button
          type="button"
          className={`${btnOnDark} ${ready ? "" : "cursor-not-allowed opacity-40"}`}
          disabled={!ready}
          aria-disabled={!ready}
          onClick={() => onRespond("keep-watching")}
        >
          그래도 볼래요 {left > 0 ? `(${left})` : ""}
        </button>
      </div>
      <p className="mt-3 text-[11px] text-white/50">
        {overrideDelaySec}초는 충동을 가라앉히기 위한 시간이에요
      </p>
    </div>
  );
}

/** 컨테이너 — 스토어의 L3 경고를 뷰로 승격 */
export function WarningGate({ store }: { store: TtokbaroStore }) {
  const warning = useStore(store, (s) => s.warning);
  const active: ActiveWarning | null = warning && warning.payload.level === 3 ? warning : null;
  if (!active) return null;
  return (
    <WarningGateView
      goal={active.payload.goal}
      score={active.payload.assessment.score}
      videoTitle={active.video?.title ?? "이 영상"}
      videoChannel={active.video?.channel ?? ""}
      overrideDelaySec={active.payload.overrideDelaySec}
      onRespond={(response) => store.getState().respondWarning(3, response)}
    />
  );
}
