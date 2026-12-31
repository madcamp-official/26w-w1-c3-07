/**
 * S1 온보딩 3스텝 오버레이 (FR-007) — 환영 / 작동 방식 / 엄격도 선택.
 * 키보드 조작: →/Enter 다음, ← 이전(스텝2), ESC 전체 건너뛰기(기본 모드 저장).
 * 스텝3에서는 뒤로가기 없음(실수 변경은 설정에서).
 */
import { useEffect } from "react";
import { useStore } from "zustand";
import { Owl } from "../components/Owl";
import { RadioCard, btnGhost, btnGoal, btnPrimary } from "../components/controls";
import type { Strictness } from "../../core/types";
import type { TtokbaroStore } from "../store";
import { OVERLAY_Z } from "./OverlayRoot";

const STRICTNESS_OPTIONS: Array<{
  value: Strictness;
  title: string;
  description: string;
}> = [
  { value: "basic", title: "기본 — 부드러운 알림", description: "관련 없는 영상 감지 시 토스트만 띄워요" },
  { value: "normal", title: "보통 — 확인 요청", description: "2회 연속 이탈 시 확인 다이얼로그가 떠요" },
  { value: "strict", title: "엄격 — 강제 게이트", description: "이탈 영상은 확인 화면을 통과해야 재생돼요" },
];

