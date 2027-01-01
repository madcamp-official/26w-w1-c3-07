# specs/ — 스펙 주도 개발(SDD) 구조

이 폴더는 『똑바로』의 변경 이력과 개발 원칙을 코드와 함께 관리하기 위한 공간이다.
(Kiro/Spec-Kit 계열 SDD 관례를 팀 상황에 맞게 단순화한 구조)

```
specs/
  README.md                          ← 이 파일 (구조 설명)
  constitution/                      ← 프로젝트 헌장: 모든 변경이 준수하는 원칙·품질 게이트
    constitution.md
  changes/
    001--initial-implementation/     ← 변경 #1: 초기 구현 (v0.1.0~v0.1.1)
      proposal.md                    — 왜 만들었는가 (문제·목표·스코프)
      tasks.md                       — 무엇을 했는가 (완료 작업 목록)
      design.md                      — 어떻게 만들었는가 (설계 결정과 근거)
      verification.md                — 어떻게 검증했는가 (QA·수정·릴리스)
```

## 변경 추가 규칙

1. 새 변경은 `NNN--짧은-이름/` 디렉토리로 생성한다 (3자리 번호 + kebab-case).
2. 각 변경은 최소 `proposal.md`(왜/무엇)와 `tasks.md`(무엇을)를 포함한다. 설계 결정이 큰 변경은 `design.md`, 검증이 필요한 변경은 `verification.md`를 추가한다.
3. 변경이 기존 스펙(docs/02_기능명세서.md의 FR/OP ID 체계)을 바꾸면 proposal.md에 **스펙 델타**(추가/수정/삭제 항목)를 명시한다.
4. 헌장(`specs/constitution/constitution.md`)과 충돌하는 변경은 승인되지 않는다. 헌장 개정은 별도 커밋으로 명시적으로 수행한다.

## 정규 스펙 위치

요구사항의 단일 소스(Single Source of Truth)는 repo 루트의 문서들이다:

| 문서 | 역할 |
|---|---|
| `docs/01_기획안.md` | 제품 방향·차별점·일정 |
| `docs/02_기능명세서.md` | **기능 요구사항 (FR-001~007, OP-001~006)** — 코드 계약 `src/core/types.ts`와 동기화 |
| `docs/03_IA_및_화면설계서.md` | 화면 구조·UX 규칙 |
| `docs/04_수동테스트_체크리스트.md` | 출시 전 수동 검증 목록 |
