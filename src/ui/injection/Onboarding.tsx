/**
 * S1 온보딩 5스텝 오버레이 (FR-007 · FR-009) —
 * 환영 / 작동 방식 / 엄격도 선택 / LLM 요금제 선택(무료|유료) / 유료 모델 연결.
 * 키보드 조작: →/Enter 다음(스텝4는 유료 선택 시에만 다음 — 무료에서 Enter는 곧 완료),
 * ← 이전(스텝2·4·5), ESC 전체 건너뛰기(기본 모드 저장).
 * 스텝3에서는 뒤로가기 없음(실수 변경은 설정에서).
 * 스텝4는 키 없이 [설정 완료]해도 무방 — 휴리스틱 엔진으로 동작한다(fail-open 계약).
 * "온보딩 다시 보기"는 저장된 프로바이더·모델·키로 시작한다(유료 저장 시 유료 플랜, 기본은 무료).
 */
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { Owl } from "../components/Owl";
import { RadioCard, btnGhost, btnGoal, btnPrimary, inputBase } from "../components/controls";
import { LLM_PROVIDERS, providerInfo, resolveModel } from "../../core/llm";
import type { LlmProvider, Strictness } from "../../core/types";
import type { ConnectionTestResult, TtokbaroStore } from "../store";
import { llmFormDefaults, llmPlanOf, type LlmPlan } from "../store";
import type { ProviderInfo } from "../../core/llm";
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

/** 스텝4 요금제 카드 — 무료가 기본 선택이다 */
const PLAN_OPTIONS: Array<{ value: LlmPlan; title: string; description: string }> = [
  {
    value: "free",
    title: "무료 모델 (기본값)",
    description: "Gemini·OpenRouter 무료 모델 — 키만 있으면 하루 소수 회까지 무료로 써요",
  },
  {
    value: "paid",
    title: "유료 모델",
    description: "OpenAI·Anthropic — 유료 크레딧으로 판정 정확도를 높여요",
  },
];

/** 요금제 그룹별 프로바이더 선택지 — 무료: Gemini·OpenRouter / 유료: OpenAI·Anthropic */
const FREE_PROVIDERS = LLM_PROVIDERS.filter((p) => p.free);
const PAID_PROVIDERS = LLM_PROVIDERS.filter((p) => !p.free);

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

/**
 * LLM 연결 폼 — 스텝4(무료)·스텝5(유료) 공용. 전달된 요금제 그룹의 프로바이더만 선택지로 준다.
 * 스텝 내부 상태는 뷰가 소유하고 완료 시에만 저장한다(onDraftChange로 임시값을 부모에 흘린다).
 */
function LlmForm({
  providers,
  hint,
  initialProvider,
  initialModel,
  initialKey,
  onTest,
  onDraftChange,
}: {
  providers: readonly ProviderInfo[];
  /** 폼 아래에 붙는 안내 문구 (키 없이 완료해도 된다는 뜻 등) */
  hint: string;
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

  // 임시값 변경을 부모에게 항상 반영한다 (스텝4·5 내에서만 유효)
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
    <div className="mt-3">
      <label className="block">
        <span className="mb-1 block text-[11px] font-semibold text-ink-soft">프로바이더</span>
        <select
          aria-label="LLM 프로바이더"
          value={provider}
          onChange={(e) => selectProvider(e.target.value as LlmProvider)}
          className="w-full rounded-lg border border-line bg-white px-2.5 py-1.5 text-[13px] text-ink"
        >
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-2 block">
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
      <p className="mt-1.5 text-[11px] leading-relaxed text-ink-soft">{hint}</p>
    </div>
  );
}

export interface OnboardingViewProps {
  step: 1 | 2 | 3 | 4 | 5;
  strictness: Strictness;
  /** 스텝4·5 초기값 — "온보딩 다시 보기" 시 기존 설정에서 시작 */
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
  // 요금제(스텝4) — 저장된 프로바이더가 유료면 유료, 기본은 무료로 시작한다
  const [plan, setPlan] = useState<LlmPlan>(() => llmPlanOf(llmDefaults.provider));
  // 스텝4(무료)·스텝5의 키 입력값을 완료 버튼이 읽을 수 있게 뷰가 보관한다
  const [llmDraft, setLlmDraft] = useState<{ provider: LlmProvider; apiKey: string; model: string } | null>(
    null,
  );

  const selectPlan = (next: LlmPlan) => {
    setPlan(next);
    setLlmDraft(null); // 요금제가 바뀌면 다른 폼의 임시값을 믿지 않는다
  };

