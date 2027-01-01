/**
 * S1 온보딩 4스텝 오버레이 (FR-007 · FR-009) — 환영 / 작동 방식 / 엄격도 선택 / LLM 연결(선택).
 * 키보드 조작: →/Enter 다음, ← 이전(스텝2·4), ESC 전체 건너뛰기(기본 모드 저장).
 * 스텝3에서는 뒤로가기 없음(실수 변경은 설정에서).
 * 스텝4는 키 없이 [설정 완료]해도 무방 — 휴리스틱 엔진으로 동작한다(fail-open 계약).
 */
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { Owl } from "../components/Owl";
import { RadioCard, btnGhost, btnGoal, btnPrimary, inputBase } from "../components/controls";
import { LLM_PROVIDERS, providerInfo, resolveModel } from "../../core/llm";
import type { LlmProvider, Strictness } from "../../core/types";
import type { ConnectionTestResult, TtokbaroStore } from "../store";
import { OVERLAY_Z } from "./OverlayRoot";

const STRICTNESS_OPTIONS: Array<{
  value: Strictness;
  title: string;
  description: string;
}> = [
  { value: "basic", title: "기본 — 부드러운 알림", description: "관련 없는 영상 감지 시 토스트만 띄워요" },
  { value: "normal", title: "보통 — 확인 요청", description: "2회 연속 이탈 시 확인 다이얔로그가 떠요" },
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

/** 스텝4 — LLM 연결(선택). 스텝 내부 상태는 뷰가 소유하고 완료 시에만 저장한다. */
function LlmStep({
  initialProvider,
  initialModel,
  initialKey,
  onTest,
  onDraftChange,
}: {
  initialProvider: LlmProvider;
  initialModel: string;
  initialKey: string;
  onTest(provider: LlmProvider, apiKey: string, model?: string): Promise<ConnectionTestResult>;
  /** 부모(완료 버튼)가 읽을 수 있게 임시값을 계속 흘려보낸다 */
  onDraftChange(draft: { provider: LlmProvider; apiKey: string; model: string }): void;
}) {
  const [provider, setProvider] = useState<LlmProvider>(initialProvider);
  const [model, setModel] = useState<string>(initialModel);
  const [keyDraft, setKeyDraft] = useState<string>(initialKey);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const info = providerInfo(provider);

  const selectProvider = (next: LlmProvider) => {
    setProvider(next);
    setModel(resolveModel(next, ""));
    setKeyDraft("");
    setTestResult(null);
  };

  // 임시값 변경을 부모에게 항상 반영한다 (스텝4 내에서만 유효)
  useEffect(() => {
    onDraftChange({ provider, apiKey: keyDraft, model });
  }, [provider, keyDraft, model, onDraftChange]);

  const runTest = async () => {
    if (keyDraft.trim() === "") {
      setTestResult({ ok: false, message: "키가 비어 있어요. 발급 링크에서 만들어 주세요." });
      return;
    }
    setTesting(true);
    setTestResult(null);
    const result = await onTest(provider, keyDraft.trim(), model);
    setTestResult(result);
    setTesting(false);
  };

  return (
    <div className="mt-4">
      <h2 className="text-[17px] font-bold text-ink">더 똑똑하게 도와줄까요? (선택)</h2>
      <p className="mt-1.5 text-[12px] leading-relaxed text-ink-soft">
        LLM 키를 연결하면 검색어 정제와 애매한 영상의 의미 판단이 더 정확해져요. 키 없이 완료해도
        모든 기능은 그대로 작동해요 — 나중에 설정에서도 연결할 수 있어요.
      </p>
      <div role="radiogroup" aria-label="LLM 프로바이더 선택" className="mt-3 grid grid-cols-2 gap-1.5">
        {LLM_PROVIDERS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={provider === p.id}
            onClick={() => selectProvider(p.id)}
            className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-colors duration-150 ${
              provider === p.id
                ? "border-goal bg-goal/10"
                : "border-line bg-black/[.03] hover:border-goal/50"
            }`}
          >
            <span className="flex items-center gap-1.5 whitespace-nowrap text-[13px] font-semibold text-ink">
              {p.label}
              {p.free && (
                <span className="shrink-0 rounded-full bg-ongoal/15 px-1.5 py-0.5 text-[10px] font-bold text-ongoal-deep">
                  무료 모델
                </span>
              )}
            </span>
            <span className="block text-[11px] leading-snug text-ink-soft">
              {p.free ? p.freeNote : "유료 크레딧 사용"}
            </span>
          </button>
        ))}
      </div>
      <label className="mt-3 block">
        <span className="mb-1 block text-[11px] font-semibold text-ink-soft">모델</span>
        <select
          aria-label="LLM 모델"
          value={model}
          onChange={(e) => {
            setModel(e.target.value);
            setTestResult(null);
          }}
          className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-[13px] text-ink"
        >
          {info.models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>
      <div className="mt-2 flex gap-1.5">
        <input
          type="password"
          value={keyDraft}
          placeholder={`${info.label} API 키 (로컬에만 저장)`}
          aria-label={`${info.label} API 키`}
          onChange={(e) => {
            setKeyDraft(e.target.value);
            setTestResult(null);
          }}
          className={inputBase}
        />
        <button
          type="button"
          className={`${btnPrimary} shrink-0`}
          disabled={testing}
          onClick={() => void runTest()}
        >
          {testing ? "확인 중…" : "연결 테스트"}
        </button>
      </div>
      {testResult && (
        <p
          role="status"
          className={`mt-1.5 text-[12px] font-semibold ${testResult.ok ? "text-ongoal-deep" : "text-drift-deep"}`}
        >
          {testResult.ok ? "✓ " : "✕ "}
          {testResult.message}
        </p>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-ink-soft">
        키 발급:{" "}
        <a
          href={info.keyUrl}
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-action-deep underline underline-offset-2"
        >
          {info.label} 키 만들기
        </a>
        {" · "}요청은 프로바이더로 직접 전송되며 똑바로 서버를 거치지 않아요.
      </p>
    </div>
  );
}

export interface OnboardingViewProps {
  step: 1 | 2 | 3 | 4;
  strictness: Strictness;
  /** 스텝4 초기값 — "온보딩 다시 보기" 시 기존 설정에서 시작 */
  llmDefaults: { provider: LlmProvider; model: string; key: string };
  onNext(): void;
  onBack(): void;
  onSkip(): void;
  onFinish(llm?: { provider: LlmProvider; apiKey: string; model?: string }): void;
  onSelectStrictness(s: Strictness): void;
  onTestLlm(provider: LlmProvider, apiKey: string, model?: string): Promise<ConnectionTestResult>;
}

export function OnboardingView({
  step,
  strictness,
  llmDefaults,
  onNext,
  onBack,
  onSkip,
  onFinish,
  onSelectStrictness,
  onTestLlm,
}: OnboardingViewProps) {
  // 키보드: ESC 건너뛰기, →/Enter 다음, ← 이전(스텝2·4 — 스텝3은 뒤로 없음)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onSkip();
        return;
      }
      const onBody = (e.target instanceof HTMLElement ? e.target.tagName : "BODY") === "BODY";
      if (!onBody) return;
      if ((e.key === "ArrowRight" || e.key === "Enter") && step < 4) onNext();
      if (e.key === "ArrowLeft" && (step === 2 || step === 4)) onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, onNext, onBack, onSkip]);

  // 스텝4의 키 입력값을 완료 버튼이 읽을 수 있게 뷰가 보관한다
  const [llmDraft, setLlmDraft] = useState<{ provider: LlmProvider; apiKey: string; model: string } | null>(
    null,
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="똑바로 온보딩"
      className="anim-fade-in pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/60 p-6 backdrop-blur-[2px]"
      style={{ zIndex: OVERLAY_Z.onboarding }}
    >
      <div className="anim-pop-in w-[440px] max-h-full max-w-full overflow-y-auto rounded-[14px] bg-white p-6 shadow-float">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold tracking-wider text-ink-soft">STEP {step} / 4</span>
          <div className="flex gap-1" aria-hidden>
            {[1, 2, 3, 4].map((n) => (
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

        {step === 4 && (
          <LlmStep
            initialProvider={llmDefaults.provider}
            initialModel={llmDefaults.model}
            initialKey={llmDefaults.key}
            onTest={onTestLlm}
            onDraftChange={setLlmDraft}
          />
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
          ) : step === 4 ? (
            <button type="button" className={btnGhost} onClick={onBack}>
              ← 이전
            </button>
          ) : (
            <span />
          )}
          {step < 4 ? (
            <button type="button" className={btnPrimary} onClick={onNext}>
              다음 →
            </button>
          ) : (
            <button
              type="button"
              className={btnGoal}
              onClick={() => {
                const draft = llmDraft;
                if (draft !== null && draft.apiKey.trim() !== "") {
                  onFinish({ provider: draft.provider, apiKey: draft.apiKey.trim(), model: draft.model });
                } else {
                  onFinish();
                }
              }}
            >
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
  const settings = useStore(store, (s) => s.snapshot.settings);
  if (step === 0) return null;
  return (
    <OnboardingView
      step={step}
      strictness={strictness}
      llmDefaults={{
        provider: settings.llmProvider,
        model: resolveModel(settings.llmProvider, settings.llmModel),
        key: settings.apiKeys[settings.llmProvider],
      }}
      onNext={() => store.getState().setOnboardingStep(Math.min(4, step + 1) as 1 | 2 | 3 | 4)}
      onBack={() => store.getState().setOnboardingStep(step === 4 ? 3 : 1)}
      onSkip={() => store.getState().skipOnboarding()}
      onFinish={(llm) => store.getState().finishOnboarding(llm)}
      onSelectStrictness={(s) => store.getState().setOnboardingStrictness(s)}
      onTestLlm={(provider, apiKey, model) =>
        store.getState().testLlmConnection(provider, apiKey, model)
      }
    />
  );
}