function ConceptIcon({ kind }: { kind: "search" | "widget" | "alert" }) {
  const common = { width: 20, height: 20, viewBox: "0 0 20 20", "aria-hidden": true } as const;
  if (kind === "search") {
    return (
      <svg {...common}>
        <circle cx="9" cy="9" r="5.5" fill="none" stroke="#4285f4" strokeWidth="2" />
        <path d="M13 13 L17 17" stroke="#4285f4" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === "widget") {
    return (
      <svg {...common}>
        <rect x="2.5" y="5" width="15" height="10" rx="3" fill="#fff8e1" stroke="#ffc107" strokeWidth="2" />
        <circle cx="6.5" cy="10" r="1.6" fill="#ffc107" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M10 3 L18 16.5 H2 Z" fill="#fdecea" stroke="#ea4335" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M10 8.5 V12" stroke="#ea4335" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="10" cy="14.2" r="1" fill="#ea4335" />
    </svg>
  );
}

export interface OnboardingViewProps {
  step: 1 | 2 | 3;
  strictness: Strictness;
  onNext(): void;
  onBack(): void;
  onSkip(): void;
  onFinish(): void;
  onSelectStrictness(s: Strictness): void;
}

export function OnboardingView({ step, strictness, onNext, onBack, onSkip, onFinish, onSelectStrictness }: OnboardingViewProps) {
  // 키보드: ESC 건너뛰기, →/Enter 다음, ← 이전(스텝2만, 스텝3은 뒤로 없음)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onSkip();
        return;
      }
      const onBody = (e.target instanceof HTMLElement ? e.target.tagName : "BODY") === "BODY";
      if (!onBody) return;
      if ((e.key === "ArrowRight" || e.key === "Enter") && step < 3) onNext();
      if (e.key === "ArrowLeft" && step === 2) onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, onNext, onBack, onSkip]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="똑바로 온보딩"
      className="anim-fade-in pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/60 p-6 backdrop-blur-[2px]"
      style={{ zIndex: OVERLAY_Z.onboarding }}
    >
      <div className="anim-pop-in w-[440px] max-w-full rounded-[14px] bg-white p-6 shadow-float">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold tracking-wider text-ink-soft">STEP {step} / 3</span>
          <div className="flex gap-1" aria-hidden>
            {[1, 2, 3].map((n) => (
              <span key={n} className={`h-1.5 w-1.5 rounded-full ${n === step ? "bg-goal" : "bg-gray-200"}`} />
            ))}
          </div>
        </div>

        {step === 1 && (
          <div className="mt-4 text-center">
            <div className="flex justify-center">
              <Owl mood="proud" size={72} />
            </div>
            <h2 className="mt-3 text-[18px] font-bold text-ink">똑바로 설치를 환영합니다</h2>
            <p className="mx-auto mt-1.5 max-w-[320px] text-[13px] leading-relaxed text-ink-soft">
              유튜브에 &lsquo;왜 들어왔는지&rsquo;를 항상 띄워주고,
              <br />
              딴길로 새면 부엉이 똑똑이가 알려줍니다.
            </p>
          </div>
        )}

        {step === 2 && (
          <div className="mt-4">
            <h2 className="text-[17px] font-bold text-ink">이렇게 작동해요</h2>
            <ul className="mt-3 space-y-2">
              <li className="flex items-start gap-2.5 rounded-xl bg-black/[.03] p-3">
                <span className="mt-0.5 shrink-0">
                  <ConceptIcon kind="search" />
                </span>
                <span>
                  <span className="block text-[13px] font-semibold text-ink">목적 입력 안 해도 OK</span>
                  <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-soft">
                    검색하면 검색어가 목적으로 자동 설정돼요
                  </span>
                </span>
              </li>
              <li className="flex items-start gap-2.5 rounded-xl bg-black/[.03] p-3">
                <span className="mt-0.5 shrink-0">
                  <ConceptIcon kind="widget" />
                </span>
                <span>
                  <span className="block text-[13px] font-semibold text-ink">목적이 화면 구석에 상시 표시</span>
                  <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-soft">
                    우하단 위젯이 계속 상기시켜 줘요
                  </span>
                </span>
              </li>
              <li className="flex items-start gap-2.5 rounded-xl bg-black/[.03] p-3">
                <span className="mt-0.5 shrink-0">
                  <ConceptIcon kind="alert" />
                </span>
                <span>
                  <span className="block text-[13px] font-semibold text-ink">딴길로 새면 단계적으로 경고</span>
                  <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-soft">
                    토스트 → 확인창 → 전체 화면 게이트
                  </span>
                </span>
              </li>
            </ul>
          </div>
        )}

        {step === 3 && (
          <div className="mt-4">
            <h2 className="text-[17px] font-bold text-ink">얼마나 단호하게 도울까요?</h2>
            <div role="radiogroup" aria-label="엄격도 선택" className="mt-3 grid gap-1.5">
              {STRICTNESS_OPTIONS.map((opt) => (
                <RadioCard
                  key={opt.value}
                  checked={strictness === opt.value}
                  onSelect={() => onSelectStrictness(opt.value)}
                  title={opt.title}
                  description={opt.description}
                />
              ))}
            </div>
            <p className="mt-2.5 text-center text-[11px] text-ink-soft">
              나중에 설정에서 언제든 변경할 수 있어요
            </p>
          </div>
        )}

        <div className="mt-5 flex items-center justify-between gap-2">
          {step === 1 ? (
            <button type="button" className={btnGhost} onClick={onSkip}>
              건너뛰기
            </button>
          ) : step === 2 ? (
            <button type="button" className={btnGhost} onClick={onBack}>
              ← 이전
            </button>
          ) : (
            <span />
          )}
          {step < 3 ? (
            <button type="button" className={btnPrimary} onClick={onNext}>
              다음 →
            </button>
          ) : (
            <button type="button" className={btnGoal} onClick={onFinish}>
              설정 완료
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** 컨테이너 — 스토어의 온보딩 상태를 뷰로 승격 */
export function Onboarding({ store }: { store: TtokbaroStore }) {
  const step = useStore(store, (s) => s.onboardingStep);
  const strictness = useStore(store, (s) => s.onboardingStrictness);
  if (step === 0) return null;
  return (
    <OnboardingView
      step={step}
      strictness={strictness}
      onNext={() => store.getState().setOnboardingStep(Math.min(3, step + 1) as 1 | 2 | 3)}
      onBack={() => store.getState().setOnboardingStep(1)}
      onSkip={() => store.getState().skipOnboarding()}
      onFinish={() => store.getState().finishOnboarding()}
      onSelectStrictness={(s) => store.getState().setOnboardingStrictness(s)}
    />
  );
}
