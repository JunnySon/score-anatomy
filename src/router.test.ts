import { describe, expect, it } from 'vitest';
import { parseHash, settingsFrom, settingsPath } from './router';

// 설정 화면의 주소(작업 지시서 8 고침 3의 1-5 2번). 설정을 더해도 다른 주소를 읽는 방식은 그대로다.

describe('주소 읽기', () => {
  it('설정 주소(#/settings)를 읽는다', () => {
    const r = parseHash('#/settings');
    expect(r.demo).toBe(false);
    expect(r.name).toBe('settings');
    expect(r.param).toBeNull();
    expect(r.raw).toBe('/settings');
    expect([...r.query.keys()]).toEqual([]);
    expect(parseHash('#/settings?from=history').query.get('from')).toBe('history');
  });

  it('설정에서 돌아갈 곳: 기록 화면에서 들어왔을 때만 기록 화면이고, 그 밖에는 시작 화면이다', () => {
    expect(settingsFrom(parseHash('#/settings?from=history'))).toBe('history');
    expect(settingsFrom(parseHash('#/settings'))).toBe('start');
    expect(settingsFrom(parseHash('#/settings?from=start'))).toBe('start');
    expect(settingsFrom(parseHash('#/settings?from=x'))).toBe('start');
    expect(settingsPath('history')).toBe('/settings?from=history');
    expect(settingsPath('start')).toBe('/settings');
    expect(settingsPath()).toBe('/settings');
  });

  it('설정을 더해도 다른 주소 읽기는 그대로다', () => {
    expect(parseHash('').name).toBe('start');
    expect(parseHash('#/').name).toBe('start');
    const demo = parseHash('#/demo');
    expect([demo.demo, demo.name]).toEqual([true, 'anatomy']);
    const demoSettings = parseHash('#/demo/settings');
    expect([demoSettings.demo, demoSettings.name]).toEqual([true, 'settings']);
    expect(parseHash('#/settingsx').name).toBe('unknown');
    expect(parseHash('#/history').name).toBe('history');
    // 아래 탭 다섯 개의 새 주소(과외, 커뮤니티).
    expect(parseHash('#/tutor').name).toBe('tutor');
    expect(parseHash('#/community').name).toBe('community');
    const demoTutor = parseHash('#/demo/tutor');
    expect([demoTutor.demo, demoTutor.name]).toEqual([true, 'tutor']);
    expect(parseHash('#/tutors').name).toBe('unknown');
    const retry = parseHash('#/retry/t03');
    expect([retry.name, retry.param]).toEqual(['retry', 't03']);
    const rows = parseHash('#/?input=rows');
    expect([rows.name, rows.query.get('input')]).toEqual(['start', 'rows']);
  });
});
