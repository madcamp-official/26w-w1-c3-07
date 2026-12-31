import { describe, expect, it } from "vitest";
import { isStopword, tokenize } from "./tokenize";

describe("tokenize", () => {
  it("한글: 조사 제거 + 글자 유니그램/바이그램", () => {
    const tokens = tokenize("리액트를 배우고");
    expect(tokens).toContain("리액"); // 리액트 바이그램
    expect(tokens).toContain("액트");
    expect(tokens).toContain("배우"); // 배우고 → 고 제거
    expect(tokens).not.toContain("를");
    expect(tokens).not.toContain("배우고");
  });

  it("영문: 소문자화 + 단어/연속 단어 바이그램", () => {
    const tokens = tokenize("React Tutorial 2024");
    expect(tokens).toContain("react");
    expect(tokens).toContain("tutorial");
    expect(tokens).toContain("react tutorial");
    expect(tokens).toContain("2024");
  });

  it("영문 불용어 제거", () => {
    const tokens = tokenize("how to learn react");
    expect(tokens).not.toContain("how");
    expect(tokens).not.toContain("to");
    expect(tokens).toContain("learn");
    expect(tokens).toContain("react");
    expect(isStopword("how")).toBe(true);
    expect(isStopword("react")).toBe(false);
  });

  it("한글 불용어 제거", () => {
    const tokens = tokenize("정말 리액트 튜토리얼");
    expect(tokens).not.toContain("정말");
    expect(tokens).not.toContain("리액트를");
    expect(tokens).toContain("리액");
  });

  it("어간 보호: 2자 미만이 되는 조사 제거는 하지 않는다", () => {
    // "바나나" → "나" 제거 시도 → "바나"(2자)까지만 → 양쪽 규칙 일관
    const tokens = tokenize("바나나");
    expect(tokens).toContain("바나");
    expect(tokens).toContain("나나");
  });

  it("빈/공백 문자열 → 빈 배열", () => {
    expect(tokenize("")).toEqual([]);
    expect(tokenize("   !!! 123")).toEqual(["123"]);
  });

  it("중복 토큰 제거", () => {
    const tokens = tokenize("react react");
    expect(tokens.filter((token) => token === "react")).toHaveLength(1);
  });
});
