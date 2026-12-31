/**
 * 똑바로 — 한글/영문 토크나이저 (FR-003)
 *
 * 형태소 분석기 없이 "유니그램 + 바이그램"으로 목적·영상 신호의 토큰 집합을 만든다.
 * - 한글: 조사·자주 쓰는 어미를 대략 제거(남은 어간 2자 미만이면 되돌림)한 뒤
 *   글자 유니그램(불용 문자 제외) + 글자 바이그램
 * - 영문/숫자: 소문자화한 단어 유니그램 + 연속 단어 바이그램("react tutorial")
 * - 불용어(질문사·감정부사·영문 기능어)는 토큰에서 제외
 *
 * 결과는 중복을 제거한 배열(순서 유지). 관련도 엔진(relevance.ts)은 집합으로 사용한다.
 * 조사 제거가 언어학적으로 정확하지 않아도 양쪽(목적/영상)이 같은 규칙을 쓰면
 * 토큰 일치율은 유지된다("대략 제거" — FR-003).
 */

/** 문장 끝에 붙는 조사 */
const KOREAN_PARTICLES = [
  "으로서", "으로써", "이라는", "라는", "에게서", "에서는",
  "에게", "한테", "에서", "으로", "로써", "로서", "처럼", "만큼",
  "부터", "까지", "이나", "보다", "과", "와", "을", "를", "은", "는",
  "이", "가", "에", "로", "도", "만", "의", "랑", "고", "야", "게", "뿐", "께",
];

/** 흔한 동사/형용사 어미·요청 표현 */
const VERB_ENDINGS = [
  "입니다", "합니다", "습니까", "해요", "해줘", "주세요", "알려줘",
  "하며", "하는", "하기", "하고", "한", "된", "돼요", "싶어", "싶어요", "보고", "볼래요",
];

/** 제거 대상 접미사 — 긴 것부터 시도(예: "에서는" → "에서" → "는") */
const STRIP_SUFFIXES: string[] = [...KOREAN_PARTICLES, ...VERB_ENDINGS].sort(
  (a, b) => b.length - a.length,
);

/** 조사/어미 제거 후 남은 어간의 최소 길이(고유어·약어 보호: "바나나"→"바나" 방지) */
const MIN_STEM_LEN = 2;

/** 한글 불용어 (토큰 전체가 이 단어면 버림) */
const KOREAN_STOPWORDS = new Set([
  "그리고", "하지만", "그러나", "그래서", "그런데", "이런", "저런",
  "어떻게", "어떤", "무엇", "무슨", "정말", "진짜", "너무", "매우", "아주",
  "다시", "이제", "벌써", "혹시", "그냥", "계속", "이것", "그것", "저것",
  "모든", "여러", "우리", "저희", "제가", "내가", "나는", "저는", "어쨌든", "즉",
]);

/** 한글 글자 유니그램에서 제외할 단문자(조사·기능 글자 — 바이그램은 유지) */
const SINGLE_CHAR_STOPWORDS = new Set([
  "이", "의", "가", "을", "를", "은", "는", "에", "서", "로", "도", "만",
  "와", "과", "수", "때", "등", "더", "및", "것", "그", "저", "또", "잘",
  "좀", "왜", "뭐", "지", "야", "여", "게", "랑", "요", "다", "니", "까",
  "세", "듯", "런", "중",
]);

/** 영문 불용어 (소문자 기준) */
const ENGLISH_STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "but", "if", "is", "are", "was", "were",
  "be", "been", "being", "to", "of", "in", "on", "at", "for", "with", "by",
  "from", "as", "it", "its", "this", "that", "these", "those", "my", "me",
  "i", "you", "your", "we", "our", "how", "what", "why", "when", "where",
  "who", "which", "do", "does", "did", "can", "could", "should", "would",
  "will", "just", "very", "really", "please", "about", "youtube", "video",
]);

/**
 * 단어 끝의 조사·어미를 대략 제거한다.
 * 남는 어간이 MIN_STEM_LEN 자 미만이 되는 제거는 하지 않는다.
 */
export function stripParticles(word: string): string {
  let stem = word;
  for (let round = 0; round < 3; round += 1) {
    const suffix = STRIP_SUFFIXES.find(
      (candidate) => stem.length - candidate.length >= MIN_STEM_LEN && stem.endsWith(candidate),
    );
    if (suffix === undefined) break;
    stem = stem.slice(0, stem.length - suffix.length);
  }
  return stem;
}

/** 토큰이 불용어인지 (normalizer의 키워드 폴백에서 재사용) */
export function isStopword(token: string): boolean {
  return (
    ENGLISH_STOPWORDS.has(token) ||
    KOREAN_STOPWORDS.has(token) ||
    SINGLE_CHAR_STOPWORDS.has(token)
  );
}

/** 한글/영문 혼합 텍스트를 토큰 배열로 변환. 중복 제거, 순서 유지. */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (token: string): void => {
    if (token !== "" && !seen.has(token)) {
      seen.add(token);
      out.push(token);
    }
  };

  const runs = text.normalize("NFC").toLowerCase().match(/[가-힣]+|[a-z0-9]+/g) ?? [];
  let prevLatin: string | null = null;
  for (const run of runs) {
    if (/^[a-z0-9]+$/.test(run)) {
      const isStop = ENGLISH_STOPWORDS.has(run);
      if (!isStop) push(run);
      if (prevLatin !== null && !isStop && !ENGLISH_STOPWORDS.has(prevLatin)) {
        push(`${prevLatin} ${run}`);
      }
      prevLatin = run;
    } else {
      prevLatin = null;
      const stem = stripParticles(run);
      if (stem === "" || KOREAN_STOPWORDS.has(stem)) continue;
      for (let i = 0; i < stem.length; i += 1) {
        const unigram = stem[i];
        if (!SINGLE_CHAR_STOPWORDS.has(unigram)) push(unigram);
      }
      for (let i = 0; i + 1 < stem.length; i += 1) {
        const bigram = stem.slice(i, i + 2);
        if (!KOREAN_STOPWORDS.has(bigram)) push(bigram);
      }
    }
  }
  return out;
}
