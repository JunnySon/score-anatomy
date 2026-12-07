import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { findExam } from '../exams';
import { exampleAnswers } from '../logic/example';
import type { SessionHandle } from '../state/hooks';
import { newSession } from '../state/session';
import { defaultData, store } from '../state/store';
import { S } from '../strings';
import type { Exam, Session } from '../types';
import { History } from '../screens/History';
import { Marks } from '../screens/Marks';
import { Settings } from '../screens/Settings';
import { Start } from '../screens/Start';
import { HowToSheet } from './HowTo';

// 쓰는 법 바텀시트(작업 지시서 8 고침 3의 1-5 3번)를 글자로 그려서(서버 렌더링) 확인한다.
// 여는 버튼을 누르고 닫은 뒤 초점이 돌아오는지는 브라우저 화면 테스트(e2e/settings.spec.ts)가 본다.

const examA = findExam('sample-a') as Exam;
const NOW = '2026-11-22T10:00:00.000Z';

function count(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

/** 채점 전의 기록 한 건(표시 화면을 그릴 손잡이). */
function marksHandle(): SessionHandle {
  const session: Session = { ...newSession(examA.id, 'not_yet', null, NOW), answers: exampleAnswers(examA) };
  return { isDemo: false, session, exam: examA, update: () => undefined, path: (p) => p };
}

beforeEach(() => {
  store.update(() => defaultData());
});

describe('쓰는 법 바텀시트', () => {
  const html = renderToStaticMarkup(<HowToSheet onClose={() => undefined} />);

  it('바텀시트 부품으로 그리고 제목은 "쓰는 법"이다', () => {
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toMatch(new RegExp(`<h2 class="sheet__title group" id="[^"]+">${S.guide.title}</h2>`));
  });

  it('네 걸음을 차례로, 칸 그림 하나와 한 줄씩 보여 준다', () => {
    expect(count(html, 'data-testid="howto-step"')).toBe(4);
    const names = [...html.matchAll(/data-testid="howto-step-name">([^<]+)</g)].map((m) => m[1]);
    expect(names).toEqual([...S.guide.steps]);
    // 그림은 목록 안의 네 칸 그림뿐이다(바텀시트 머리의 닫기 아이콘은 목록 밖이다).
    const list = html.slice(html.indexOf('data-testid="howto-steps"'), html.indexOf('</ol>'));
    expect(count(list, '<svg')).toBe(4);
    expect(count(list, 'aria-hidden="true" focusable="false"')).toBe(4);
    expect(S.guide.lines).toHaveLength(4);
    for (const line of S.guide.lines) expect(count(html, `>${line}<`)).toBe(1);
  });

  it('표시하기에만 예가 하나 있고, 표시해도 점수는 그대로라고 적는다', () => {
    expect(count(html, 'data-testid="howto-example"')).toBe(1);
    const steps = html.split('data-testid="howto-step"').slice(1);
    expect(steps.map((s) => s.includes('data-testid="howto-example"'))).toEqual([false, true, false, false]);
    expect(S.guide.markExample).toContain('점수는 그대로');
    expect(S.guide.markExample).toContain('두 답 사이에서');
  });

  it('걸음 이름과 한 줄은 글자 조각 하나다(쪼개면 아이폰 화면 낭독이 끊긴다)', () => {
    const withMarkers = renderToString(<HowToSheet onClose={() => undefined} />);
    const pieces = [...withMarkers.matchAll(/data-testid="howto-step-name">(.*?)<\/p>/g)].map((m) => m[1]);
    expect(pieces).toHaveLength(4);
    for (const p of pieces) expect(p).not.toContain('<!-- -->');
  });
});

describe('쓰는 법은 저절로 뜨지 않는다', () => {
  it('시작 화면: 설정 버튼과 쓰는 법 버튼이 있고, 바텀시트는 닫혀 있다. 있던 것은 그대로다', () => {
    const html = renderToStaticMarkup(<Start resumeTo={null} />);
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain(S.guide.markExample);
    expect(count(html, 'data-testid="start-settings"')).toBe(1);
    expect(count(html, 'data-testid="start-howto"')).toBe(1);
    expect(html).toContain(`>${S.settings.title}</button>`);
    expect(html).toContain(`>${S.guide.open}</button>`);
    expect(count(html, 'data-testid="start-steps"')).toBe(1);
    expect(count(html, 'data-testid="preview"')).toBe(1);
    expect(count(html, S.start.privacy)).toBe(1);
    expect(html).toContain('<h1 class="title brand__name">모고칸</h1>');
    // "이어서 보기"와 같은 일을 하는 버튼을 더하지 않는다.
    expect(count(html, S.start.resume)).toBe(0);
    // 네 걸음 목록 안에는 누르는 것이 없다.
    const steps = html.slice(html.indexOf('data-testid="start-steps"'), html.indexOf('</ol>'));
    expect(steps).not.toContain('<button');
  });

  it('표시 화면: 위쪽 줄에 쓰는 법 버튼이 있고, 바텀시트는 닫혀 있다', () => {
    const html = renderToStaticMarkup(<Marks h={marksHandle()} />);
    expect(html).not.toContain('role="dialog"');
    const top = html.slice(html.indexOf('<header class="top">'), html.indexOf('</header>'));
    expect(top).toContain('data-testid="marks-howto"');
    expect(top).toContain(`>${S.guide.open}</button>`);
  });

  it('설정 화면: 쓰는 법 버튼이 있고, 바텀시트는 닫혀 있다', () => {
    const html = renderToStaticMarkup(<Settings from="start" />);
    expect(html).not.toContain('role="dialog"');
    expect(html).toContain('data-testid="settings-howto"');
  });

  it('기록 화면: 설정 버튼이 있고, 제목은 그대로다', () => {
    const html = renderToStaticMarkup(<History />);
    expect(count(html, 'data-testid="history-settings"')).toBe(1);
    expect(html).toContain('<h1 class="title">기록</h1>');
  });
});
