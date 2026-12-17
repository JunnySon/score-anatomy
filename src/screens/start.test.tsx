import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { findExam } from '../exams';
import { exampleAnswers } from '../logic/example';
import { recentResult } from '../state/hooks';
import { newSession } from '../state/session';
import { defaultData, store } from '../state/store';
import { S } from '../strings';
import type { Exam, Session } from '../types';
import { ExamSelect } from './ExamSelect';
import { History } from './History';
import { Start } from './Start';

// 시작 화면의 최근 결과(웹 0.4.1, 닫은 PR #22 에서 옮김): 채점한 기록이 있으면 결과 미리보기 자리에 가장 최근 결과, 없으면 미리보기.

const examA = findExam('sample-a') as Exam;

function made(id: string, gradedAt: string | null): Session {
  const base = newSession(examA.id, 'not_yet', null, '2026-12-01T00:00:00.000Z');
  return { ...base, id, answers: gradedAt ? exampleAnswers(examA) : {}, gradedAt, firstGradedAt: gradedAt };
}

function put(sessions: Session[], currentId: string | null) {
  store.update(() => ({ ...defaultData(), sessions, currentId }));
}

const html = () => renderToStaticMarkup(<Start resumeTo="/anatomy" />);

beforeEach(() => {
  store.update(() => defaultData());
});

describe('시작 화면의 최근 결과', () => {
  it('기록이 없으면 결과 미리보기를 보인다', () => {
    expect(recentResult(store.get())).toBeNull();
    expect(html()).toContain('data-testid="preview"');
    expect(html()).not.toContain('data-testid="recent"');
  });

  it('채점하지 않은 기록만 있으면 미리보기를 그대로 보인다', () => {
    put([made('s1', null)], 's1');
    expect(recentResult(store.get())).toBeNull();
    expect(html()).toContain('data-testid="preview"');
  });

  it('채점한 기록이 있으면 시험 이름, 점수, 작은 막대를 보이고 미리보기는 없다', () => {
    put([made('s1', '2026-12-01T01:00:00.000Z')], 's1');
    const page = html();
    expect(page).toContain('data-testid="recent"');
    expect(page).toContain(examA.title);
    expect(page).toContain('>78점<');
    expect(page).toContain('bar--mini');
    expect(page).not.toContain('data-testid="preview"');
    // 네 걸음과 쓰는 법 버튼은 그대로 둔다(작은 화면에서 스크롤 없이 들어가는 높이를 바꾸지 않게).
    expect(page).toContain('data-testid="start-steps"');
    expect(page).toContain('data-testid="start-howto"');
    // "예시 결과 보기" 버튼도 그대로다(아이폰과 웹 화면 테스트가 쓴다).
    expect(page).toContain(S.start.sampleResult);
    expect(page).toContain(S.start.privacy);
  });

  it('"이어서 보기"가 여는 기록이 채점됐으면 더 나중에 채점한 기록이 있어도 그 기록이다', () => {
    put([made('new', '2026-12-03T00:00:00.000Z'), made('old', '2026-12-02T00:00:00.000Z')], 'old');
    expect(recentResult(store.get())!.session.id).toBe('old');
  });

  it('답을 넣는 중이면 남은 기록 가운데 가장 나중에 채점한 것이다', () => {
    put([made('typing', null), made('old', '2026-12-02T00:00:00.000Z'), made('new', '2026-12-03T00:00:00.000Z')], 'typing');
    expect(recentResult(store.get())!.session.id).toBe('new');
  });
});

describe('웹 0.4.1 에서 옮긴 작은 것', () => {
  it('시험 고르기의 시험마다 문항 수 줄이 있다', () => {
    const page = renderToStaticMarkup(<ExamSelect />);
    expect(page).toContain('data-testid="count-line"');
    expect(page).toContain(`>${S.exams.count(examA.items.length)}<`);
  });

  it('기록 목록의 채점한 기록에만 작은 막대가 있다', () => {
    put([made('graded', '2026-12-01T01:00:00.000Z'), made('typing', null)], null);
    const page = renderToStaticMarkup(<History />);
    expect(page.match(/data-testid="history-item"/g)?.length).toBe(2);
    expect(page.match(/bar--mini/g)?.length).toBe(1);
  });
});
