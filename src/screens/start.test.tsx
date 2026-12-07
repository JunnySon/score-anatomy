import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { findExam } from '../exams';
import { exampleAnswers } from '../logic/example';
import { recentResult } from '../state/hooks';
import { newSession } from '../state/session';
import { defaultData, store } from '../state/store';
import { S } from '../strings';
import type { Exam, Session } from '../types';
import { Start } from './Start';

// 시작 화면의 주인공 카드(지시서 9 의 5장): 채점한 기록이 있으면 가장 최근 결과, 없으면 네 걸음과 결과 미리보기.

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
  it('기록이 없으면 네 걸음과 결과 미리보기를 보인다', () => {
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
    expect(page).not.toContain('data-testid="start-steps"');
    expect(page).toContain('data-testid="start-howto"');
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
