// 칸으로 그린 선 그림(작업 지시서 8 고침 3의 1-4). 직접 그린 그림이고 바깥 아이콘 묶음은 쓰지 않는다.
// 선 굵기는 1.75px 다. 색은 디자인 값(tokens.css)에서 가져온다(src/styles/app.css 의 .g-* 규칙).
// 채움, 빗금, 윤곽, 점선은 점수 해부 막대의 네 조각과 같은 문법이다. 모두 꾸밈 그림이라 화면 낭독기에서 뺀다.
// 채운 칸은 선이 없어서, 선을 그린 칸의 바깥 끝(선 굵기의 반만큼 바깥)에 맞춰 조금 크게 그린다.

const STROKE = 1.75;

/** 이름 옆의 칸 그림: 네 칸을 채움, 빗금, 윤곽, 점선으로 채운다(점수 해부 막대의 네 조각). */
export function BrandMark() {
  return (
    <svg className="glyph brand__mark" width="32" height="32" viewBox="0 0 32 32" fill="none" strokeWidth={STROKE} aria-hidden="true" focusable="false">
      <rect className="g-plain" x="2.125" y="2.125" width="12.75" height="12.75" rx="3.375" />
      <rect className="g-guess" x="18" y="3" width="11" height="11" rx="2.5" />
      <path className="g-guess" d="M18 8l5-5M18 14L29 3M24 14l5-5" strokeLinecap="butt" />
      <rect className="g-slip" x="3" y="18" width="11" height="11" rx="2.5" />
      <rect className="g-rest" x="18" y="18" width="11" height="11" rx="2.5" />
    </svg>
  );
}

/** 1. 답 넣기: 답을 넣은 칸 둘과 지금 칸 하나. */
export function GlyphInput() {
  return (
    <svg className="glyph" width="32" height="32" viewBox="0 0 32 32" fill="none" strokeWidth={STROKE} aria-hidden="true" focusable="false">
      <rect className="g-plain" x="2.125" y="9.125" width="8.25" height="13.75" rx="2.875" />
      <rect className="g-plain" x="11.875" y="9.125" width="8.25" height="13.75" rx="2.875" />
      <rect className="g-now" x="22.5" y="10" width="6.5" height="12" rx="2" />
    </svg>
  );
}

/** 2. 표시하기: 고민(윤곽) 칸과 찍음(빗금) 칸. */
export function GlyphMark() {
  return (
    <svg className="glyph" width="32" height="32" viewBox="0 0 32 32" fill="none" strokeWidth={STROKE} aria-hidden="true" focusable="false">
      <rect className="g-ink" x="3.5" y="8" width="11" height="16" rx="2" />
      <rect className="g-guess" x="17.5" y="8" width="11" height="16" rx="2" />
      <path className="g-guess" d="M17.5 13l5-5M17.5 19l11-11M17.5 24l11-11M23.5 24l5-5" strokeLinecap="butt" />
    </svg>
  );
}

/** 3. 점수 해부 보기: 채움, 빗금, 윤곽으로 나눈 막대와 눈금. */
export function GlyphAnatomy() {
  return (
    <svg className="glyph" width="32" height="32" viewBox="0 0 32 32" fill="none" strokeWidth={STROKE} aria-hidden="true" focusable="false">
      <rect className="g-plain" x="2.125" y="9" width="14" height="10" />
      <rect className="g-guess" x="17.25" y="9.875" width="4.75" height="8.25" />
      <path className="g-guess" d="M17.25 14.5l4.5-4.5M17.5 18.125l4.5-4.5" strokeLinecap="butt" />
      <rect className="g-slip" x="24" y="9.875" width="5" height="8.25" />
      <path className="g-line" d="M3 24h26M16.5 22v4" strokeLinecap="round" />
    </svg>
  );
}

/** 4. 계단 보기: 칸을 쌓은 계단. 맨 위 칸을 채운다. */
export function GlyphSteps() {
  return (
    <svg className="glyph" width="32" height="32" viewBox="0 0 32 32" fill="none" strokeWidth={STROKE} aria-hidden="true" focusable="false">
      <rect className="g-ink" x="3" y="22.5" width="6.5" height="6.5" rx="1.5" />
      <rect className="g-ink" x="12.75" y="22.5" width="6.5" height="6.5" rx="1.5" />
      <rect className="g-ink" x="12.75" y="12.75" width="6.5" height="6.5" rx="1.5" />
      <rect className="g-ink" x="22.5" y="22.5" width="6.5" height="6.5" rx="1.5" />
      <rect className="g-ink" x="22.5" y="12.75" width="6.5" height="6.5" rx="1.5" />
      <rect className="g-plain" x="21.625" y="2.125" width="8.25" height="8.25" rx="2.375" />
    </svg>
  );
}

/**
 * 빈 화면: 아직 아무것도 채우지 않은 칸 여섯(두 줄). 둘레만 윤곽색으로 그린다.
 * 채움, 빗금, 점선은 점수 해부 막대의 뜻이 있어서 쓰지 않는다.
 */
export function GlyphEmpty() {
  return (
    <svg className="glyph glyph--empty" width="48" height="48" viewBox="0 0 48 48" fill="none" strokeWidth={STROKE} aria-hidden="true" focusable="false">
      <rect className="g-line" x="5" y="9" width="11" height="13" rx="2.5" />
      <rect className="g-line" x="18.5" y="9" width="11" height="13" rx="2.5" />
      <rect className="g-line" x="32" y="9" width="11" height="13" rx="2.5" />
      <rect className="g-line" x="5" y="26" width="11" height="13" rx="2.5" />
      <rect className="g-line" x="18.5" y="26" width="11" height="13" rx="2.5" />
      <rect className="g-line" x="32" y="26" width="11" height="13" rx="2.5" />
    </svg>
  );
}

/** 시작 화면의 기록 안내 줄 앞 자물쇠(검산 노트 시안의 잠금 안내). 글자 색을 따른다. */
export function LockGlyph() {
  return (
    <svg className="glyph glyph--lock" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} aria-hidden="true" focusable="false">
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3" />
    </svg>
  );
}

/** 쓰는 법의 네 걸음 그림. 시작 화면의 요약이 쓰고, 쓰는 법 바텀시트도 같은 그림을 쓴다. */
export const STEP_GLYPHS = [GlyphInput, GlyphMark, GlyphAnatomy, GlyphSteps] as const;
