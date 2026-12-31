/**
 * 콘텐츠 오버레이 루트 — 위젯/경고(L1·L2·L3)/종료 배너/온보딩을 z-index 규칙대로 배치한다.
 *
 * 문서 §9 z-index: 온보딩 > L3 > L2 > 위젯 > 배너 > L1 토스트 > 유튜브 UI.
 * 루트 자체는 pointer-events: none이며, 각 화면의 카드만 pointer-events를 받는다.
 */
import { useStore } from "zustand";
import type { TtokbaroStore } from "../store";
import { GoalWidget } from "./GoalWidget";
import { Onboarding } from "./Onboarding";
import { SessionEndBanner } from "./SessionEndBanner";
import { WarningDialog } from "./WarningDialog";
import { WarningGate } from "./WarningGate";
import { WarningToast } from "./WarningToast";

/** 오버레이 z-index 규칙 (문서 §9) — 콘텐츠 컨테이너(z-index 최대) 내부 상대값 */
export const OVERLAY_Z = {
  toast: 200, // L1 토스트
  banner: 220, // S5-A 세션 종료 배너
  widget: 300, // S2 목적 위젯
  dialog: 400, // L2 확인창
  gate: 500, // L3 전체화면 게이트
  onboarding: 600, // S1 온보딩 (최상)
} as const;

export function OverlayRoot({ store }: { store: TtokbaroStore }) {
  const warningLevel = useStore(store, (s) => s.warning?.payload.level ?? 0);
  const hasEndBanner = useStore(store, (s) => s.endBanner !== null);
  const onboardingStep = useStore(store, (s) => s.onboardingStep);

  return (
    <>
      {warningLevel === 1 && <WarningToast store={store} />}
      {hasEndBanner && <SessionEndBanner store={store} />}
      <GoalWidget store={store} />
      {warningLevel === 2 && <WarningDialog store={store} />}
      {warningLevel === 3 && <WarningGate store={store} />}
      {onboardingStep > 0 && <Onboarding store={store} />}
    </>
  );
}
