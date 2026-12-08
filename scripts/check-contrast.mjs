// 10장 8번: 색 대비 계산.
// 글자와 바탕 조합은 4.5:1 이상, 입력 테두리와 그래프 윤곽은 3:1 이상(밝은 화면과 어두운 화면 모두).
// 색 값은 src/styles/tokens.css 에서 읽는다.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT, readText, ROOT } from './lib.mjs';

const css = readText(join(ROOT, 'src/styles/tokens.css'));

function readVars(block) {
  const vars = {};
  for (const m of block.matchAll(/--([a-z-]+):\s*(#[0-9A-Fa-f]{6})\s*;/g)) vars[m[1]] = m[2].toUpperCase();
  return vars;
}

const darkStart = css.indexOf('@media (prefers-color-scheme: dark)');
if (darkStart < 0) {
  console.error('tokens.css 에서 어두운 화면 색을 찾지 못했어요.');
  process.exit(1);
}
const themes = { '밝은 화면': readVars(css.slice(0, darkStart)), '어두운 화면': readVars(css.slice(darkStart)) };

function luminance(hex) {
  const f = (v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255);
}

export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// [앞 색, 바탕 색, 쓰임, 기준]
const PAIRS = [
  ['text', 'bg', '본문 글자와 배경', 4.5],
  ['text', 'surface', '본문 글자와 표면', 4.5],
  ['text-sub', 'bg', '보조 글자와 배경', 4.5],
  ['text-sub', 'surface', '보조 글자와 표면', 4.5],
  ['accent', 'bg', '포인트색 글자(글자 버튼, 링크)와 배경', 4.5],
  ['accent', 'surface', '포인트색 글자와 표면', 4.5],
  ['on-accent', 'accent', '포인트 위 글자', 4.5],
  ['primary-fg', 'primary-bg', '주 버튼 글자와 주 버튼 바탕', 4.5],
  ['primary-line', 'bg', '주 버튼 테두리와 배경(어두운 화면은 윤곽선)', 3],
  ['primary-line', 'surface', '주 버튼 테두리와 표면', 3],
  ['ok', 'bg', '정답 표식 글자와 배경', 4.5],
  ['ok', 'surface', '정답 표식 글자와 표면', 4.5],
  ['bad', 'bg', '오답 표식 글자와 배경', 4.5],
  ['bad', 'surface', '오답 표식 글자와 표면', 4.5],
  ['warn', 'bg', '경고 글자(미입력)와 배경', 4.5],
  ['warn', 'surface', '경고 글자와 표면', 4.5],
  ['outline', 'bg', '입력 테두리, 그래프 윤곽과 배경', 3],
  ['outline', 'surface', '입력 테두리, 그래프 윤곽과 표면', 3],
  ['accent', 'bg', '고른 칸 테두리, 초점 표시와 배경', 3],
  ['accent', 'surface', '고른 칸 테두리와 표면', 3],
  ['text', 'bg', '표시 칸 윤곽(고민, 찍음)과 배경', 3],
  ['text', 'surface', '표시 칸 윤곽과 표면', 3],
  ['warn', 'bg', '미입력 칸 테두리와 배경', 3],
  ['warn', 'surface', '안내문 왼쪽 띠와 표면', 3],
  // 작업 지시서 8(고침 3)의 1-1: 지금 칸의 옅은 면, 점수 해부 네 조각의 색.
  // 되비침 고리(포인트색, 칸 사이 틈의 배경 위에 그려짐)는 위의 포인트색과 배경 3:1 줄이 본다.
  ['text', 'accent-soft', '지금 칸의 답 글자와 옅은 면', 4.5],
  ['text-sub', 'accent-soft', '지금 칸의 번호(보조 글자)와 옅은 면', 4.5],
  ['accent', 'accent-soft', '지금 칸 테두리와 옅은 면', 3],
  ['pad-outline', 'accent-soft', '키패드 판(옅은 면) 위 키와 버튼의 테두리', 3],
  ['pad-outline', 'surface', '키패드 판 위 키 테두리와 키 바탕(표면)', 3],
  ['text-sub', 'accent-soft', '키패드 판 위 보조 글자와 옅은 면', 4.5],
  ['accent', 'accent-soft', '계단 할 일 상자의 제목과 글자 버튼(포인트색 글자)과 옅은 면', 4.5],
  ['seg-plain', 'bg', '막대의 채움 조각(찍음 표시 없이 맞힘)과 배경', 3],
  ['seg-plain', 'surface', '막대의 채움 조각과 표면', 3],
  ['seg-guess', 'bg', '막대의 빗금 조각(추측 정답)과 배경', 3],
  ['seg-guess', 'bg', '표시 칸의 "찍음" 글자와 배경(빗금 위 글자 바탕)', 4.5],
  ['seg-guess', 'surface', '막대의 빗금 조각과 표면', 3],
  ['seg-slip', 'bg', '막대의 윤곽 조각(실수 오답)과 배경', 3],
  ['seg-slip', 'surface', '막대의 윤곽 조각과 표면', 3],
  ['seg-rest', 'bg', '막대의 점선 조각(그 외 오답)과 배경', 3],
  ['seg-rest', 'surface', '막대의 점선 조각과 표면', 3],
  // 눌림 색(app.css 의 :active). 눌린 동안에도 글자는 4.5:1 을 지키고, 눌림 색은 그 밑 바탕과 눈에 띄게 달라야 한다.
  // 밝은 화면에서 바탕과 표면이 거의 같은 색(1.03:1)이 된 뒤 눌림이 사라진 일이 있어서 바탕과의 차이 하한(1.08:1)을 둔다.
  ['text', 'press-bg', '눌린 버튼 글자와 바탕 위 눌림 색', 4.5],
  ['accent', 'press-bg', '눌린 글자 버튼(포인트색)과 바탕 위 눌림 색', 4.5],
  ['text', 'press-surface', '눌린 버튼 글자와 표면 위 눌림 색', 4.5],
  ['accent', 'press-surface', '눌린 글자 버튼(포인트색)과 표면 위 눌림 색', 4.5],
  ['press-bg', 'bg', '바탕 위 눌림 색과 바탕의 차이', 1.08],
  ['press-surface', 'surface', '표면 위 눌림 색과 표면의 차이', 1.08],
];

/**
 * 아래 고정 띠 근처에서 내용 위에 겹치는 반투명 그림자 두 가지. 그 밑의 글자와 바탕이 함께 섞인다.
 * 그림자가 가장 짙은 줄(띠 바로 위)에서도 모든 조합이 기준을 지키는지 본다. 섞은 색은 화면과 같이 sRGB 값으로 섞는다.
 * - 표시 화면의 아래 단서(--shade, 작업 지시서 3-1의 3-5): 띠 위쪽 12px 의 그러데이션이라 띠 바로 위 줄에서 --shade 그대로다.
 * - 떠 있는 면의 그림자(--shadow-float, 작업 지시서 8 고침 3의 1-1): "0 -4px 12px 색"은 띠를 4px 올린 상자를 표준편차 6px
 *   (흐림 반지름의 반)로 흐린 것이라, 띠 바로 위 줄이 가장 짙고 그 줄의 알파는 색의 알파 x 정규분포 누적값(4/6), 약 0.75배다.
 * 표시 화면의 띠에는 떠 있는 면의 그림자를 두지 않아서(src/styles/app.css 의 .dock[data-more]) 두 그림자는 겹치지 않는다.
 */
function readShade(block) {
  const m = /--shade:\s*rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)\s*;/.exec(block);
  return m ? { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], a: Number(m[4]) } : null;
}
function readFloat(block) {
  const m = /--shadow-float:\s*0\s+(-?[\d.]+)px\s+([\d.]+)px\s+rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)\s*;/.exec(block);
  if (!m) return null;
  const offset = Math.abs(Number(m[1]));
  const sigma = Number(m[2]) / 2;
  const peak = sigma > 0 ? normalCdf(offset / sigma) : 1;
  return { rgb: [Number(m[3]), Number(m[4]), Number(m[5])], a: Number(m[6]) * peak };
}
/** 표준 정규분포의 누적값(오차함수 근사, 오차 1.5e-7 이하). */
function normalCdf(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}
const blocks = { '밝은 화면': css.slice(0, darkStart), '어두운 화면': css.slice(darkStart) };
const OVERLAYS = [
  { token: '--shade', read: readShade, label: '표시 화면의 아래 단서 그림자가 가장 짙은 줄' },
  { token: '--shadow-float', read: readFloat, label: '아래 띠 그림자가 가장 짙은 줄' },
];
function underShade(hex, shade) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v, i) => Math.round(v * (1 - shade.a) + shade.rgb[i] * shade.a));
  return `#${ch.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

const rows = [];
let ok = true;
for (const [theme, vars] of Object.entries(themes)) {
  for (const [fg, bg, use, min] of PAIRS) {
    if (!vars[fg] || !vars[bg]) {
      console.error(`${theme}: --${fg} 또는 --${bg} 색이 없어요.`);
      ok = false;
      continue;
    }
    const ratio = Math.floor(contrast(vars[fg], vars[bg]) * 100) / 100;
    const pass = ratio >= min;
    if (!pass) ok = false;
    rows.push({ theme, use, fg: vars[fg], bg: vars[bg], ratio, min, pass });
  }
}
for (const overlay of OVERLAYS) {
  for (const [theme, vars] of Object.entries(themes)) {
    const shade = overlay.read(blocks[theme]);
    if (!shade) {
      console.error(`${theme}: ${overlay.token} 값을 읽지 못했어요.`);
      ok = false;
      continue;
    }
    for (const [fg, bg, use, min] of PAIRS) {
      if (!vars[fg] || !vars[bg]) continue;
      // 눌림 색과 바탕의 차이(기준 1.08:1)는 손가락이 닿은 그 요소의 색 변화라서, 띠 그림자 밑 줄에서는 따로 재지 않는다.
      if (min < 3) continue;
      const f = underShade(vars[fg], shade);
      const b = underShade(vars[bg], shade);
      const ratio = Math.floor(contrast(f, b) * 100) / 100;
      const pass = ratio >= min;
      if (!pass) ok = false;
      rows.push({ theme, use: `${use}(${overlay.label}, 알파 ${shade.a.toFixed(3)})`, fg: f, bg: b, ratio, min, pass });
    }
  }
}

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'contrast.json'), JSON.stringify({ ok, themes, rows }, null, 2));

for (const r of rows) console.log(`${r.pass ? '통과' : '실패'}  ${r.theme}  ${r.use}  ${r.fg} / ${r.bg}  ${r.ratio.toFixed(2)}:1 (기준 ${r.min}:1)`);
const worst = (min) => rows.filter((r) => r.min === min).reduce((a, b) => (a.ratio < b.ratio ? a : b));
console.log(`글자 조합 최저 ${worst(4.5).ratio.toFixed(2)}:1, 테두리와 윤곽 최저 ${worst(3).ratio.toFixed(2)}:1`);
process.exit(ok ? 0 : 1);
