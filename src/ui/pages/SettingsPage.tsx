/**
 * S6 설정 — 3탭: 일반 / 경고·허용목록 / 데이터·고급 (FR-006).
 * 변경은 즉시 반영(updateSettings). API 키는 마스킹 입력 + 연결 테스트.
 */
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { LLM_PROVIDERS, providerInfo, resolveModel } from "../../core/llm";
import type { LlmProvider } from "../../core/types";
import {
  CheckRow,
  ChipInput,
  ConfirmDialog,
  RadioCard,
  SectionCard,
  Toggle,
  btnGhost,
  btnGhostDanger,
  btnPrimary,
  inputBase,
  selectBase,
} from "../components/controls";
import { strictnessToLevels, type LlmPlan } from "../store";
import type { ConnectionTestResult, TtokbaroStore } from "../store";
import type { Settings, Strictness } from "../../core/types";

type SettingsTab = "general" | "warning" | "data";

/** [온보딩 다시 보기] 결과 토스트 자동 닫힘 지연 */
const RESHOW_NOTICE_MS = 6000;

const STRICTNESS_CARDS: Array<{ value: Strictness; title: string; description: string }> = [
  { value: "basic", title: "기본 — 토스트 알림만", description: "관련 없는 영상 감지 시 부드러운 토스트만 띄워요" },
  { value: "normal", title: "보통 — 2회 이탈 시 확인창", description: "연속 이탈에 확인 다이얼로그가 추가돼요" },
  { value: "strict", title: "엄격 — 이탈 시 전체 화면 게이트", description: "이탈 영상은 확인 화면을 통과해야 재생돼요" },
];

const CORNER_OPTIONS: Array<{ value: Settings["widget"]["corner"]; label: string }> = [
  { value: "bottom-right", label: "우하단" },
  { value: "bottom-left", label: "좌하단" },
  { value: "top-right", label: "우상단" },
  { value: "top-left", label: "좌상단" },
];

function GeneralTab({ store }: { store: TtokbaroStore }) {
  const settings = useStore(store, (s) => s.snapshot.settings);
  const update = useStore(store, (s) => s.updateSettings);

  return (
    <div className="space-y-4">
      <SectionCard title="엄격도" description="경고 단계 조합이 함께 바뀌어요 (L1 토스트 / L2 확인창 / L3 게이트)">
        <div role="radiogroup" aria-label="엄격도" className="grid gap-1.5">
          {STRICTNESS_CARDS.map((opt) => (
            <RadioCard
              key={opt.value}
              checked={settings.strictness === opt.value}
              onSelect={() => update({ strictness: opt.value, ...strictnessToLevels(opt.value) })}
              title={opt.title}
              description={opt.description}
            />
          ))}
        </div>
      </SectionCard>

      <SectionCard title="위젯">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] font-medium text-ink">위치</span>
            <select
              aria-label="위젯 위치"
              value={settings.widget.corner}
              onChange={(e) =>
                update({
                  widget: {
                    ...settings.widget,
                    corner: e.target.value as Settings["widget"]["corner"],
                    position: null,
                  },
                })
              }
              className={selectBase}
            >
              {CORNER_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] font-medium text-ink">크기</span>
            <select
              aria-label="위젯 크기"
              value={settings.widget.size}
              onChange={(e) => update({ widget: { ...settings.widget, size: e.target.value as Settings["widget"]["size"] } })}
              className={selectBase}
            >
              <option value="normal">보통</option>
              <option value="small">작게</option>
            </select>
          </div>
          <Toggle
            checked={settings.widget.autoCollapse}
            onChange={(v) => update({ widget: { ...settings.widget, autoCollapse: v } })}
            label="자동 축소"
            hint="위젯이 시청 화면(플레이어)과 겹치면 pill로 줄어들어요"
          />
        </div>
      </SectionCard>

      <SectionCard title="목적 자동 설정">
        <div className="space-y-3">
          <Toggle
            checked={settings.autoGoalFromSearch}
            onChange={(v) => update({ autoGoalFromSearch: v })}
            label="유튜브 검색어를 목적으로 자동 사용"
            hint="끄면 위젯 편집으로만 목적을 정해요"
          />
          <Toggle
            checked={settings.llmNormalize}
            onChange={(v) => update({ llmNormalize: v })}
            label="LLM 목적 정제"
            hint="검색어를 한 줄 목적문으로 다듬어요. 끄면 원문을 그대로 사용해요"
            disabled={!settings.autoGoalFromSearch}
          />
        </div>
      </SectionCard>
    </div>
  );
}

