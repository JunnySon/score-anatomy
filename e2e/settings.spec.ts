import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { S, S_TOOLS } from '../src/strings';
import { checkScreen, waitSettled } from './audit';
import { addMetric, expect, expectHash, openApp, ROOT, seedStore, settle, test } from './helpers';
import { sessionRecord, storeOf } from './remoteData';

// 설정 화면과 쓰는 법 바텀시트(작업 지시서 8 고침 3의 1-5 2번, 3번)의 흐름, 초점, 화면 검사, 캡처, 가로 넘침.
// 화면 검사는 모든 화면 검사(e2e/screens.spec.ts)와 같은 기준(e2e/audit.ts)이다. 그 코스의 캡처 수(81장)는 그대로 두고,
// 이 화면들의 캡처는 docs/screens/settings 아래에 따로 남긴다.
// 앱용 묶음 안의 설정 화면(앱 문구, 받은 시험 자료, 앱 버전, 다리로 저장하는 모두 지우기)은 e2e/settings-bundle.spec.ts 가 본다.
// 가로 넘침 기록은 kind 'overflow-settings' 로 남긴다. verify 3번의 가로 넘침 수(일반 빌드 화면 17개와 앱 묶음 화면 6개)에 섞이지 않게 하려는 것이고,
// 넘침이 없는지는 이 파일의 테스트가 직접 본다.