  // 키가 입력돼 있으면 같이 저장, 비어 있으면 키 없이 완료(기본 경로)
  const finishFromDraft = () => {
    const draft = llmDraft;
    if (draft !== null && draft.apiKey.trim() !== "") {
      onFinish({ provider: draft.provider, apiKey: draft.apiKey.trim(), model: draft.model });
    } else {
      onFinish();
    }
  };

  // 키보드: ESC 건너뛰기, →/Enter 다음(스텝4는 유료일 때만 — 무료 Enter는 완료), ← 이전(스텝2·4·5)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onSkip();
        return;
      }
      const onBody = (e.target instanceof HTMLElement ? e.target.tagName : "BODY") === "BODY";
      if (!onBody) return;
      if (e.key === "ArrowRight" || e.key === "Enter") {
        if (step <= 3) onNext();
        else if (step === 4) {
          if (plan === "paid") onNext();
          else if (e.key === "Enter") finishFromDraft();
        }
      }
      if (e.key === "ArrowLeft" && (step === 2 || step === 4 || step === 5)) onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, plan, onNext, onBack, onSkip, finishFromDraft]);

  // 요금제에 맞는 폼 초기값 — 저장값이 그룹과 같으면 그대로, 다르면 그룹 첫 프로바이더 기본값
  const form = llmFormDefaults(plan, llmDefaults);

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
          <span className="text-[11px] font-bold tracking-wider text-ink-soft">STEP {step} / 5</span>
          <div className="flex gap-1" aria-hidden>
            {[1, 2, 3, 4, 5].map((n) => (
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
          <div className="mt-4">
            <h2 className="text-[17px] font-bold text-ink">더 똑똑하게 도와줄까요? (선택)</h2>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-soft">
              키를 연결하면 검색어 정제와 애매한 영상의 의미 판단이 더 정확해져요
            </p>
            <div role="radiogroup" aria-label="모델 요금제 선택" className="mt-3 grid gap-1.5">
              {PLAN_OPTIONS.map((opt) => (
                <RadioCard
                  key={opt.value}
                  checked={plan === opt.value}
                  onSelect={() => selectPlan(opt.value)}
                  title={opt.title}
                  description={opt.description}
                />
              ))}
            </div>
            {plan === "free" ? (
              <LlmForm
                key="free"
                providers={FREE_PROVIDERS}
                hint="키 없이 완료해도 모든 기능은 그대로 작동해요 — 나중에 설정에서도 연결할 수 있어요"
                initialProvider={form.provider}
                initialModel={form.model}
                initialKey={form.key}
                onTest={onTestLlm}
                onDraftChange={setLlmDraft}
              />
            ) : (
              <p className="mt-3 text-[12px] leading-relaxed text-ink-soft">
                다음 단계에서 OpenAI·Anthropic 중 선택해 연결해요
              </p>
            )}
          </div>
        )}

        {step === 5 && (
          <div className="mt-4">
            <h2 className="text-[17px] font-bold text-ink">유료 모델 연결</h2>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-soft">
              유료 크레딧을 쓰는 키로 판정 정확도를 높여요
            </p>
            <LlmForm
              key="paid"
              providers={PAID_PROVIDERS}
              hint="키 없이 완료해도 무방해요 — 나중에 설정에서도 연결할 수 있어요"
              initialProvider={form.provider}
              initialModel={form.model}
              initialKey={form.key}
              onTest={onTestLlm}
              onDraftChange={setLlmDraft}
            />
          </div>
        )}

        <div className="mt-5 flex items-center justify-between gap-2">
          {step === 1 ? (
            <button type="button" className={btnGhost} onClick={onSkip}>
              건너뛰기
            </button>
          ) : step === 2 || step === 4 || step === 5 ? (
            <button type="button" className={btnGhost} onClick={onBack}>
              ← 이전
            </button>
          ) : (
            <span />
          )}
          {step < 4 || (step === 4 && plan === "paid") ? (
            <button type="button" className={btnPrimary} onClick={onNext}>
              다음 →
            </button>
          ) : (
            <button type="button" className={btnGoal} onClick={finishFromDraft}>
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
      onNext={() => store.getState().setOnboardingStep(Math.min(5, step + 1) as 2 | 3 | 4 | 5)}
      onBack={() => store.getState().setOnboardingStep(step === 5 ? 4 : step === 4 ? 3 : 1)}
      onSkip={() => store.getState().skipOnboarding()}
      onFinish={(llm) => store.getState().finishOnboarding(llm)}
      onSelectStrictness={(s) => store.getState().setOnboardingStrictness(s)}
      onTestLlm={(provider, apiKey, model) =>
        store.getState().testLlmConnection(provider, apiKey, model)
      }
    />
  );
}
