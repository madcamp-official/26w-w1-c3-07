/**
 * 마스코트 부엉이 '똑똑이' v2 — 이미지 파일 없이 인라인 SVG로 그린다.
 * 원본 아트워크: docs/assets/character/ttokttok-{calm,curious,firm,proud}.svg
 * mood 매핑(문서 §9): L1 온화(calm) / L2 의아(curious) / L3 단호(firm) / 리포트·배너(proud)
 */
import type { ReactNode } from "react";

export type OwlMood = "calm" | "curious" | "firm" | "proud";

/** 네 무드 공통 파츠 — 발톱·몸통·배·날개·눈흰자 */
const BODY = (
  <>
    <path d="M23 58.5 v2.5 M27 58.5 v2.5 M37 58.5 v2.5 M41 58.5 v2.5" stroke="#e8790c" strokeWidth="3" strokeLinecap="round" />
    <path d="M10.5 5 C15 10.5 23 11.5 32 11.5 C41 11.5 49 10.5 53.5 5 C56 11 56.5 18 56 26 C59 45 50 59.5 32 59.5 C14 59.5 5 45 8 26 C7.5 18 8 11 10.5 5 Z" fill="#ffc107" />
    <path d="M32 36 C42 36 46 42 46 47.5 C46 54 40 59.5 32 59.5 C24 59.5 18 54 18 47.5 C18 42 22 36 32 36 Z" fill="#fff0bf" />
    <path d="M25 47 q2.3 2.6 4.6 0 M34.4 47 q2.3 2.6 4.6 0 M29.7 52.5 q2.3 2.6 4.6 0" fill="none" stroke="#e0a100" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M7.5 34 C15 37 19 46 15.5 54 C9.5 49.5 6.8 42 7.5 34 Z" fill="#e09a00" />
    <path d="M56.5 34 C49 37 45 46 48.5 54 C54.5 49.5 57.2 42 56.5 34 Z" fill="#e09a00" />
    <circle cx="21.5" cy="27.5" r="11.5" fill="#fffaf0" />
    <circle cx="42.5" cy="27.5" r="11.5" fill="#fffaf0" />
  </>
);

/** 무드별 표정 파츠 */
const FACES: Record<OwlMood, ReactNode> = {
  calm: (
    <>
      {/* 온화 — 기본 눈 */}
      <circle cx="23" cy="28" r="7" fill="#3b2d1f" />
      <circle cx="41" cy="28" r="7" fill="#3b2d1f" />
      <circle cx="25.3" cy="25.6" r="2.4" fill="#ffffff" />
      <circle cx="43.1" cy="25.8" r="2.4" fill="#ffffff" />
      <path d="M32 31.5 L35.2 34.3 L32 39.5 L28.8 34.3 Z" fill="#f57c00" stroke="#f57c00" strokeWidth="1.8" strokeLinejoin="round" />
    </>
  ),
  curious: (
    <>
      {/* 의아 — 고개 기울임 + 작아진 동공 */}
      <circle cx="23" cy="28" r="7" fill="#3b2d1f" />
      <circle cx="41" cy="28" r="5.4" fill="#3b2d1f" />
      <circle cx="25.3" cy="25.6" r="2.4" fill="#ffffff" />
      <circle cx="43.1" cy="25.8" r="1.9" fill="#ffffff" />
      <path d="M32 31.5 L35.2 34.3 L32 39.5 L28.8 34.3 Z" fill="#f57c00" stroke="#f57c00" strokeWidth="1.8" strokeLinejoin="round" />
    </>
  ),
  firm: (
    <>
      {/* 단호 — 찡그린 눈썹 */}
      <circle cx="23" cy="28" r="5.6" fill="#3b2d1f" />
      <circle cx="41" cy="28" r="5.6" fill="#3b2d1f" />
      <circle cx="25.3" cy="27.6" r="1.5" fill="#ffffff" />
      <circle cx="43.1" cy="27.6" r="1.5" fill="#ffffff" />
      <path d="M11.6 21.6 A11.5 11.5 0 0 1 32.9 26.4 Z" fill="#ffc107" stroke="#ffc107" strokeWidth="1.2" />
      <path d="M52.4 21.6 A11.5 11.5 0 0 0 31.1 26.4 Z" fill="#ffc107" stroke="#ffc107" strokeWidth="1.2" />
      <path d="M13 21.6 L28.5 25.6 M51 21.6 L35.5 25.6" fill="none" stroke="#3b2d1f" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M32 31.5 L35.2 34.3 L32 39.5 L28.8 34.3 Z" fill="#f57c00" stroke="#f57c00" strokeWidth="1.8" strokeLinejoin="round" />
    </>
  ),
  proud: (
    <>
      {/* 자랑 — 활짝 감은 눈 + 볼터치 */}
      <path d="M15.5 29.5 q6 -8 12 0 M36.5 29.5 q6 -8 12 0" fill="none" stroke="#3b2d1f" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="14.5" cy="34.5" r="2.8" fill="#ffab91" />
      <circle cx="49.5" cy="34.5" r="2.8" fill="#ffab91" />
      <path d="M32 31.5 L35.2 34.3 L32 39.5 L28.8 34.3 Z" fill="#f57c00" stroke="#f57c00" strokeWidth="1.8" strokeLinejoin="round" />
    </>
  ),
};

export function Owl({
  mood = "calm",
  size = 40,
  className = "",
}: {
  mood?: OwlMood;
  size?: number;
  className?: string;
}) {
  const owl = (
    <>
      {BODY}
      {FACES[mood]}
    </>
  );
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label="부엉이 마스코트 똑똑이"
      className={className}
    >
      {/* curious — 고개를 살짝 기울인 모습 */}
      {mood === "curious" ? <g transform="rotate(9 32 36)">{owl}</g> : owl}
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
