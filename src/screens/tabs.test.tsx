import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { Routes } from '../App';
import { TabBar, type TabName } from '../components/ui';
import { findExam } from '../exams';
import { typesReadyOf } from '../exams/validate';
import { exampleAnswers } from '../logic/example';
import { gradeExam } from '../logic/scoring';
import { rankTypes } from '../logic/steps';
import { parseHash } from '../router';
import { newSession } from '../state/session';
import { defaultData, store } from '../state/store';
import { S } from '../strings';
import { GradedWrong } from './Tutor';
import type { Answers, Exam, Session } from '../types';

// 아래 탭 다섯 개와 새 탭 화면 둘(과외, 커뮤니티, 사용자 결정 2026-12-08)을 글자로 그려서(서버 렌더링) 확인한다.
// 누름과 모양은 브라우저 화면 테스트(e2e)가 본다.

const examA = findExam('sample-a') as Exam;
const NOW = '2026-11-22T10:00:00.000Z';

function routeHtml(path: string): string {
  const route = parseHash(`#${path}`);
  return renderToStaticMarkup(<Routes route={route} screenKey={route.name} />);
}

/** 지금 탭(aria-current="page")인 탭 이름들. */
function currentTabs(html: string): string[] {
  return [...html.matchAll(/<a class="tab" href="[^"]*" aria-current="page" data-tab="([a-z]+)"/g)].map((m) => m[1]!);
}

function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function seed(more: Partial<Session> = {}): Session {
  const s: Session = { ...newSession(examA.id, 'not_yet', null, NOW), id: 's1', answers: exampleAnswers(examA), ...more };
  store.update(() => ({ ...defaultData(), sessions: [s], currentId: s.id }));
  return s;
}

beforeEach(() => {
  store.update(() => defaultData());
});

describe('아래 탭 다섯 개', () => {
  it('홈, 분석, 과외, 커뮤니티, 설정 차례의 링크이고 지금 탭 하나에만 aria-current 가 붙는다', () => {
    const names: TabName[] = ['home', 'analysis', 'tutor', 'community', 'settings'];
    for (const active of names) {
      const html = renderToStaticMarkup(<TabBar active={active} />);
      expect(html).toContain(`<nav class="tabs" aria-label="${S.tabs.label}">`);
      const links = [...html.matchAll(/<a class="tab" href="#([^"]*)"[^>]*>.*?<span class="tab__label">([^<]*)<\/span><\/a>/g)].map((m) => [m[1], m[2]]);
      expect(links).toEqual([
        ['/', '홈'],
        ['/history', '분석'],
        ['/tutor', '과외'],
        ['/community', '커뮤니티'],
        ['/settings', '설정'],
      ]);
      expect(currentTabs(html)).toEqual([active]);
      // 아이콘은 보조 기기에 숨기고 이름 글자가 링크 이름이 된다.
      expect(html.match(/<svg class="tab__icon"[^>]*aria-hidden="true"/g)).toHaveLength(5);
    }
  });

  it('화면마다 지금 탭: 홈(시작, 시험 고르기, 입력 확인, 표시), 분석(결과 흐름과 기록), 과외, 커뮤니티, 설정(들어온 곳과 상관없이)', () => {
    expect(currentTabs(routeHtml('/'))).toEqual(['home']);
    expect(currentTabs(routeHtml('/exams'))).toEqual(['home']);
    expect(currentTabs(routeHtml('/history'))).toEqual(['analysis']);
    expect(currentTabs(routeHtml('/tutor'))).toEqual(['tutor']);
    expect(currentTabs(routeHtml('/community'))).toEqual(['community']);
    expect(currentTabs(routeHtml('/settings'))).toEqual(['settings']);
    expect(currentTabs(routeHtml('/settings?from=history'))).toEqual(['settings']);

    seed();
    expect(currentTabs(routeHtml('/review'))).toEqual(['home']);
    // 답 입력 화면에는 탭이 없다(키패드가 엄지 자리를 쓴다).
    expect(routeHtml('/input')).not.toContain('class="tabs"');

    seed({ gradedAt: NOW, firstGradedAt: NOW });
    expect(currentTabs(routeHtml('/marks'))).toEqual(['home']);
    for (const path of ['/score', '/causes', '/anatomy', '/steps']) expect(currentTabs(routeHtml(path)), path).toEqual(['analysis']);
  });

  it('예시 결과 안의 과외, 커뮤니티 주소는 그리지 않는다', () => {
    expect(routeHtml('/demo/tutor')).toBe('');
    expect(routeHtml('/demo/community')).toBe('');
  });
});

describe('과외 화면', () => {
  it('지금 기록이 없으면 빈 안내와 홈으로 가는 버튼, 선생님 찾기는 준비 중이다', () => {
    const html = routeHtml('/tutor');
    expect(html).toContain('<h1 class="top__title top__title--lead">과외</h1>');
    const t = text(html);
    expect(t).toContain(S.tutor.retryTitle);
    expect(t).toContain(S.tutor.retryEmpty);
    expect(html).toContain(`data-testid="tutor-home">${S.tutor.retryHome}</button>`);
    expect(html).not.toContain('data-testid="tutor-wrong"');
    expect(t).toContain(`${S.tutor.teacherTitle} ${S.tutor.pending}`);
    expect(t).toContain(S.tutor.teacherBody);
  });

  it('채점하기 전의 지금 기록은 틀린 문항을 보여 주지 않는다', () => {
    seed();
    const html = routeHtml('/tutor');
    expect(html).toContain('data-testid="tutor-empty"');
    expect(html).not.toContain('data-testid="tutor-wrong"');
  });

  it('채점한 지금 기록이면 틀린 문항 번호만 단원별로 보여 주고 정답과 넣은 답은 적지 않는다', () => {
    const s = seed({ gradedAt: NOW, firstGradedAt: NOW });
    const grade = gradeExam(examA, s);
    const wrong = grade.wrong.map((it) => it.no);
    expect(wrong.length).toBeGreaterThan(0);
    expect(typesReadyOf(examA)).toBe(true);
    const html = routeHtml('/tutor');
    // 단원 묶음은 계단 차례(rankTypes)이고, 틀린 문항이 있는 단원만 나온다. 모든 틀린 문항이 한 번씩 나온다.
    const units = rankTypes(examA, grade).filter((u) => u.wrongItems.length > 0);
    expect(units.length).toBeGreaterThan(1);
    const groups = [...html.matchAll(/<div class="tunit mt3" data-testid="tutor-unit" data-type="([^"]*)">(.*?)<\/div>/g)];
    expect(groups.map((m) => m[1])).toEqual(units.map((u) => u.typeId));
    const cells = [...html.matchAll(/<li class="nos__cell">([^<]*)<\/li>/g)].map((m) => m[1]);
    expect([...cells].sort()).toEqual(wrong.map((no) => `${no}번`).sort());
    expect(cells).toHaveLength(wrong.length);
    for (const [i, u] of units.entries()) {
      const g = groups[i]![2]!;
      expect(g).toContain(`<h3 class="tunit__name">${u.name}</h3>`);
      // 묶음 안의 번호는 그 단원의 틀린 문항이고, 버튼은 그 단원의 다시 풀기 주소로 간다(목록과 버튼이 같은 단원을 가리킨다).
      const unitCells = [...g.matchAll(/<li class="nos__cell">([^<]*)<\/li>/g)].map((m) => m[1]);
      expect(unitCells).toEqual(u.wrongItems.map((it) => it.no).sort((a, b) => a - b).map((no) => `${no}번`));
      expect(g).toContain(`data-testid="tutor-retry" data-type="${u.typeId}">${S.tutor.retryUnitBtn(u.name)}</button>`);
      // 다시 풀기 화면이 함께 푸는 찍어서 맞힌 문항은 미리 적는다.
      if (u.guessCorrectItems.length > 0) expect(g).toContain(S.tutor.retryGuess(u.guessCorrectItems.map((it) => it.no).sort((a, b) => a - b)));
    }
    const t = text(html);
    expect(t).not.toContain('정답');
    expect(t).not.toMatch(/\d+점/);
  });

  it('유형 분류 전의 판이면 틀린 문항 번호를 한 목록으로만 보여 주고 다시 풀기 버튼은 두지 않는다', () => {
    // 유형 분류 전(typesReady false)에는 다시 풀기 주소가 계단 자리로 돌아가서(App.tsx) 단원별 버튼을 둘 곳이 없다.
    const exam: Exam = { ...examA, typesReady: false, types: { t00: { name: '분류 중' } }, items: examA.items.map((it) => ({ ...it, typeId: 't00' })) };
    const session = seed({ gradedAt: NOW, firstGradedAt: NOW });
    const wrong = gradeExam(exam, session).wrong.map((it) => it.no);
    const html = renderToStaticMarkup(<GradedWrong h={{ isDemo: false, session, exam, update: () => {}, path: (p) => p }} />);
    const cells = [...html.matchAll(/<li class="nos__cell">([^<]*)<\/li>/g)].map((m) => m[1]);
    expect(cells).toEqual(wrong.map((no) => `${no}번`));
    expect(html).toContain(S.tutor.retryTypesPending);
    expect(html).not.toContain('data-testid="tutor-unit"');
    expect(html).not.toContain('data-testid="tutor-retry"');
  });

  it('채점한 기록에 틀린 문항이 없으면 그렇다고만 적고 다시 풀기 버튼은 없다', () => {
    const answers: Answers = Object.fromEntries(examA.items.map((it) => [it.no, it.answer as number]));
    seed({ answers, gradedAt: NOW, firstGradedAt: NOW });
    const html = routeHtml('/tutor');
    expect(html).toContain(`data-testid="tutor-none">${S.tutor.retryNone}</p>`);
    expect(html).not.toContain('data-testid="tutor-retry"');
  });
});

describe('커뮤니티 화면', () => {
  it('고정 안내와 준비 중 빈 상태만 있고 게시글, 글쓰기, 입력 칸이 없다', () => {
    const html = routeHtml('/community');
    expect(html).toContain('<h1 class="top__title top__title--lead">커뮤니티</h1>');
    expect(html).toContain(`data-testid="community-rule">${S.community.rule}</p>`);
    const t = text(html);
    expect(t).toContain(S.community.pending);
    expect(t).toContain(S.community.emptyBody);
    // 본문(main)에는 누를 것이 없다. 아래 탭 링크만 있다.
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    expect(main).not.toMatch(/<button|<a |<input|<textarea|<form/);
  });
});
