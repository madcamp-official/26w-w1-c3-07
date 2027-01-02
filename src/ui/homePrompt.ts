/**
 * 홈 목적 물음(HomePrompt) 표시 조건 — 순수 헬퍼 (U-18).
 * 유튜브 홈("/")에서 목적이 없을 때 "이번엔 무엇을 보러 왔나요?"를 딱 한 번 묻는다.
 * 컴포넌트는 이 함수의 입력만 구독해 계산을 위임한다(테스트 가능).
 */
import type { SessionPhase } from "../core/types";

/** 유튜브 홈 경로 — 유튜브 SPA는 "/"를 홈으로 쓴다 */
export const HOME_PATHNAME = "/";

export interface HomePromptInputs {
  /** 현재 유튜브 경로 (location.pathname) */
  pathname: string;
  /** 세션 위상 — active(목적 있음)면 물음을 보이지 않는다 */
  phase: SessionPhase;
  /** 현재 목적 존재 여부 */
  hasGoal: boolean;
  /** 온보딩 스텝 (0 = 닫힘) — 온보딩 중에는 방해하지 않는다 */
  onboardingStep: number;
  /** 표시 중 경고 단계 (0 = 없음) — 경고가 물음을 덮는다 */
  warningLevel: number;
  /** 확장 일시정지 중 여부 */
  paused: boolean;
  /** 이번 홈 방문에서 이미 닫았는지 (컴포넌트 메모리 상태 — 홈을 벗어나면 리셋) */
  dismissed: boolean;
}

/** 홈 목적 물음을 보여야 하는가 — 홈 + 목적 없음 + 방해 요소(온보딩·경고·일시정지) 없음 + 미닫음 */
export function shouldShowHomePrompt(v: HomePromptInputs): boolean {
  return (
    v.pathname === HOME_PATHNAME &&
    v.phase !== "active" &&
    !v.hasGoal &&
    v.onboardingStep === 0 &&
    v.warningLevel === 0 &&
    !v.paused &&
    !v.dismissed
  );
}