function WarningTab({ store }: { store: TtokbaroStore }) {
  const settings = useStore(store, (s) => s.snapshot.settings);
  const update = useStore(store, (s) => s.updateSettings);

  const addChannel = (name: string) =>
    update({ allowedChannels: [...settings.allowedChannels, name] });
  const removeChannel = (name: string) =>
    update({ allowedChannels: settings.allowedChannels.filter((c) => c !== name) });

  return (
    <div className="space-y-4">
      <SectionCard title="경고 단계 사용" description="엄격도 프리셋과 조합해 동작해요">
        <div className="space-y-3">
          <CheckRow
            checked={settings.l1Enabled}
            onChange={(v) => update({ l1Enabled: v })}
            label="L1 토스트 사용"
            hint="모든 모드의 기본 경고 — 8초 뒤 저절로 사라져요"
          />
          <CheckRow
            checked={settings.l2Enabled}
            onChange={(v) => update({ l2Enabled: v })}
            label="L2 확인창 사용"
            hint="보통·엄격 모드에서 단계가 활성돼요"
          />
          <CheckRow
            checked={settings.l3Enabled}
            onChange={(v) => update({ l3Enabled: v })}
            label="L3 게이트 사용"
            hint="엄격 모드에서 단계가 활성돼요 — 재생 일시정지 후 통과"
          />
        </div>
      </SectionCard>

      <SectionCard
        title="채널 허용 목록"
        description="허용된 채널은 관련도와 무관하게 경고하지 않아요"
      >
        <ChipInput
          chips={settings.allowedChannels}
          onAdd={addChannel}
          onRemove={removeChannel}
          placeholder="채널명 또는 URL 입력 후 Enter"
          ariaLabel="허용 채널 추가"
        />
      </SectionCard>
    </div>
  );
}

