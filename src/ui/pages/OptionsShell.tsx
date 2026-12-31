/**
 * 옵션 페이지 셸 — 리포트(S5-B) / 설정(S6) 해시 라우팅.
 * popup의 [상세 리포트]/[설정], 배너의 [리포트 보기]가 해시(#report/#settings)로 진입한다.
 */
import { useEffect, useState } from "react";
import { LogoMark } from "../components/Owl";
import { ReportPage } from "./ReportPage";
import { SettingsPage } from "./SettingsPage";
import type { TtokbaroStore } from "../store";

type OptionsView = "report" | "settings";

function viewFromHash(): OptionsView {
  return window.location.hash.includes("settings") ? "settings" : "report";
}

function useHashView(): [OptionsView, (v: OptionsView) => void] {
  const [view, setView] = useState<OptionsView>(viewFromHash);
  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const go = (v: OptionsView) => {
    window.location.hash = v;
    setView(v);
  };
  return [view, go];
}

export function OptionsShell({ store }: { store: TtokbaroStore }) {
  const [view, go] = useHashView();

  return (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-[960px] items-center gap-3 px-6 py-4">
          <LogoMark size={32} />
          <span className="text-[16px] font-bold">똑바로</span>
          <nav aria-label="옵션 페이지" className="ml-6 flex gap-1">
            {(
              [
                { key: "report", label: "리포트" },
                { key: "settings", label: "설정" },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                aria-current={view === t.key ? "page" : undefined}
                onClick={() => go(t.key)}
                className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold transition-colors duration-150 ${
                  view === t.key ? "bg-goal/15 text-ink" : "text-ink-soft hover:bg-black/5"
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-[960px] px-6 py-6">
        <h1 className="text-[18px] font-bold">{view === "report" ? "똑바로 · 리포트" : "똑바로 · 설정"}</h1>
        <p className="mt-1 text-[13px] text-ink-soft">
          {view === "report"
            ? "오늘과 이번 주를 얼마나 똑바로 봤는지 돌아봐요."
            : "엄격도·위젯·경고·데이터를 관리해요. 변경은 즉시 반영돼요."}
        </p>
        <div className="mt-5">
          {view === "report" ? <ReportPage store={store} /> : <SettingsPage store={store} />}
        </div>
      </main>
      <footer className="mx-auto max-w-[960px] px-6 pb-8 pt-2 text-[11px] text-ink-soft">
        똑똑이 🦉 — 모든 데이터는 이 브라우저에만 저장돼요.
      </footer>
    </div>
  );
}