const VERSION = (JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
const EMPTY = { version: 1, sessions: [], currentId: null, inputMode: 'keypad', testRuns: [], activeRunId: null };
/** 채점한 기록 두 건. */
const twoRecords = () =>
  JSON.parse(storeOf([sessionRecord('s-1', 'sample-a'), sessionRecord('s-2', 'sample-a', { createdAt: '2030-01-02T23:40:00.000Z' })]));
/** 표시 화면을 열 수 있는 채점 전 기록 한 건(9번은 찍음). */
const ungraded = () => JSON.parse(storeOf([sessionRecord('s-open', 'sample-a', { marks: { 9: 'guess' }, causes: {}, gradedAt: null, firstGradedAt: null })]));
/** 측정 기록 한 건(테스트 진행자용). 시작 시각은 기록을 넣은 때보다 앞이다. */
const run = (endedAt: number | null) => ({
  id: 'r-1',
  participant: 'P01',
  inputMode: 'keypad',
  plannedExamId: 'sample-a',
  startedAt: Date.UTC(2029, 11, 31, 0, 0, 0),
  endedAt,
  sessionId: null,
  examId: null,
  screens: [],
});
const measuring = () => ({ ...JSON.parse(storeOf([sessionRecord('s-1', 'sample-a')])), testRuns: [run(null)], activeRunId: 'r-1' });
const testDevice = () => ({ ...JSON.parse(storeOf([sessionRecord('s-1', 'sample-a')])), testRuns: [run(Date.UTC(2029, 11, 31, 1, 0, 0))], activeRunId: null });

async function openWith(page: Page, store: unknown, hash: string): Promise<void> {
  await openApp(page, '/');
  await seedStore(page, store);
  await page.reload();
  await openApp(page, hash);
  await expectHash(page, hash.split('?')[0]!);
}

const storedText = (page: Page) => page.evaluate(() => window.localStorage.getItem('score-anatomy'));
const sheet = (page: Page) => page.getByRole('dialog', { name: S.guide.title, exact: true });

test.describe('설정 화면', () => {
  test('시작 화면에서 들어가면 시작 화면으로, 기록 화면에서 들어가면 기록 화면으로 돌아오고 지금 탭은 늘 설정 탭이다', async ({ page }) => {
    await openApp(page, '/');
    await page.getByTestId('start-settings').click();
    await expectHash(page, '/settings');
    await expect(page.getByRole('heading', { level: 1, name: S.settings.title, exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: S.tabs.settings, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('a.tab[aria-current="page"]')).toHaveCount(1);
    await page.getByRole('button', { name: S.common.back, exact: true }).click();
    await expectHash(page, '/');

    await openApp(page, '/history');
    await page.getByTestId('history-settings').click();
    await expectHash(page, '/settings');
    expect(await page.evaluate(() => window.location.hash)).toBe('#/settings?from=history');
    await expect(page.getByRole('link', { name: S.tabs.settings, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('a.tab[aria-current="page"]')).toHaveCount(1);
    await page.getByRole('button', { name: S.common.back, exact: true }).click();
    await expectHash(page, '/history');

    // 아래 탭의 설정으로 들어가면 뒤로 가기는 시작 화면이다.
    await page.getByRole('link', { name: S.tabs.settings, exact: true }).click();
    await expectHash(page, '/settings');
    expect(await page.evaluate(() => window.location.hash)).toBe('#/settings');
    await page.getByRole('button', { name: S.common.back, exact: true }).click();
    await expectHash(page, '/');
  });

  test('기록 모두 지우기: 지우는 대상과 수를 적은 확인을 거치고, 그만두면 그대로, 지우면 시험 기록만 비운다', async ({ page }) => {
    await openWith(page, { ...twoRecords(), inputMode: 'rows' }, '/settings');
    await expect(page.getByTestId('settings-records-count')).toHaveText(S.settings.recordsCount(2));
    const removeAll = page.getByTestId('settings-remove-all');
    await expect(removeAll).toHaveText(S.history.removeAll);

    await removeAll.click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText(S.history.confirmAll);
    await expect(dialog).toContainText(S.settings.removeAllBody(2));
    await dialog.getByRole('button', { name: S.history.confirmNo, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(removeAll).toBeFocused();
    expect(JSON.parse((await storedText(page))!).sessions).toHaveLength(2);

    await removeAll.click();
    await page.getByRole('alertdialog').getByRole('button', { name: S.history.confirmYes, exact: true }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    const stored = JSON.parse((await storedText(page))!) as { version: number; sessions: unknown[]; currentId: unknown; inputMode: string };
    expect(stored.sessions).toEqual([]);
    expect(stored.currentId).toBeNull();
    expect(stored.inputMode).toBe('rows');
    expect(stored.version).toBe(1);
    // 지운 뒤에도 버튼은 쓸 수 없는 모양으로 남고 초점이 그 버튼으로 돌아온다. 지웠다는 것을 화면 낭독기에 전한다.
    await expect(removeAll).toHaveAttribute('aria-disabled', 'true');
    await expect(removeAll).toBeFocused();
    await expect(page.getByTestId('settings-records-count')).toHaveText(S.settings.recordsEmpty);
    await expect(page.getByTestId('settings-live')).toHaveText(S.settings.removed);
    // 쓸 수 없는 버튼은 눌러도 확인이 뜨지 않는다(aria-disabled 라 Playwright 가 기다리지 않게 force 로 누른다).
    await waitSettled(page);
    await removeAll.click({ force: true });
    await expect(page.getByRole('alertdialog')).toHaveCount(0);

    await openApp(page, '/history');
    await expect(page.getByTestId('history-empty')).toBeVisible();
    await openApp(page, '/');
    await expect(page.getByRole('button', { name: S.start.resume })).toHaveCount(0);
  });

  test('측정 중에는 기록 지우기 칸을 두지 않고, 테스트 기기에서는 기록 화면처럼 안내만 둔다', async ({ page }) => {
    await openWith(page, measuring(), '/settings');
    await expect(page.getByTestId('settings-privacy')).toBeVisible();
    await expect(page.getByTestId('settings-records')).toHaveCount(0);
    await expect(page.getByTestId('settings-remove-all')).toHaveCount(0);
    await openApp(page, '/history');
    await expect(page.getByTestId('history-remove-all')).toHaveCount(0);

    await openWith(page, testDevice(), '/settings');
    await expect(page.getByTestId('settings-test-device')).toHaveText(S_TOOLS.testDevice);
    await expect(page.getByTestId('settings-remove-all')).toHaveCount(0);
    await openApp(page, '/history');
    await expect(page.getByTestId('history-test-device')).toBeVisible();
    await expect(page.getByTestId('history-remove-all')).toHaveCount(0);
  });

  test('앱 버전은 package.json 의 버전이고, 개인정보 안내는 사실만 적는다. 저장하지 못하면 저장한다고 적지 않는다', async ({ page }) => {
    await openApp(page, '/settings');
    await expect(page.getByTestId('settings-version')).toHaveText(VERSION);
    const privacy = page.getByTestId('settings-privacy');
    for (const line of [S.settings.signUp, S.settings.storeWeb, S.settings.noSend, S.settings.clearWeb]) await expect(privacy).toContainText(line);
    await expect(privacy.locator('li')).toHaveCount(4);
    await expect(privacy).not.toContainText(S.history.storageFailed);

    // 이 브라우저에서 저장소를 쓸 수 없을 때(behavior.spec.ts 의 "저장이 안 되는 브라우저"와 같은 방법).
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new Error('quota');
      };
      Storage.prototype.getItem = () => {
        throw new Error('denied');
      };
    });
    await page.reload();
    await openApp(page, '/settings');
    await expect(privacy).toContainText(S.history.storageFailed);
    await expect(privacy).not.toContainText(S.settings.storeWeb);
    await expect(privacy).not.toContainText(S.settings.clearWeb);
  });
});

test.describe('쓰는 법', () => {
  /** 여는 버튼이 있는 세 화면. 표시 화면은 채점 전 기록을 넣고 연다. */
  const openers: { name: string; store: unknown; hash: string; testId: string }[] = [
    { name: '시작', store: EMPTY, hash: '/', testId: 'start-howto' },
    { name: '설정', store: EMPTY, hash: '/settings', testId: 'settings-howto' },
    { name: '표시', store: ungraded(), hash: '/marks', testId: 'marks-howto' },
  ];

  test('시작, 설정, 표시 화면에서 열고 Esc, 닫기, 바깥 누름으로 닫으면 연 버튼으로 초점이 돌아온다', async ({ page }) => {
    for (const o of openers) {
      await openWith(page, o.store, o.hash);
      const opener = page.getByTestId(o.testId);
      await expect(opener).toHaveText(S.guide.open);
      const closeWays: [string, () => Promise<void>][] = [
        ['Esc', () => page.keyboard.press('Escape')],
        ['닫기', () => sheet(page).getByRole('button', { name: S.common.close, exact: true }).click()],
        ['바깥', () => page.locator('.scrim').click({ position: { x: 10, y: 10 } })],
      ];
      for (const [way, close] of closeWays) {
        await opener.click();
        await expect(sheet(page), `${o.name}: 열림`).toBeVisible();
        await expect(page.locator('main.body')).toHaveAttribute('inert', '');
        await close();
        await expect(sheet(page), `${o.name}: ${way}로 닫힘`).toHaveCount(0);
        await expect(page.locator('main.body')).not.toHaveAttribute('inert', '');
        await expect(opener, `${o.name}: ${way}로 닫은 뒤 초점`).toBeFocused();
        // 키보드로 닫으면 돌아온 초점의 고리가 보인다(초점을 받은 버튼으로 연 경우).
        if (way === 'Esc') await expect(opener, `${o.name}: Esc 뒤 초점 고리`).toHaveCSS('outline-style', 'solid');
      }
    }
  });

  test('손가락으로 열고 닫으면 연 버튼으로 초점이 돌아오되 고리는 그리지 않는다(두 번째에도). 키보드로 닫으면 고리가 보인다', async ({ page }) => {
    const tapClose = async () => {
      await waitSettled(page);
      await sheet(page).getByRole('button', { name: S.common.close, exact: true }).tap();
      await expect(sheet(page)).toHaveCount(0);
    };
    for (const o of openers) {
      await openWith(page, o.store, o.hash);
      const opener = page.getByTestId(o.testId);
      for (const round of [1, 2]) {
        await waitSettled(page);
        await opener.tap();
        await expect(sheet(page), `${o.name} ${round}: 열림`).toBeVisible();
        await tapClose();
        await expect(opener, `${o.name} ${round}: 닫은 뒤 초점`).toBeFocused();
        // 손가락으로 닫았으므로 돌아온 초점에 고리를 그리지 않는다(고른 표시처럼 보이지 않게). 표지는 고리를 끄는 옵션을 모르는 엔진을 위한 것이다.
        await expect(opener, `${o.name} ${round}: 표지`).toHaveAttribute('data-quiet-focus', '');
        await expect(opener, `${o.name} ${round}: 고리 없음`).toHaveCSS('outline-style', 'none');
      }
      // 손가락으로 열었어도 Esc(키보드)로 닫으면 고리가 보인다.
      await waitSettled(page);
      await opener.tap();
      await expect(sheet(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toHaveCount(0);
      await expect(opener, `${o.name}: Esc 뒤 초점`).toBeFocused();
      await expect(opener).not.toHaveAttribute('data-quiet-focus', '');
      await expect(opener, `${o.name}: Esc 뒤 고리`).toHaveCSS('outline-style', 'solid');
    }
    // 설정 화면의 모두 지우기 확인도 같다: 손가락으로 그만두기 두 번과 지우기 모두 고리 없이 그 버튼으로 돌아온다.
    await openWith(page, twoRecords(), '/settings');
    const removeAll = page.getByTestId('settings-remove-all');
    const dialog = page.getByRole('alertdialog');
    for (const answer of [S.history.confirmNo, S.history.confirmNo, S.history.confirmYes]) {
      await waitSettled(page);
      await removeAll.tap();
      await expect(dialog).toBeVisible();
      await waitSettled(page);
      await dialog.getByRole('button', { name: answer, exact: true }).tap();
      await expect(dialog).toHaveCount(0);
      await expect(removeAll, `${answer} 뒤 초점`).toBeFocused();
      await expect(removeAll, `${answer} 뒤 고리 없음`).toHaveCSS('outline-style', 'none');
    }
    await expect(removeAll).toHaveAttribute('aria-disabled', 'true');
  });

  test('고리를 끄는 focus 옵션을 모르는 엔진에서도 손가락으로 닫은 뒤 고리가 없고, 창을 바꿨다 돌아와도 그대로이며, 키를 누르면 표지가 빠진다', async ({ page }) => {
    // focusVisible 옵션을 지워서 그 옵션을 모르는 엔진처럼 만든다.
    await page.addInitScript(() => {
      const original = HTMLElement.prototype.focus;
      HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
        const rest = { ...(options ?? {}) } as FocusOptions & { focusVisible?: boolean };
        delete rest.focusVisible;
        return original.call(this, rest);
      };
    });
    await openWith(page, EMPTY, '/');
    const opener = page.getByTestId('start-howto');
    await waitSettled(page);
    await opener.tap();
    await expect(sheet(page)).toBeVisible();
    await waitSettled(page);
    await sheet(page).getByRole('button', { name: S.common.close, exact: true }).tap();
    await expect(sheet(page)).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(opener).toHaveAttribute('data-quiet-focus', '');
    await expect(opener).toHaveCSS('outline-style', 'none');
    // 탭이나 앱이 뒤로 갔다 돌아올 때의 blur 와 focus 는 초점을 옮기지 않아서 표지가 남는다.
    await opener.evaluate((el) => {
      el.dispatchEvent(new FocusEvent('blur'));
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
      el.dispatchEvent(new FocusEvent('focus'));
    });
    await expect(opener).toHaveAttribute('data-quiet-focus', '');
    await expect(opener).toHaveCSS('outline-style', 'none');
    // 키를 누르면 표지가 빠진다(그 뒤로는 키보드의 고리가 평소대로 보인다).
    await page.keyboard.press('Tab');
    await expect(opener).not.toHaveAttribute('data-quiet-focus', '');
  });

  test('처음 켰을 때 저절로 뜨지 않고, 열고 닫아도 기록에 아무것도 남기지 않는다', async ({ page }) => {
    await openApp(page, '/');
    await waitSettled(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await storedText(page)).toBeNull();
    await page.reload();
    await openApp(page, '/');
    await waitSettled(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByTestId('start-howto').click();
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    expect(await storedText(page)).toBeNull();

    // 기록이 있는 표시 화면에 처음 들어가도 뜨지 않고, 열고 닫아도 저장한 기록이 그대로다.
    await openWith(page, ungraded(), '/marks');
    await waitSettled(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const before = await storedText(page);
    await page.getByTestId('marks-howto').click();
    await expect(sheet(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
    expect(await storedText(page)).toBe(before);
  });

  test('네 걸음이 칸 그림과 한 줄씩이고 표시하기에 예가 하나 있다. 열어도 표시와 점수는 그대로다', async ({ page }) => {
    await openWith(page, ungraded(), '/marks');
    const grade = page.getByTestId('grade');
    const gradeText = await grade.textContent();
    await page.getByTestId('marks-howto').click();
    const dialog = sheet(page);
    await expect(dialog.getByTestId('howto-step')).toHaveCount(4);
    await expect(dialog.getByTestId('howto-step-name')).toHaveText([...S.guide.steps]);
    await expect(dialog.getByTestId('howto-steps').locator('svg[aria-hidden="true"]')).toHaveCount(4);
    await expect(dialog.getByTestId('howto-example')).toHaveCount(1);
    await expect(dialog.getByTestId('howto-example')).toHaveText(S.guide.markExample);
    for (const line of S.guide.lines) await expect(dialog).toContainText(line);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-mark-cell="9"]')).toHaveAttribute('data-mark', 'guess');
    await expect(grade).toHaveText(gradeText ?? '');
    const marks = (JSON.parse((await storedText(page))!) as { sessions: { marks: Record<string, string> }[] }).sessions[0]!.marks;
    expect(marks).toEqual({ 9: 'guess' });
  });
});

// 화면 검사와 캡처: 모든 화면 검사(e2e/screens.spec.ts)와 같은 네 가지 화면 조건.
const RUNS = [
  { title: '밝은 화면 390x844', id: 'settings-light-390x844', shotDir: 'light', viewport: { width: 390, height: 844 }, colorScheme: 'light' as const, deviceScaleFactor: 2 },
  { title: '어두운 화면 390x844', id: 'settings-dark-390x844', shotDir: 'dark', viewport: { width: 390, height: 844 }, colorScheme: 'dark' as const, deviceScaleFactor: 2 },
  { title: '작은 화면 360x640', id: 'settings-light-360x640', shotDir: 'small', viewport: { width: 360, height: 640 }, colorScheme: 'light' as const, deviceScaleFactor: 1 },
  { title: '넓은 폭 430x932', id: 'settings-dark-430x932', shotDir: null, viewport: { width: 430, height: 932 }, colorScheme: 'dark' as const, deviceScaleFactor: 1 },
];

/** 검사하고 캡처하는 상태. prepare 는 열린 뒤 그 상태를 만드는 조작이다. */
const STATES: { name: string; store: () => unknown; hash: string; prepare?: (page: Page) => Promise<void> }[] = [
  { name: '설정', store: twoRecords, hash: '/settings' },
  { name: '설정-기록에서', store: twoRecords, hash: '/settings?from=history' },
  {
    name: '설정-쓰는법',
    store: twoRecords,
    hash: '/settings',
    prepare: async (page) => {
      await page.getByTestId('settings-howto').click();
      await expect(sheet(page)).toBeVisible();
    },
  },
  {
    name: '설정-모두지우기확인',
    store: twoRecords,
    hash: '/settings',
    prepare: async (page) => {
      await page.getByTestId('settings-remove-all').click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
    },
  },
  { name: '설정-기록없음', store: () => EMPTY, hash: '/settings' },
  { name: '설정-테스트기기', store: testDevice, hash: '/settings' },
  {
    name: '시작-쓰는법',
    store: () => EMPTY,
    hash: '/',
    prepare: async (page) => {
      await page.getByTestId('start-howto').click();
      await expect(sheet(page)).toBeVisible();
    },
  },
  {
    name: '표시-쓰는법',
    store: ungraded,
    hash: '/marks',
    prepare: async (page) => {
      await page.getByTestId('marks-howto').click();
      await expect(sheet(page)).toBeVisible();
    },
  },
];

/**
 * 캡처를 남긴다. 화면 없이 실행한 Chrome 은 첫 캡처를 "Unable to capture screenshot"으로 실패할 때가 있어서,
 * 그 오류일 때만 한 프레임을 기다렸다가 두 번까지 다시 찍는다(e2e/tour.ts 와 같다).
 */
async function capture(page: Page, path: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await page.screenshot({ path, animations: 'disabled' });
      return;
    } catch (e) {
      if (attempt >= 3 || !String(e).includes('Unable to capture screenshot')) throw e;
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
    }
  }
}

for (const r of RUNS) {
  test.describe(r.title, () => {
    test.use({ viewport: r.viewport, colorScheme: r.colorScheme, deviceScaleFactor: r.deviceScaleFactor });
    test(r.shotDir ? '설정과 쓰는 법 검사와 캡처' : '설정과 쓰는 법 검사', async ({ page }) => {
      const dir = r.shotDir ? resolve(ROOT, 'docs/screens/settings', r.shotDir) : null;
      if (dir) mkdirSync(dir, { recursive: true });
      let n = 0;
      for (const s of STATES) {
        n += 1;
        await openWith(page, s.store(), s.hash);
        if (s.prepare) await s.prepare(page);
        await settle(page);
        await checkScreen(page, s.name, r.id);
        if (dir) await capture(page, resolve(dir, `${String(n).padStart(2, '0')}-${s.name}.png`));
      }
    });
  });
}

// 가로 넘침(e2e/horizontal-width.spec.ts 와 같은 폭과 같은 잣대).
const WIDTHS = [360, 375, 390, 393, 402, 414, 430];

async function measure(page: Page): Promise<{ vw: number; docW: number; bodyW: number; offenders: string[] }> {
  await waitSettled(page);
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const offenders: string[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      if (el.closest('.sr-only, .tap-shield, script, style')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.right > vw + 0.5 || rect.left < -0.5) {
        const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
        offenders.push(`${el.tagName.toLowerCase()}${cls} ${Math.round(rect.left * 10) / 10}~${Math.round(rect.right * 10) / 10}`);
      }
    }
    return { vw, docW: document.documentElement.scrollWidth, bodyW: document.body.scrollWidth, offenders: offenders.slice(0, 10) };
  });
}

test('가로 넘침: 설정 화면과 쓰는 법 바텀시트가 폭 일곱 가지에서 넘치지 않는다', async ({ page }) => {
  const states = STATES.filter((s) => s.name !== '설정-테스트기기');
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 844 });
    for (const s of states) {
      await openWith(page, s.store(), s.hash);
      if (s.prepare) await s.prepare(page);
      const o = await measure(page);
      addMetric({ kind: 'overflow-settings', bundle: 'web', width, state: s.name, ...o });
      const at = `${width}px ${s.name}`;
      expect.soft(o.vw, at).toBe(width);
      expect.soft(o.docW, `${at}: 문서(html)의 스크롤 폭`).toBeLessThanOrEqual(o.vw);
      expect.soft(o.bodyW, `${at}: 본문(body)의 스크롤 폭`).toBeLessThanOrEqual(o.vw);
      expect.soft(o.offenders, `${at}: 화면 밖으로 나간 요소`).toEqual([]);
    }
  }
});

/** 글자를 크게 키워도(브라우저 글자 크기 24px) 이름 줄과 제목 줄의 버튼이 화면 밖으로 나가지 않는다. */
test('큰 글자: 시작 화면의 이름 줄, 기록 화면의 제목 줄, 표시 화면의 위쪽 줄, 설정 화면이 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 844 });
  const bigText = async () => {
    await page.addStyleTag({ content: 'html { font-size: 150% !important; }' });
    await settle(page);
  };
  const cases: [string, unknown, string][] = [
    ['시작', EMPTY, '/'],
    ['기록', twoRecords(), '/history'],
    ['표시', ungraded(), '/marks'],
    ['설정', twoRecords(), '/settings'],
  ];
  for (const [name, store, hash] of cases) {
    await openWith(page, store, hash);
    await bigText();
    const o = await measure(page);
    addMetric({ kind: 'overflow-settings', bundle: 'web', width: 360, state: `${name}(글자 150%)`, ...o });
    expect.soft(o.docW, `${name}: 문서 폭`).toBeLessThanOrEqual(o.vw);
    expect.soft(o.offenders, `${name}: 화면 밖으로 나간 요소`).toEqual([]);
  }
});

test('표시 화면의 위쪽 줄: "쓰는 법 보기" 옆의 긴 시험 이름은 두 줄까지 보이고 말줄임표가 붙으며, 위쪽 줄 높이와 칸 격자의 자리는 그대로다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openWith(page, ungraded(), '/marks');
  const title = page.locator('header.top .top__title');
  const gridY = async () => (await page.locator('main .grid5').boundingBox())!.y;
  const before = await gridY();
  // 실제 시험 이름처럼 긴 이름(세 줄 넘게 필요한 길이)으로 바꿔서 잰다.
  await title.evaluate((el) => {
    el.textContent = '2027학년도 3월 고2 전국연합학력평가 수학 영역 공통과목과 선택과목';
  });
  const m = await title.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { clamp: cs.getPropertyValue('-webkit-line-clamp'), ws: cs.whiteSpace, h: el.clientHeight, sh: el.scrollHeight, lh: parseFloat(cs.lineHeight) };
  });
  expect(m.clamp).toBe('2');
  expect(m.ws).toBe('normal');
  expect(m.h, '두 줄 높이 안').toBeLessThanOrEqual(2 * m.lh + 1);
  expect(m.sh, '두 줄을 넘는 부분은 잘림(말줄임표)').toBeGreaterThan(m.h);
  expect((await page.locator('header.top').boundingBox())!.height).toBeCloseTo(48, 0);
  expect(await gridY()).toBeCloseTo(before, 0);
});