function DataTab({ store }: { store: TtokbaroStore }) {
  const settings = useStore(store, (s) => s.snapshot.settings);
  const update = useStore(store, (s) => s.updateSettings);
  const exportCsv = useStore(store, (s) => s.exportCsv);
  const resetStats = useStore(store, (s) => s.resetStats);
  const testLlmConnection = useStore(store, (s) => s.testLlmConnection);
  const showOnboardingAgain = useStore(store, (s) => s.showOnboardingAgain);

  const [confirmReset, setConfirmReset] = useState(false);
  /** 프로바이더별 키 임시값 — 저장 라운드트립 동안 입력이 튀지 않게 로컬 우선 */
  const [keyDrafts, setKeyDrafts] = useState<Partial<Record<LlmProvider, string>>>({});
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  const provider = settings.llmProvider;
  const info = providerInfo(provider);
  const model = resolveModel(provider, settings.llmModel);
  const keyDraft = keyDrafts[provider] ?? settings.apiKeys[provider];

  // LLM 요금제 그룹(무료|유료) — 저장 프로바이더 그룹으로 초기화하고 외부 변경(온보딩 등)도 따라간다
  const providerGroup: LlmPlan = info.free ? "free" : "paid";
  const [group, setGroup] = useState<LlmPlan>(providerGroup);
  useEffect(() => setGroup(providerGroup), [providerGroup]);
  const groupProviders = LLM_PROVIDERS.filter((p) => p.free === (group === "free"));

  /** 요금제 전환 — 해당 그룹의 첫 프로바이더 + 기본 모델을 즉시 저장한다 */
  const switchGroup = (next: LlmPlan) => {
    if (next === group) return;
    setTestResult(null);
    const first = LLM_PROVIDERS.find((p) => p.free === (next === "free"));
    if (first !== undefined) update({ llmProvider: first.id, llmModel: first.defaultModel });
  };

  // [온보딩 다시 보기] — 결과를 인라인 토스트로 알리고 6초 뒤 닫는다
  const [reshowNotice, setReshowNotice] = useState<string | null>(null);
  const reshowTimerRef = useRef(0);
  useEffect(() => () => window.clearTimeout(reshowTimerRef.current), []);
  const handleReshow = () => {
    void showOnboardingAgain().then((result) => {
      setReshowNotice(
        !result.ok
          ? "다시 시도해 주세요"
          : result.openedTab
            ? "유튜브 홈을 새 탭으로 열고 온보딩을 시작했어요"
            : "유튜브 탭에서 온보딩을 다시 열었어요",
      );
      window.clearTimeout(reshowTimerRef.current);
      reshowTimerRef.current = window.setTimeout(() => setReshowNotice(null), RESHOW_NOTICE_MS);
    });
  };

  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    const result = await testLlmConnection(provider, keyDraft, model);
    setTestResult(result);
    setTesting(false);
  };

  return (
    <div className="space-y-4">
      <SectionCard title="데이터" description="모든 기록은 이 브라우저에만 저장돼요 (서버 전송 없음 · 동기화 안 됨)">
        <div className="flex gap-1.5">
          <button type="button" className={btnGhost} onClick={exportCsv}>
            CSV 내보내기
          </button>
          <button type="button" className={btnGhostDanger} onClick={() => setConfirmReset(true)}>
            모두 초기화
          </button>
        </div>
        <div className="mt-4 border-t border-line pt-4">
          <button type="button" className={btnGhost} onClick={handleReshow}>
            온보딩 다시 보기
          </button>
          <p className="mt-1.5 text-[12px] text-ink-soft">유튜브 탭이 앞으로 열리고 온보딩이 떠요</p>
          {reshowNotice !== null && (
            <p
              role="status"
              className={`mt-1 text-[12px] font-semibold ${reshowNotice === "다시 시도해 주세요" ? "text-drift-deep" : "text-ongoal-deep"}`}
            >
              {reshowNotice}
            </p>
          )}
        </div>
      </SectionCard>

      <SectionCard
        title="LLM 연동"
        description="키워드 비교를 넘어 의미 수준에서 목적–영상 관련도와 검색어 목적 정제를 판단해요"
      >
        <div className="space-y-3">
          <div role="radiogroup" aria-label="모델 요금제" className="flex w-fit gap-1 rounded-xl bg-black/5 p-1">
            <button
              type="button"
              role="radio"
              aria-checked={group === "free"}
              onClick={() => switchGroup("free")}
              className={`rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition-colors duration-150 ${
                group === "free" ? "bg-white text-ink shadow-card" : "text-ink-soft hover:text-ink"
              }`}
            >
              무료 모델
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={group === "paid"}
              onClick={() => switchGroup("paid")}
              className={`rounded-lg px-3.5 py-1.5 text-[13px] font-semibold transition-colors duration-150 ${
                group === "paid" ? "bg-white text-ink shadow-card" : "text-ink-soft hover:text-ink"
              }`}
            >
              유료 모델
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ink-soft">프로바이더</span>
              <select
                aria-label="LLM 프로바이더"
                value={provider}
                onChange={(e) => {
                  setTestResult(null);
                  // 같은 그룹 내 전환도 모델을 해당 프로바이더 기본값으로 맞춘다 (다른 그룹 모델 ID 잔존 방지)
                  const next = e.target.value as LlmProvider;
                  update({ llmProvider: next, llmModel: providerInfo(next).defaultModel });
                }}
                className={selectBase}
              >
                {groupProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-ink-soft">모델</span>
              <select
                aria-label="LLM 모델"
                value={model}
                onChange={(e) => {
                  setTestResult(null);
                  update({ llmModel: e.target.value });
                }}
                className={selectBase}
              >
                {info.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex gap-1.5">
            <input
              type="password"
              value={keyDraft}
              placeholder={`${info.label} API 키 입력 (로컬에만 저장)`}
              aria-label={`${info.label} API 키`}
              onChange={(e) => {
                setKeyDrafts((prev) => ({ ...prev, [provider]: e.target.value }));
                update({ apiKeys: { [provider]: e.target.value } });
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
              className={`text-[12px] font-semibold ${testResult.ok ? "text-ongoal-deep" : "text-drift-deep"}`}
            >
              {testResult.ok ? "✓ " : "✕ "}
              {testResult.message}
            </p>
          )}
          <p className="text-[12px] leading-relaxed text-ink-soft">
            {info.free
              ? info.freeNote
              : "유료 크레딧이 사용돼요 — 경계 판정에만 최소로 호출해요."}{" "}
            키 발급:{" "}
            <a
              href={info.keyUrl}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-action-deep underline underline-offset-2"
            >
              {info.label} 키 만들기
            </a>
          </p>
          <div className="border-t border-line pt-3">
            <Toggle
              checked={settings.llmRelevance}
              onChange={(v) => update({ llmRelevance: v })}
              label="경계 판정 LLM 보강"
              hint="애매한 영상(경계 점수)이나 검색 직후·재생목록 이탈 판정을 LLM이 의미로 다시 판단해요 — 하루 40회 상한·결과 캐시, 실패 시 키워드 판정 유지"
            />
          </div>
          <p className="text-[12px] leading-relaxed text-ink-soft">
            요청은 선택한 프로바이더로 내 계정 키로 직접 전송되며 똑바로 서버를 거치지 않아요. 미설정 시
            키워드 엔진만 사용돼요.
          </p>
        </div>
      </SectionCard>

      <ConfirmDialog
        open={confirmReset}
        title="통계를 모두 초기화할까요?"
        body="세션·이탈 기록이 모두 삭제돼요. 되돌릴 수 없어요."
        confirmLabel="모두 삭제"
        danger
        onConfirm={resetStats}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}

const TABS: Array<{ key: SettingsTab; label: string }> = [
  { key: "general", label: "일반" },
  { key: "warning", label: "경고·허용목록" },
  { key: "data", label: "데이터·고급" },
];

export function SettingsPage({ store }: { store: TtokbaroStore }) {
  const [tab, setTab] = useState<SettingsTab>("general");

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="설정 분류" className="flex gap-1 rounded-xl bg-black/5 p-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-4 py-1.5 text-[13px] font-semibold transition-colors duration-150 ${
              tab === t.key ? "bg-white text-ink shadow-card" : "text-ink-soft hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "general" && <GeneralTab store={store} />}
      {tab === "warning" && <WarningTab store={store} />}
      {tab === "data" && <DataTab store={store} />}
    </div>
  );
}
