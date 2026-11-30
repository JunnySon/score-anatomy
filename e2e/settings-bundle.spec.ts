import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { S, S_APP, S_TOOLS } from '../src/strings';
import { BUNDLES, bundlePath, lastSavedJson, openBundle, otherRequestsOf } from './appBridge';
import { waitSettled } from './audit';
import { expect, expectHash, ROOT, test } from './helpers';
import { remoteData, sessionRecord, storeOf, testExam } from './remoteData';

// 아이폰 앱용 묶음(시험용과 배포용) 안의 설정 화면과 쓰는 법(작업 지시서 8 고침 3의 1-5 2번, 3번).
// 일반 빌드의 흐름, 초점, 화면 검사는 e2e/settings.spec.ts 가 보고, 여기서는 앱 안에서만 달라지는 것을 본다:
// 개인정보 안내의 앱 문구(받은 시험 자료가 있을 때와 없을 때), 묶음에 실린 앱 버전, 배포용 묶음에서 빠진 측정 기록 코드, 다리로 저장하는 모두 지우기.

const VERSION = (JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
const record = (id: string) => sessionRecord(id, 'sample-a');
/** 측정 기록만 남은 기기(테스트 기기). 배포용 묶음은 측정 기록을 읽어도 쓰지 않는다. */
const testDeviceStore = () =>
  JSON.stringify({
    ...JSON.parse(storeOf([record('s-1')])),
    testRuns: [
      {
        id: 'r-1',
        participant: 'P01',
        inputMode: 'keypad',
        plannedExamId: 'sample-a',
        startedAt: Date.UTC(2029, 11, 31, 0, 0, 0),
        endedAt: Date.UTC(2029, 11, 31, 1, 0, 0),
        sessionId: null,
        examId: null,
        screens: [],
      },
    ],
    activeRunId: null,
  });

for (const b of BUNDLES) {
  test(`${b}: 설정 화면의 개인정보는 앱 문구로 적고, 앱 버전은 package.json 의 버전이며, 쓰는 법이 열린다`, async ({ page }) => {
    await openBundle(page, b, { bridge: 1, store: storeOf([record('s-1')]) }, '/settings');
    await expectHash(page, '/settings');
    const privacy = page.getByTestId('settings-privacy');
    for (const line of [S.settings.signUp, S_APP.storeApp, S.settings.noSend, S_APP.historyNote]) await expect(privacy).toContainText(line);
    await expect(privacy.locator('li')).toHaveCount(4);
    for (const line of [S.settings.storeWeb, S.settings.clearWeb, S_APP.remoteSource, S.start.privacy]) await expect(privacy).not.toContainText(line);
    await expect(page.getByTestId('settings-version')).toHaveText(VERSION);
    await page.getByTestId('settings-howto').click();
    const sheet = page.getByRole('dialog', { name: S.guide.title, exact: true });
    await expect(sheet.getByTestId('howto-step')).toHaveCount(4);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId('settings-howto')).toBeFocused();
    expect(otherRequestsOf(page)).toEqual([]);
  });

  test(`${b}: 껍데기가 시험 자료를 넘겨줬으면 받은 자료 안내로 "보내지 않음"을 대신한다`, async ({ page }) => {
    const exam = testExam();
    await openBundle(page, b, { bridge: 2, store: storeOf([record('s-1')]), remote: remoteData(1, '2030-01-02T17:10', [exam]) }, '/settings');
    await expectHash(page, '/settings');
    const privacy = page.getByTestId('settings-privacy');
    await expect(privacy).toContainText(S_APP.remoteSource);
    await expect(privacy).not.toContainText(S.settings.noSend);
    await expect(privacy.locator('li')).toHaveCount(4);
    expect(otherRequestsOf(page)).toEqual([]);
  });

  test(`${b}: 모두 지우기는 확인을 거쳐 다리로 빈 기록을 저장한다`, async ({ page }) => {
    await openBundle(page, b, { bridge: 1, store: storeOf([record('s-1'), record('s-2')]) }, '/settings');
    await expectHash(page, '/settings');
    await expect(page.getByTestId('settings-records-count')).toHaveText(S.settings.recordsCount(2));
    await page.getByTestId('settings-remove-all').click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText(S.settings.removeAllBody(2));
    await dialog.getByRole('button', { name: S.history.confirmYes, exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => JSON.parse((await lastSavedJson(page)) ?? '{}').sessions).toEqual([]);
    await waitSettled(page);
    await expect(page.getByTestId('settings-remove-all')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByTestId('settings-remove-all')).toBeFocused();
    expect(await page.evaluate(() => window.localStorage.length)).toBe(0);
    expect(otherRequestsOf(page)).toEqual([]);
  });
}

test('테스트 기기의 기록: 시험용 묶음은 기록 화면처럼 안내만 두고, 측정 기록 코드가 빠진 배포용 묶음은 모두 지우기를 둔다', async ({ page }) => {
  await openBundle(page, 'app-test', { bridge: 1, store: testDeviceStore() }, '/settings');
  await expectHash(page, '/settings');
  await expect(page.getByTestId('settings-test-device')).toHaveText(S_TOOLS.testDevice);
  await expect(page.getByTestId('settings-remove-all')).toHaveCount(0);

  await openBundle(page, 'app-release', { bridge: 1, store: testDeviceStore() }, '/settings');
  await expectHash(page, '/settings');
  await expect(page.getByTestId('settings-test-device')).toHaveCount(0);
  await expect(page.getByTestId('settings-remove-all')).not.toHaveAttribute('aria-disabled', 'true');
  // 배포용 묶음에는 진행 중인 측정을 찾는 코드(activeRun)가 실리지 않는다(시험용 묶음에는 있다).
  const release = readFileSync(bundlePath('app-release'), 'utf8');
  const tools = readFileSync(bundlePath('app-test'), 'utf8');
  expect(release.includes('testRuns.find(')).toBe(false);
  expect(tools.includes('testRuns.find(')).toBe(true);
});
