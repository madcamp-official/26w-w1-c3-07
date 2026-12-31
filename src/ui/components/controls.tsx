/**
 * 공용 폼 컨트롤 — 버튼/토글/체크/라디오 카드/칩 입력/확인 다이얼로그.
 * 라운드 10~14px, 시스템 산세리프, 4px 기반 간격 리듬(typeset/layout 원칙).
 */
import { useState, type ReactNode } from "react";

// ---------- 버튼 클래스 상수 ----------

export const btnBase =
  "inline-flex items-center justify-center gap-1 rounded-xl px-3 py-2 text-[13px] font-semibold transition-[filter,background-color] duration-150 focus-visible:outline-2 focus-visible:outline-action disabled:cursor-not-allowed disabled:opacity-40";

export const btnPrimary = `${btnBase} bg-btn-action text-white hover:brightness-110`;
export const btnGoal = `${btnBase} bg-goal text-ink hover:brightness-95`;
export const btnGhost = `${btnBase} bg-black/5 text-ink hover:bg-black/10`;
export const btnGhostDanger = `${btnBase} bg-drift/10 text-drift-deep hover:bg-drift/20`;
export const btnOnDark = `${btnBase} bg-white/15 text-white hover:bg-white/25`;

export const inputBase =
  "w-full rounded-xl border border-line bg-white px-3 py-2 text-[13px] text-ink placeholder:text-gray-400 focus:border-action focus:outline-none";

export const selectBase =
  "rounded-lg border border-line bg-white px-2 py-1.5 text-[13px] text-ink focus:border-action focus:outline-none";

/** 섹션 카드 — 옵션 페이지용 */
export function SectionCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-[14px] border border-line bg-white p-5 shadow-card">
      <h3 className="text-[14px] font-bold text-ink">{title}</h3>
      {description ? <p className="mt-1 text-[12px] text-ink-soft">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

// ---------- 토글 (스위치) ----------

export function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <div className={`flex items-start justify-between gap-3 ${disabled ? "opacity-50" : ""}`}>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-ink">{label}</span>
        {hint ? <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-soft">{hint}</span> : null}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors duration-150 ${checked ? "bg-ongoal" : "bg-gray-300"}`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[left] duration-150 ${checked ? "left-[18px]" : "left-0.5"}`}
        />
      </button>
    </div>
  );
}

// ---------- 체크 행 (네이티브 체크박스) ----------

export function CheckRow({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`flex cursor-pointer items-start gap-2.5 ${disabled ? "opacity-50" : ""}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-ongoal"
      />
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-ink">{label}</span>
        {hint ? <span className="mt-0.5 block text-[12px] text-ink-soft">{hint}</span> : null}
      </span>
    </label>
  );
}

// ---------- 라디오 카드 ----------

export function RadioCard({
  checked,
  onSelect,
  title,
  description,
}: {
  checked: boolean;
  onSelect: () => void;
  title: string;
  description: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={`rounded-xl border p-3 text-left transition-colors duration-150 ${
        checked ? "border-goal bg-goal/10" : "border-line bg-white hover:bg-black/[.03]"
      }`}
    >
      <span className="flex items-center gap-2">
        <span
          aria-hidden
          className={`flex h-4 w-4 items-center justify-center rounded-full border ${checked ? "border-goal bg-goal" : "border-gray-300 bg-white"}`}
        >
          {checked ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
        </span>
        <span className="text-[13px] font-semibold text-ink">{title}</span>
      </span>
      <span className="mt-1 block text-[12px] leading-relaxed text-ink-soft">{description}</span>
    </button>
  );
}

// ---------- 칩 입력 (채널 허용 목록) ----------

export function ChipInput({
  chips,
  onAdd,
  onRemove,
  placeholder,
  ariaLabel,
}: {
  chips: string[];
  onAdd: (v: string) => void;
  onRemove: (v: string) => void;
  placeholder?: string;
  ariaLabel: string;
}) {
  const [draft, setDraft] = useState("");
  const commit = () => {
    const v = draft.trim();
    if (v && !chips.includes(v)) onAdd(v);
    setDraft("");
  };
  return (
    <div>
      <input
        value={draft}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
        className={inputBase}
      />
      {chips.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <li
              key={c}
              className="flex items-center gap-1 rounded-full bg-black/5 py-1 pl-2.5 pr-1 text-[12px] font-medium text-ink"
            >
              {c}
              <button
                type="button"
                aria-label={`${c} 삭제`}
                onClick={() => onRemove(c)}
                className="flex h-5 w-5 items-center justify-center rounded-full text-ink-soft hover:bg-black/10"
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
                  <path d="M2 2 L8 8 M8 2 L2 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- 확인 다이얼로그 (통계 초기화 등 1회 확인) ----------

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = "확인",
  cancelLabel = "취소",
  danger,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="anim-fade-in fixed inset-0 z-[400] flex items-center justify-center bg-black/40 p-6"
      onClick={onCancel}
    >
      <div
        className="anim-pop-in w-full max-w-[340px] rounded-[14px] bg-white p-5 shadow-float"
        onClick={(e) => e.stopPropagation()}
      >
        <h4 className="text-[15px] font-bold text-ink">{title}</h4>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">{body}</p>
        <div className="mt-4 flex justify-end gap-1.5">
          <button type="button" className={btnGhost} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            autoFocus
            className={danger ? btnGhostDanger : btnPrimary}
            onClick={() => {
              onConfirm();
              onCancel();
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
