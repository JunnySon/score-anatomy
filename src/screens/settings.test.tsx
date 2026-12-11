import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Routes } from '../App';
import { findExam } from '../exams';
import { exampleAnswers } from '../logic/example';
import { parseHash } from '../router';
import { deleteAllSessions, removeAllState } from '../state/hooks';
import { newSession } from '../state/session';
import { defaultData, store } from '../state/store';
import { newRun } from '../state/testlog';
import { S, S_APP } from '../strings';
import type { AppData, Exam, Session } from '../types';
import { History } from './History';
import { privacyLines, Settings } from './Settings';

// 설정 화면(작업 지시서 8 고침 3의 1-5 2번)을 글자로 그려서(서버 렌더링) 확인한다.
// 화면이 읽는 플랫폼(#platform)의 두 칸(remoteBridge, appText)만 테스트가 껍데기에 맞게 바꾸고, 나머지는 브라우저용 그대로 둔다.
// 누르고 지우는 흐름과 초점, 모양은 브라우저 화면 테스트(e2e/settings.spec.ts)가 본다.
// 단위 테스트의 플랫폼에는 저장소가 없어서(기록을 저장하지 못하는 상태) 개인정보 안내의 줄은 순수 함수(privacyLines)로 확인한다.

const shell = vi.hoisted(() => ({ remoteBridge: false, appText: null as unknown }));

vi.mock('#platform', async (importOriginal) => {
  const real = await importOriginal<typeof import('../platform/web')>();
  return {
    platform: {
      ...real.platform,
      get remoteBridge() {
        return shell.remoteBridge;
      },
      get appText() {
        return shell.appText;
      },
    },
  };
});

const examA = findExam('sample-a') as Exam;
const NOW = '2026-11-22T10:00:00.000Z';
const VERSION = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version;

function session(id: string, createdAt = NOW): Session {
  return { ...newSession(examA.id, 'not_yet', null, createdAt), id, answers: exampleAnswers(examA) };
}

/** 주소의 화면을 그린다(App.tsx 의 Routes). */
function routeHtml(path: string): string {
  const route = parseHash(`#${path}`);
  return renderToStaticMarkup(<Routes route={route} screenKey={route.name} />);
}

const settingsHtml = (from: 'start' | 'history' = 'start') => renderToStaticMarkup(<Settings from={from} />);
const historyHtml = () => renderToStaticMarkup(<History />);
/** 설정 화면에 누를 수 있는(쓸 수 없는 모양이 아닌) "모두 지우기"가 있는지. */
const enabledRemoveAll = (html: string) => /data-testid="settings-remove-all">/.test(html);

beforeEach(() => {
  store.update(() => defaultData());
});

afterEach(() => {
  shell.remoteBridge = false;
  shell.appText = null;
});

