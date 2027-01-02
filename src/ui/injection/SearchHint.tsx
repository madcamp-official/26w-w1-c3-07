/**
 * U-17 검색 안내 pill — 세션이 없는 유튜브(phase=idle)에서 위젯이 뜨지 않아
 * 확장 작동 여부를 알기 어렵다는 QA 피드백 보완. 첫 검색 전까지 1회 표시하고,
 * 클릭 시 검색창에 포커스, x로 닫으면 다시 보지 않는다.
 * 홈("/")은 HomePrompt(홈 목적 물음)가 책임지므로 이 pill은 홈에서 뜨지 않는다.
 */
import { useEffect, useState } from "react";
import { useStore } from "zustand";
import { STORAGE_KEYS } from "../../core/types";
import { HOME_PATHNAME } from "../homePrompt";
import type { TtokbaroStore } from "../store";
import { useYouTubePathname } from "./HomePrompt";
import { focusYouTubeSearch } from "./searchInput";
import { OVERLAY_Z } from "./OverlayRoot";

function chromeLocalStorage(): chrome.storage.LocalStorageArea | null {
  try {
    return chrome.storage.local;
  } catch {
    return null; // chrome API 부재(단독 UI 개발·테스트)
  }
}

export function SearchHint({ store }: { store: TtokbaroStore }) {
  const phase = useStore(store, (s) => s.snapshot.state.phase);
  const warningLevel = useStore(store, (s) => s.warning?.payload.level ?? 0);
  const onboardingStep = useStore(store, (s) => s.onboardingStep);
  const paused = useStore(store, (s) => s.snapshot.pausedUntil > Date.now());
  // 닫음 플래그 확인 전에는 숨겨서 새 탭마다 잠깐 나타났다 사라지는 깜빡임을 막는다
  const [dismissed, setDismissed] = useState(true);
  // 유튜브 SPA 경로 추적 — 홈("/")에서는 HomePrompt가 뜨므로 양보한다
  const pathname = useYouTubePathname();

  useEffect(() => {
    const storage = chromeLocalStorage();
    if (storage === null) {
      setDismissed(false); // 개발 프리뷰 — 항상 표시
      return;
    }
    void storage
      .get(STORAGE_KEYS.searchHintDismissed)
      .then((raw) => setDismissed(raw?.[STORAGE_KEYS.searchHintDismissed] === true))
      .catch(() => setDismissed(false));
  }, []);

  if (
    dismissed ||
    pathname === HOME_PATHNAME ||
    phase !== "idle" ||
    warningLevel > 0 ||
    onboardingStep > 0 ||
    paused
  ) {
    return null;
  }

  const dismiss = () => {
    setDismissed(true);
    const storage = chromeLocalStorage();
    if (storage !== null) void storage.set({ [STORAGE_KEYS.searchHintDismissed]: true }).catch(() => {});
  };

  return (
    <div
      className="anim-slide-up pointer-events-auto absolute bottom-4 right-4 flex items-center gap-1.5 rounded-full bg-white/95 py-1.5 pl-2 pr-1.5 shadow-card backdrop-blur"
      style={{ zIndex: OVERLAY_Z.widget }}
    >
      <button
        type="button"
        className="flex items-center gap-1.5 rounded-full pl-0.5 pr-1 text-left"
        onClick={() => {
          // 유튜브 검색창으로 포커스 — 첫 검색이 곧 목적 설정 (searchInput.ts 세대별 폴백)
          focusYouTubeSearch(document);
          dismiss();
        }}
        aria-label="검색창으로 이동"
      >
        <span aria-hidden className="text-[13px]">🔍</span>
        <span className="text-[12px] font-semibold text-ink">
          검색하면 목적이 자동으로 설정돼요
        </span>
      </button>
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={dismiss}
        aria-label="안내 닫기 (다시 보지 않기)"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-black/10"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M1.5 1.5 L8.5 8.5 M8.5 1.5 L1.5 8.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );
}
