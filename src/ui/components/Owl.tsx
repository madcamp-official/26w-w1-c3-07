/**
 * 마스코트 부엉이 '똑똑이' + 로고 마크 — 이미지 파일 없이 인라인 SVG로 그린다.
 * mood 매핑(문서 §9): L1 온화(calm) / L2 의아(curious) / L3 단호(firm) / 리포트·배너(proud)
 */
export type OwlMood = "calm" | "curious" | "firm" | "proud";

export function Owl({
  mood = "calm",
  size = 40,
  className = "",
}: {
  mood?: OwlMood;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="부엉이 마스코트 똑똑이"
      className={className}
    >
      {/* 귀 */}
      <path d="M12 18 L18 8 L24 16 Z" fill="#e6a400" />
      <path d="M52 18 L46 8 L40 16 Z" fill="#e6a400" />
      {/* 몸 */}
      <ellipse cx="32" cy="37" rx="21" ry="23" fill="#ffc107" />
      {/* 배 */}
      <ellipse cx="32" cy="45" rx="12.5" ry="11" fill="#ffe082" />
      {/* 날개 */}
      <ellipse cx="12.5" cy="38" rx="5.5" ry="14" fill="#e6a400" />
      <ellipse cx="51.5" cy="38" rx="5.5" ry="14" fill="#e6a400" />
      {/* 눈 */}
      {mood === "proud" ? (
        <>
          <path d="M17 30 q7 -7 14 0" fill="none" stroke="#3b2d1f" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M33 30 q7 -7 14 0" fill="none" stroke="#3b2d1f" strokeWidth="2.6" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="24" cy="30" r="8" fill="#fffdf5" />
          <circle cx="40" cy="30" r="8" fill="#fffdf5" />
          <circle cx="24" cy={mood === "curious" ? 28 : 30} r={mood === "firm" ? 2.6 : 3.4} fill="#3b2d1f" />
          <circle cx="40" cy={mood === "curious" ? 32 : 30} r={mood === "firm" ? 2.6 : 3.4} fill="#3b2d1f" />
        </>
      )}
      {/* 눈 하이라이트 */}
      {mood !== "proud" && mood !== "firm" && (
        <>
          <circle cx="26" cy="28" r="1.1" fill="#ffffff" />
          <circle cx="42" cy="28" r="1.1" fill="#ffffff" />
        </>
      )}
      {/* 눈썹 — 의아/단호 */}
      {mood === "curious" && (
        <path d="M19 20 q6 -3 11 0" fill="none" stroke="#8a6d1f" strokeWidth="2" strokeLinecap="round" />
      )}
      {mood === "firm" && (
        <>
          <path d="M18 21 L29 25" stroke="#8a6d1f" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M46 21 L35 25" stroke="#8a6d1f" strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}
      {/* 부리 */}
      <path d="M32 35 L36 40 L28 40 Z" fill="#e8890c" />
      {/* 입 — calm/proud 미소, firm 일직선 */}
      {mood === "firm" ? (
        <path d="M28 46 L36 46" stroke="#b98a1f" strokeWidth="2" strokeLinecap="round" fill="none" />
      ) : (
        <path d="M27 45 q5 4 10 0" stroke="#b98a1f" strokeWidth="2" strokeLinecap="round" fill="none" />
      )}
    </svg>
  );
}

/** 앰버 원형 로고 — 와이어프레임의 '똑' 마크 */
export function LogoMark({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 select-none items-center justify-center rounded-full bg-goal font-bold leading-none text-ink ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.46) }}
    >
      똑
    </span>
  );
}