describe('설정 화면', () => {
  it('Routes 가 #/settings 를 그린다: 쓰는 법 보기, 개인정보, 기록 지우기, 앱 버전', () => {
    const html = routeHtml('/settings');
    expect(html).toContain('<h1 class="top__title">설정</h1>');
    for (const id of ['settings-howto', 'settings-privacy', 'settings-records', 'settings-version']) expect(html).toContain(`data-testid="${id}"`);
    // 차례: 쓰는 법 보기, 개인정보 안내, 기록 모두 지우기, 앱 버전(작업 지시서 8 고침 3의 1-5 2번).
    const order = ['settings-howto', 'settings-privacy', 'settings-records', 'settings-version'].map((id) => html.indexOf(`data-testid="${id}"`));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain(`>${S.guide.open}</button>`);
    // 처음 열 때 바텀시트나 확인 대화상자가 뜨지 않는다.
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('role="alertdialog"');
    // 넣지 않는 것: 화면 모드, 이름, 학교, 목표 점수.
    expect(html).not.toMatch(/다크|어두운 화면|라이트|밝은 화면|테마|목표 점수|목표 등급 정하기/);
  });

  it('들어온 곳과 상관없이 설정 탭이 지금 탭이다. 예시 결과 안의 설정 주소는 그리지 않는다', () => {
    for (const path of ['/settings', '/settings?from=history']) {
      const html = routeHtml(path);
      expect(html).toContain('href="#/settings" aria-current="page"');
      expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    }
    expect(routeHtml('/demo/settings')).toBe('');
  });

  it('지금 기록이 없어도 설정 화면을 그린다(처음 화면으로 돌려보내지 않는다)', () => {
    store.update((d) => ({ ...d, sessions: [], currentId: null }));
    expect(routeHtml('/settings')).toContain('data-testid="settings-privacy"');
  });

  it('앱 버전은 package.json 의 version 이다', () => {
    expect(settingsHtml()).toContain(`data-testid="settings-version">${VERSION}</p>`);
  });

  it('확인 글이 지우는 대상과 수를 적는다. 기록 화면의 확인 글은 그대로다', () => {
    const body = S.settings.removeAllBody(2);
    expect(body).toContain('2건');
    expect(body).toContain('넣은 답');
    expect(body).toContain('되돌릴 수 없어요');
    expect(S.history.confirmBody).toBe('지우면 되돌릴 수 없어요.');
  });

  it('기록이 없으면 지울 것이 없다고 적고, 버튼은 쓸 수 없는 모양으로 남긴다', () => {
    const html = settingsHtml();
    expect(html).toContain(S.settings.recordsEmpty);
    expect(html).toContain('data-testid="settings-remove-all" aria-disabled="true"');
    expect(enabledRemoveAll(html)).toBe(false);
  });

  it('기록이 있으면 건수를 적고 누를 수 있는 "모두 지우기"를 둔다', () => {
    store.update((d) => ({ ...d, sessions: [session('s1'), session('s2')], currentId: 's1' }));
    const html = settingsHtml();
    expect(html).toContain(S.settings.recordsCount(2));
    expect(enabledRemoveAll(html)).toBe(true);
    expect(html).toContain(`>${S.history.removeAll}</button>`);
  });
});

describe('모두 지우기의 보임이 기록 화면과 같다', () => {
  const run = (startedAt: number) => newRun('P01', 'keypad', examA.id, startedAt);
  const startAt = Date.parse(NOW);
  const cases: { name: string; data: () => AppData; state: ReturnType<typeof removeAllState>; release: ReturnType<typeof removeAllState> }[] = [
    { name: '기록 없음', data: () => defaultData(), state: 'empty', release: 'empty' },
    {
      name: '기록 두 건',
      data: () => ({ ...defaultData(), sessions: [session('s1'), session('s2')], currentId: 's1' }),
      state: 'ready',
      release: 'ready',
    },
    {
      name: '측정 중(이번 참가자의 기록이 있음)',
      data: () => {
        const r = run(startAt - 60_000);
        return { ...defaultData(), sessions: [session('s1')], currentId: 's1', testRuns: [r], activeRunId: r.id };
      },
      state: 'measuring',
      release: 'ready',
    },
    {
      name: '테스트 기기(측정 기록만 남아 있음)',
      data: () => {
        const r = { ...run(startAt - 60_000), endedAt: startAt };
        return { ...defaultData(), sessions: [session('s1')], testRuns: [r], activeRunId: null };
      },
      state: 'test-device',
      release: 'ready',
    },
    {
      name: '진행 중이라는 id 가 측정 기록에 없음',
      data: () => ({ ...defaultData(), sessions: [session('s1')], currentId: 's1', testRuns: [], activeRunId: 'run-gone' }),
      state: 'ready',
      release: 'ready',
    },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const d = c.data();
      expect(removeAllState(d)).toBe(c.state);
      // 앱 배포용 빌드에는 측정 기록 코드가 없어서 측정 중과 테스트 기기를 가르지 않는다.
      expect(removeAllState(d, false)).toBe(c.release);
      store.update(() => d);
      const history = historyHtml();
      const settings = settingsHtml();
      expect(enabledRemoveAll(settings), '설정 화면의 모두 지우기').toBe(history.includes('data-testid="history-remove-all"'));
      // 측정 중에는 기록 지우기 칸을 통째로 두지 않는다. 테스트 기기에서는 기록 화면처럼 안내만 둔다.
      expect(settings.includes('data-testid="settings-records"')).toBe(c.state !== 'measuring');
      expect(settings.includes('data-testid="settings-test-device"')).toBe(c.state === 'test-device');
    });
  }
});

describe('deleteAllSessions', () => {
  it('시험 기록과 지금 기록만 비우고 입력 방식, 보관 안내, 끝난 측정 기록은 그대로 둔다', () => {
    const finished = { ...newRun('P01', 'rows', examA.id, Date.parse(NOW) - 60_000), endedAt: Date.parse(NOW) };
    store.update((d) => ({
      ...d,
      sessions: [session('s1'), session('s2')],
      currentId: 's1',
      inputMode: 'rows',
      archiveNotice: true,
      testRuns: [finished],
      activeRunId: null,
    }));
    deleteAllSessions();
    const d = store.get();
    expect(d.sessions).toEqual([]);
    expect(d.currentId).toBeNull();
    expect(d.inputMode).toBe('rows');
    expect(d.archiveNotice).toBe(true);
    expect(d.testRuns).toEqual([finished]);
    expect(d.version).toBe(1);
  });
});

describe('개인정보 안내', () => {
  const allText = (lines: string[]) => lines.join('\n');

  it('브라우저: 가입, 저장하는 곳, 보내지 않음, 지우는 방법을 한 줄씩 적는다', () => {
    const lines = privacyLines(null, true, false);
    expect(lines).toEqual([S.settings.signUp, S.settings.storeWeb, S.settings.noSend, S.settings.clearWeb]);
    expect(new Set(lines).size).toBe(lines.length);
    for (const s of Object.values(S_APP)) if (typeof s === 'string') expect(allText(lines)).not.toContain(s);
  });

  it('브라우저에서 저장하지 못하면 저장한다고 적지 않고 저장하지 못한다는 사실을 적는다', () => {
    const lines = privacyLines(null, false, false);
    expect(lines).toContain(S.history.storageFailed);
    expect(lines).not.toContain(S.settings.storeWeb);
    expect(lines).not.toContain(S.settings.clearWeb);
  });

  it('앱: 앱 안에 저장함과 앱을 지우면 기록도 지워짐을 적고, 받은 시험 자료 안내는 자료가 있을 때만 적는다', () => {
    const plain = privacyLines(S_APP, true, false);
    expect(plain).toEqual([S.settings.signUp, S_APP.storeApp, S.settings.noSend, S_APP.historyNote]);
    expect(plain).not.toContain(S_APP.remoteSource);
    const withRemote = privacyLines(S_APP, true, true);
    expect(withRemote).toContain(S_APP.remoteSource);
    // 받은 자료 안내가 보내지 않는다는 말까지 하므로 같은 말을 두 번 적지 않는다.
    expect(withRemote).not.toContain(S.settings.noSend);
    expect(privacyLines(S_APP, false, false)).toContain(S_APP.storageFailed);
    expect(privacyLines(S_APP, false, false)).not.toContain(S_APP.storeApp);
    // 앱 안 파일은 기기 백업에 들어갈 수 있어서 "이 기기에만"이라고 적지 않는다.
    expect(allText(plain)).not.toContain('기기에만');
  });

  it('숫자, 느낌표, 화면 모드 말이 없다', () => {
    for (const lines of [privacyLines(null, true, false), privacyLines(null, false, false), privacyLines(S_APP, true, true), privacyLines(S_APP, false, false)]) {
      expect(allText(lines)).not.toMatch(/[0-9!]|다크|어두운|라이트|밝은|테마/);
    }
  });

  it('앱 안에서는 앱 문구로 그린다(브라우저 문구를 쓰지 않는다)', () => {
    shell.appText = S_APP;
    const html = settingsHtml();
    expect(html).toContain(S_APP.historyNote);
    expect(html).not.toContain(S.settings.clearWeb);
    expect(html).not.toContain(S.settings.storeWeb);
  });
});
