import { describe, expect, it } from 'vitest';
import {
  AUTH_NONE,
  BRIDGE3_MIN,
  bridge3Open,
  createBridge3,
  isDay,
  parseApplyStatus,
  parseAuth,
  parseQuota,
  parseRanges,
  parseSyncRecords,
  type Bridge3,
  type Handler,
} from './bridge3';

// 다리 규격 3 메시지 층(src/platform/bridge3.ts, docs/앱_다리_규격.md 8장)을 가짜 껍데기와 가짜 시계로 본다.
// 이 층은 규격 번호가 3 이상일 때만 열리고 지금은 어떤 껍데기에서도 열리지 않는다(BRIDGE_MAX 2).

interface Sent {
  name: Handler;
  body: Record<string, unknown>;
}

/** 가짜 시계가 있는 껍데기. now 를 앞으로 돌리면 시간이 지난 타이머가 울린다. */
function setup(bridgeNo: number | null = 3, canPost = true) {
  const sent: Sent[] = [];
  const warns: string[] = [];
  let now = 0;
  let nextTimer = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const bridge = createBridge3({
    bridgeNo,
    post: (name, body) => {
      if (!canPost) return false;
      sent.push({ name, body: body as Record<string, unknown> });
      return true;
    },
    setTimer: (fn, ms) => {
      const id = nextTimer++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer: (t) => void timers.delete(t as number),
    warn: (m) => warns.push(m),
  });
  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...timers]) {
      if (t.at <= now && timers.has(id)) {
        timers.delete(id);
        t.fn();
      }
    }
  };
  const b = bridge as Bridge3;
  const last = () => sent[sent.length - 1]!;
  const idOf = (i: number) => sent[i]!.body.reqId as number;
  return { b, bridge, sent, warns, advance, timers, last, idOf };
}

const QUOTA = { rights: { features: [], pending: false, endsAt: null }, grading: { left: 3, refillSeconds: 3600, needsOnline: false } };
const flush = () => Promise.resolve().then(() => undefined);

describe('문 (규격 번호 3 이상)', () => {
  it('규격 1, 2, 번호 없음에서는 열리지 않고 아무것도 보내지 않는다', () => {
    for (const no of [null, 1, 2, 0, 2.5]) {
      const s = setup(no as number | null);
      expect(s.bridge, `bridge ${no}`).toBeNull();
      expect(s.sent).toEqual([]);
    }
  });
  it('3 이상의 정수에서만 열린다. 조건은 BRIDGE3_MIN 하나다', () => {
    expect(BRIDGE3_MIN).toBe(3);
    expect(bridge3Open(3)).toBe(true);
    expect(bridge3Open(4)).toBe(true);
    expect(bridge3Open(2)).toBe(false);
    expect(bridge3Open(3.5)).toBe(false);
    expect(setup(3).bridge).not.toBeNull();
  });
});

describe('quota 겉모양', () => {
  it('rights 와 grading 만 있는 알림을 받는다', () => {
    expect(parseQuota(QUOTA)).toEqual(QUOTA);
    expect(parseQuota({ ...QUOTA, grading: { left: 0, refillSeconds: null, needsOnline: true } })?.grading).toEqual({ left: 0, refillSeconds: null, needsOnline: true });
  });
  it('solution, trustedNow, online 같은 모르는 칸이 있어도 깨지지 않고 읽지 않는다', () => {
    const q = parseQuota({ ...QUOTA, solution: { left: 3 }, trustedNow: 1, online: false, extra: 1 });
    expect(q).toEqual(QUOTA);
    expect(Object.keys(q!).sort()).toEqual(['grading', 'rights']);
    expect(Object.keys(q!.grading).sort()).toEqual(['left', 'needsOnline', 'refillSeconds']);
  });
  it('rights 가 객체가 아니거나 모르는 이름이 들어도 깨지지 않는다', () => {
    const none = { features: [], pending: false, endsAt: null };
    for (const r of [null, 3, 'x', [], undefined]) expect(parseQuota({ ...QUOTA, rights: r })?.rights).toEqual(none);
    expect(parseQuota({ ...QUOTA, rights: { features: ['noAds', 7, null], pending: 'yes', endsAt: '2027-02-30', z: 1 } })?.rights).toEqual({ features: ['noAds'], pending: false, endsAt: null });
    expect(parseQuota({ ...QUOTA, rights: { features: [], pending: true, endsAt: '2027-03-31' } })?.rights).toEqual({ features: [], pending: true, endsAt: '2027-03-31' });
  });
  it('grading 이 틀리면 null 이다(객체가 아님, left 가 음수나 소수, needsOnline 이 참거짓이 아님, refillSeconds 가 글자)', () => {
    for (const v of [null, 1, 'a', [], {}, { ...QUOTA, grading: null }, { ...QUOTA, grading: { left: -1, refillSeconds: null, needsOnline: false } }, { ...QUOTA, grading: { left: 1.5, refillSeconds: null, needsOnline: false } }, { ...QUOTA, grading: { left: 1, refillSeconds: '3', needsOnline: false } }, { ...QUOTA, grading: { left: 1, refillSeconds: null, needsOnline: 0 } }]) {
      expect(parseQuota(v)).toBeNull();
    }
  });
  it('시작할 때의 quota 가 틀리면 null 로 보고 경고를 남긴다. 없거나 null 이면 조용히 null', () => {
    const s = setup();
    expect(s.b.readStartQuota(QUOTA)).toEqual(QUOTA);
    expect(s.b.readStartQuota({ grading: 1 })).toBeNull();
    expect(s.warns).toHaveLength(1);
    expect(s.b.readStartQuota(null)).toBeNull();
    expect(s.b.readStartQuota(undefined)).toBeNull();
    expect(s.warns).toHaveLength(1);
  });
});

describe('quotaStatus 와 reqId 짝짓기', () => {
  it('status 를 보내고 같은 reqId 의 quota 알림으로 답을 받는다', async () => {
    const s = setup();
    const p = s.b.quotaStatus();
    expect(s.last()).toEqual({ name: 'saQuota', body: { op: 'status', reqId: 1 } });
    s.b.receive({ type: 'quota', reqId: 1, ...QUOTA, solution: 1 });
    expect(await p).toEqual({ ok: true, quota: QUOTA });
    expect(s.b.pendingCount()).toBe(0);
  });
  it('reqId 는 1 이상의 정수이고 겹치지 않는다', () => {
    const s = setup();
    void s.b.quotaStatus();
    void s.b.useGrading('r1', 'e1');
    void s.b.scanStatus();
    void s.b.openPolicy();
    const ids = s.sent.map((m) => m.body.reqId as number);
    expect(ids.every((n) => Number.isInteger(n) && n >= 1)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('응답이 보낸 순서와 다르게 와도 맞는 요청에 붙는다', async () => {
    const s = setup();
    const a = s.b.useGrading('r1', 'e1');
    const b = s.b.useGrading('r2', 'e1');
    const c = s.b.openPolicy();
    s.b.receive({ type: 'openResult', reqId: s.idOf(2), ok: true, reason: null });
    s.b.receive({ type: 'quotaResult', reqId: s.idOf(1), ok: false, reason: 'exhausted', secondsLeft: 60 });
    s.b.receive({ type: 'quotaResult', reqId: s.idOf(0), ok: true, reason: null, counted: 'new' });
    expect(await a).toEqual({ ok: true, counted: 'new' });
    expect(await b).toEqual({ ok: false, reason: 'exhausted', secondsLeft: 60 });
    expect(await c).toEqual({ ok: true });
  });
  it('같은 reqId 의 응답이 두 번 오면 둘째는 버린다', async () => {
    const s = setup();
    const p = s.b.useGrading('r1', 'e1');
    s.b.receive({ type: 'quotaResult', reqId: 1, ok: true, counted: 'new' });
    s.b.receive({ type: 'quotaResult', reqId: 1, ok: false, reason: 'exhausted', secondsLeft: 1 });
    expect(await p).toEqual({ ok: true, counted: 'new' });
  });
  it('요청 종류와 다른 메시지나 모르는 reqId 의 응답은 버린다', async () => {
    const s = setup();
    const p = s.b.useGrading('r1', 'e1');
    s.b.receive({ type: 'openResult', reqId: 1, ok: true });
    s.b.receive({ type: 'quotaResult', reqId: 99, ok: true, counted: 'new' });
    s.b.receive({ type: 'quotaResult', reqId: 0, ok: true, counted: 'new' });
    s.b.receive({ type: 'quotaResult', reqId: '1', ok: true, counted: 'new' });
    expect(s.b.pendingCount()).toBe(1);
    s.b.receive({ type: 'quotaResult', reqId: 1, ok: true, counted: 'already' });
    expect(await p).toEqual({ ok: true, counted: 'already' });
  });
  it('받을 곳이 없어 보내지 못하면 기다리지 않고 바로 거절로 끝낸다', async () => {
    const s = setup(3, false);
    expect(await s.b.useGrading('r', 'e')).toEqual({ ok: false, reason: 'noResponse' });
    expect(await s.b.scanStatus()).toBe('unavailable');
    expect(s.b.pendingCount()).toBe(0);
  });
});

describe('기다리는 시간', () => {
  it('saQuota, saOpen, saScan status 는 10초에서 거절로 끝나고 그 뒤에 온 응답은 버린다', async () => {
    const s = setup();
    const q = s.b.quotaStatus();
    const g = s.b.useGrading('r', 'e');
    const o = s.b.openPolicy();
    const c = s.b.scanStatus();
    s.advance(9_999);
    expect(s.b.pendingCount()).toBe(4);
    s.advance(1);
    expect(await q).toEqual({ ok: false, reason: 'noResponse' });
    expect(await g).toEqual({ ok: false, reason: 'noResponse' });
    expect(await o).toEqual({ ok: false, reason: 'unavailable' });
    expect(await c).toBe('unavailable');
    expect(s.b.pendingCount()).toBe(0);
    // 늦은 응답은 reqId 가 맞아도 버린다(아무 일도 없고 듣는 쪽에도 가지 않는다).
    const heard: unknown[] = [];
    s.b.onQuota((x) => heard.push(x));
    s.b.receive({ type: 'quota', reqId: 1, ...QUOTA });
    s.b.receive({ type: 'quotaResult', reqId: 2, ok: true, counted: 'new' });
    expect(heard).toEqual([]);
  });
  it('saAuth 와 saColumn 은 30초에서 serverError 로 끝난다', async () => {
    const s = setup();
    const a = s.b.auth({ op: 'syncUp' });
    const c = s.b.column({ op: 'list', cursor: null });
    const st = s.b.authStatus();
    s.advance(10_000);
    expect(s.b.pendingCount()).toBe(3);
    s.advance(19_999);
    expect(s.b.pendingCount()).toBe(3);
    s.advance(1);
    expect(await a).toEqual({ ok: false, reason: 'serverError', detail: null });
    expect(await c).toMatchObject({ ok: false, reason: 'serverError', ranges: [], cached: null });
    expect(await st).toEqual({ ok: false, reason: 'serverError', detail: null });
    s.b.receive({ type: 'authResult', reqId: 1, ok: true, data: null });
    expect(s.b.pendingCount()).toBe(0);
  });
  it('login, applyAuthor 의 certificate, deleteAccount, saScan 의 capture 는 상한이 없다', async () => {
    const s = setup();
    const ps = [s.b.auth({ op: 'login', provider: 'apple' }), s.b.auth({ op: 'applyAuthor', step: 'certificate', penName: 'a' }), s.b.auth({ op: 'deleteAccount' }), s.b.scanCapture()];
    expect(s.timers.size).toBe(0);
    s.advance(60 * 60 * 1000);
    expect(s.b.pendingCount()).toBe(4);
    // 그 밖의 applyAuthor 단계와 ageConfirm 은 30초다.
    void s.b.auth({ op: 'applyAuthor', step: 'email', email: 'a@b.c' });
    void s.b.auth({ op: 'ageConfirm', over14: true });
    expect(s.timers.size).toBe(2);
    expect(ps).toHaveLength(4);
  });
});

describe('quotaResult', () => {
  it('거절 exhausted 는 secondsLeft 를, needsOnline 은 그 이름만 쓴다', async () => {
    const s = setup();
    const a = s.b.useGrading('r', 'e');
    s.b.receive({ type: 'quotaResult', reqId: 1, ok: false, reason: 'exhausted', secondsLeft: null });
    expect(await a).toEqual({ ok: false, reason: 'exhausted', secondsLeft: null });
    const b = s.b.useGrading('r', 'e');
    s.b.receive({ type: 'quotaResult', reqId: 2, ok: false, reason: 'needsOnline', secondsLeft: 5 });
    expect(await b).toEqual({ ok: false, reason: 'needsOnline' });
  });
  it('표에 없는 reason(규격 4 의 이름 포함)과 모양이 틀린 응답은 일반 거절이다', async () => {
    const s = setup();
    for (const [i, m] of [{ ok: false, reason: 'examLock', secondsLeft: 1 }, { ok: false, reason: 'adRequired' }, { ok: false, reason: 'zzz' }, { ok: false }, { ok: 'no' }, { ok: true, counted: 'maybe' }, { ok: true }].entries()) {
      const p = s.b.useGrading('r', 'e');
      s.b.receive({ type: 'quotaResult', reqId: i + 1, ...m });
      expect(await p, JSON.stringify(m)).toEqual({ ok: false, reason: 'refused' });
    }
  });
  it('useGrading 은 recordId 와 examId 를 보낸다', () => {
    const s = setup();
    void s.b.useGrading('rec-1', 'exam-1');
    expect(s.last()).toEqual({ name: 'saQuota', body: { op: 'useGrading', recordId: 'rec-1', examId: 'exam-1', reqId: 1 } });
  });
  it('요청 없이 오는 quota 알림(다시 채워짐)은 듣는 쪽에 가고, 틀린 것은 버린다', () => {
    const s = setup();
    const heard: unknown[] = [];
    const off = s.b.onQuota((q) => heard.push(q));
    s.b.receive({ type: 'quota', ...QUOTA });
    s.b.receive({ type: 'quota', grading: { left: 'x' } });
    expect(heard).toEqual([QUOTA]);
    expect(s.warns).toHaveLength(1);
    off();
    s.b.receive({ type: 'quota', ...QUOTA });
    expect(heard).toHaveLength(1);
  });
});

describe('auth', () => {
  const OK = { type: 'auth', state: 'loggedIn', provider: 'kakao', sync: 'on', consentVersion: 2, lastSyncMs: 1_700_000_000_000, syncFailed: false, author: 'approved', authorDisplay: { penName: '필명', examLine: '2027학년도 수능 수학 1등급', badge: '성적증명서 확인' }, suspension: null };
  it('올바른 알림을 받는다', () => {
    expect(parseAuth(OK)).toEqual({ ...AUTH_NONE, reqId: null, state: 'loggedIn', provider: 'kakao', sync: 'on', consentVersion: 2, lastSyncMs: 1_700_000_000_000, author: 'approved', authorDisplay: OK.authorDisplay });
  });
  it('객체가 아니거나 state 가 틀리면 state none 이다. 시작할 때는 경고도 남긴다', () => {
    for (const v of [null, 1, 'x', {}, { state: 'LoggedIn' }, { state: 2 }]) expect(parseAuth(v)).toEqual(AUTH_NONE);
    const s = setup();
    expect(s.b.readStartAuth({ state: 'zzz' })).toEqual(AUTH_NONE);
    expect(s.b.readStartAuth(OK).state).toBe('loggedIn');
    expect(s.warns).toHaveLength(1);
  });
  it('author 여섯 이름 밖의 값은 none 이고 authorDisplay 는 approved 와 suspended 일 때만 읽는다', () => {
    expect(parseAuth({ ...OK, author: 'admin' }).author).toBe('none');
    expect(parseAuth({ ...OK, author: 'reviewing' }).authorDisplay).toBeNull();
    expect(parseAuth({ ...OK, author: 'approved', authorDisplay: { penName: 1 } }).authorDisplay).toBeNull();
    for (const a of ['none', 'emailVerified', 'reviewing', 'approved', 'rejected']) expect(parseAuth({ ...OK, author: a }).author).toBe(a);
  });
  it('suspension 이 null 인데 author 가 suspended 면 정지로 읽고 사유 etc, 끝나는 날 없음으로 둔다', () => {
    const a = parseAuth({ ...OK, author: 'suspended', suspension: null });
    expect(a.author).toBe('suspended');
    expect(a.suspension).toEqual({ reason: 'etc', endsAt: null });
    expect(parseAuth({ ...OK, author: 'suspended', suspension: { reason: 'abuse', endsAt: '2027-03-10' } }).suspension).toEqual({ reason: 'abuse', endsAt: '2027-03-10' });
    expect(parseAuth({ ...OK, author: 'suspended', suspension: { reason: 'zzz', endsAt: '2027-13-01' } }).suspension).toEqual({ reason: 'etc', endsAt: null });
    // suspended 가 아니면 suspension 이 있어도 읽지 않는다.
    expect(parseAuth({ ...OK, suspension: { reason: 'abuse', endsAt: null } }).suspension).toBeNull();
  });
  it('ended 가 있는 알림은 state none 이어도 ended 를 읽는다', () => {
    const a = parseAuth({ type: 'auth', state: 'none', ended: 'accountGone', author: 'approved', provider: 'apple' });
    expect(a).toEqual({ ...AUTH_NONE, ended: 'accountGone' });
    expect(parseAuth({ ...OK, ended: 'x' }).ended).toBeNull();
  });
  it('로그인 안 했으면 필자는 늘 none 이다', () => {
    expect(parseAuth({ ...OK, state: 'none' }).author).toBe('none');
  });
  it('auth 알림은 듣는 쪽에 가고, status 의 응답은 reqId 로 짝지어진다', async () => {
    const s = setup();
    const heard: string[] = [];
    s.b.onAuth((a) => heard.push(a.state));
    const p = s.b.authStatus();
    expect(s.last()).toEqual({ name: 'saAuth', body: { op: 'status', reqId: 1 } });
    s.b.receive({ ...OK, reqId: 1 });
    expect((await p).ok).toBe(true);
    s.b.receive({ ...OK, state: 'none', ended: 'accountGone' });
    expect(heard).toEqual(['loggedIn', 'none']);
  });
});

describe('authResult', () => {
  it('거절은 reason 다섯과 detail 로, 모르는 값은 기본으로 떨어진다', async () => {
    const s = setup();
    const send = async (m: Record<string, unknown>) => {
      const p = s.b.auth({ op: 'syncUp' });
      s.b.receive({ type: 'authResult', reqId: s.sent.length, ...m });
      return p;
    };
    expect(await send({ ok: false, reason: 'rejected', detail: 'under14', data: null })).toEqual({ ok: false, reason: 'rejected', detail: 'under14' });
    expect(await send({ ok: false, reason: 'cancelled', detail: null })).toEqual({ ok: false, reason: 'cancelled', detail: null });
    expect(await send({ ok: false, reason: 'weird', detail: 'zzz' })).toEqual({ ok: false, reason: 'serverError', detail: null });
    expect(await send({ ok: 'x' })).toEqual({ ok: false, reason: 'serverError', detail: null });
    expect(await send({ ok: true, data: null })).toEqual({ ok: true, data: { op: 'none' } });
  });
  it('syncDown 의 received 가 0 이상의 정수가 아니면 0 이 아니라 모름(null)이다', async () => {
    const s = setup();
    const cases: [unknown, number | null][] = [[0, 0], [3, 3], [-1, null], [1.5, null], ['2', null], [undefined, null], [null, null]];
    for (const [i, [received, want]] of cases.entries()) {
      const p = s.b.auth({ op: 'syncDown' });
      s.b.receive({ type: 'authResult', reqId: i + 1, ok: true, reason: null, detail: null, data: received === undefined ? {} : { received } });
      expect(await p).toEqual({ ok: true, data: { op: 'syncDown', received: want } });
    }
    const q = s.b.auth({ op: 'syncDown' });
    s.b.receive({ type: 'authResult', reqId: cases.length + 1, ok: true, data: null });
    expect(await q).toEqual({ ok: true, data: { op: 'syncDown', received: null } });
  });
  it('applyAuthor status: reopensOn 이 YYYY-MM-DD 모양이 아니면 null, intakeOpen 이 참이면 null, rejectReason 의 모르는 이름은 null', async () => {
    expect(parseApplyStatus({ intakeOpen: false, reopensOn: '2027-03-17', rejectReason: 'tooOld' })).toEqual({ intakeOpen: false, reopensOn: '2027-03-17', rejectReason: 'tooOld' });
    for (const r of ['2027-3-17', '2027/03/17', '2027-02-30', 20270317, null, undefined]) expect(parseApplyStatus({ intakeOpen: false, reopensOn: r, rejectReason: null })?.reopensOn).toBeNull();
    expect(parseApplyStatus({ intakeOpen: true, reopensOn: '2027-03-17', rejectReason: null })?.reopensOn).toBeNull();
    expect(parseApplyStatus({ intakeOpen: false, reopensOn: null, rejectReason: 'other' })?.rejectReason).toBeNull();
    expect(parseApplyStatus({ intakeOpen: false, reopensOn: null, rejectReason: 'etc' })?.rejectReason).toBe('etc');
    expect(parseApplyStatus({ intakeOpen: 'no' })).toBeNull();
    const s = setup();
    const p = s.b.auth({ op: 'applyAuthor', step: 'status' });
    expect(s.last().body).toEqual({ op: 'applyAuthor', step: 'status', reqId: 1 });
    s.b.receive({ type: 'authResult', reqId: 1, ok: true, data: { intakeOpen: false, reopensOn: 'soon', rejectReason: null } });
    expect(await p).toEqual({ ok: true, data: { op: 'applyAuthor', status: { intakeOpen: false, reopensOn: null, rejectReason: null } } });
  });
  it('login 의 needAge 가 참거짓이 아니면 serverError, logout 의 removeIds 는 글자만 남긴다', async () => {
    const s = setup();
    const a = s.b.auth({ op: 'login', provider: 'kakao' });
    s.b.receive({ type: 'authResult', reqId: 1, ok: true, data: { needAge: true } });
    expect(await a).toEqual({ ok: true, data: { op: 'login', needAge: true } });
    const b = s.b.auth({ op: 'login', provider: 'apple' });
    s.b.receive({ type: 'authResult', reqId: 2, ok: true, data: { needAge: 1 } });
    expect(await b).toMatchObject({ ok: false, reason: 'serverError' });
    const c = s.b.auth({ op: 'logout' });
    s.b.receive({ type: 'authResult', reqId: 3, ok: true, data: { removeIds: ['a', 2, 'b'] } });
    expect(await c).toEqual({ ok: true, data: { op: 'logout', removeIds: ['a', 'b'] } });
  });
  it('syncRecords 는 모양이 맞을 때만 듣는 쪽에 간다', () => {
    expect(parseSyncRecords({ type: 'syncRecords', sessions: [{ id: 'a' }, 3], deletedIds: ['x', 1] })).toEqual({ sessions: [{ id: 'a' }], deletedIds: ['x'] });
    expect(parseSyncRecords({ sessions: 1, deletedIds: [] })).toBeNull();
    expect(parseSyncRecords({ sessions: [] })).toBeNull();
    const s = setup();
    const heard: unknown[] = [];
    s.b.onSyncRecords((r) => heard.push(r));
    s.b.receive({ type: 'syncRecords', sessions: [{ id: 'a' }], deletedIds: [] });
    s.b.receive({ type: 'syncRecords', sessions: 'x', deletedIds: [] });
    expect(heard).toHaveLength(1);
  });
});

describe('칼럼', () => {
  const lens = { title: 10, body: 100 };
  it('ranges 가 비었거나 위치가 글 길이를 넘거나 모양이 틀리면 버린다', () => {
    expect(parseRanges([{ field: 'body', start: 0, end: 5, kind: 'phone' }, { field: 'title', start: 2, end: 10, kind: 'word' }], lens)).toHaveLength(2);
    expect(parseRanges([], lens)).toEqual([]);
    expect(parseRanges(undefined, lens)).toEqual([]);
    expect(parseRanges([{ field: 'title', start: 0, end: 11, kind: 'word' }], lens)).toEqual([]);
    expect(parseRanges([{ field: 'body', start: 5, end: 5, kind: 'url' }], lens)).toEqual([]);
    expect(parseRanges([{ field: 'body', start: -1, end: 5, kind: 'url' }], lens)).toEqual([]);
    expect(parseRanges([{ field: 'body', start: 0, end: 5, kind: 'other' }], lens)).toEqual([]);
    expect(parseRanges([{ field: 'foot', start: 0, end: 5, kind: 'url' }], lens)).toEqual([]);
    // 한 줄이라도 틀리면 전부 버린다.
    expect(parseRanges([{ field: 'body', start: 0, end: 5, kind: 'url' }, { field: 'body', start: 90, end: 101, kind: 'url' }], lens)).toEqual([]);
  });
  it('write 의 거절은 보낸 글 길이를 기준으로 ranges 를 거른다', async () => {
    const s = setup();
    const p = s.b.column({ op: 'write', title: '제목', body: '0123456789' });
    s.b.receive({ type: 'column', reqId: 1, ok: false, reason: 'rejected', detail: 'contactBlocked', data: { ranges: [{ field: 'body', start: 0, end: 10, kind: 'phone' }] } });
    expect(await p).toMatchObject({ ok: false, reason: 'rejected', detail: 'contactBlocked', ranges: [{ field: 'body', start: 0, end: 10, kind: 'phone' }] });
    const q = s.b.column({ op: 'edit', id: 'c1', title: '제목', body: '0123456789' });
    s.b.receive({ type: 'column', reqId: 2, ok: false, reason: 'rejected', detail: 'wordBlocked', data: { ranges: [{ field: 'body', start: 0, end: 11, kind: 'word' }] } });
    expect(await q).toMatchObject({ detail: 'wordBlocked', ranges: [] });
    const r = s.b.column({ op: 'write', title: 'a', body: 'b' });
    s.b.receive({ type: 'column', reqId: 3, ok: false, reason: 'rejected', detail: 'length', data: { field: 'title' } });
    expect(await r).toMatchObject({ detail: 'length', lengthField: 'title', ranges: [] });
  });
  it('오프라인 list: data 가 객체면 받아 둔 첫 쪽, null 이면 없음', async () => {
    const s = setup();
    const item = { id: 'c1', title: 't', firstLine: 'f', publishedOn: '2027-02-01', author: { authorKey: 'k', penName: 'p', examLine: 'e', badge: '성적증명서 확인' } };
    const a = s.b.column({ op: 'list', cursor: null });
    s.b.receive({ type: 'column', reqId: 1, ok: false, reason: 'offline', detail: null, data: { items: [item, { id: 1 }], nextCursor: null, cachedOn: '2027-02-02' } });
    expect(await a).toMatchObject({ ok: false, reason: 'offline', cached: { items: [item], cachedOn: '2027-02-02' } });
    const b = s.b.column({ op: 'list', cursor: null });
    s.b.receive({ type: 'column', reqId: 2, ok: false, reason: 'offline', detail: null, data: null });
    expect(await b).toMatchObject({ reason: 'offline', cached: null });
    const c = s.b.column({ op: 'list', cursor: null });
    s.b.receive({ type: 'column', reqId: 3, ok: false, reason: 'offline', detail: null, data: { items: [], cachedOn: '어제' } });
    expect(await c).toMatchObject({ cached: { items: [], cachedOn: null } });
  });
  it('list 의 성공 응답은 날짜 칸이 틀리면 null 로, nextCursor 는 200자 이하 글자만 받는다', async () => {
    const s = setup();
    const p = s.b.column({ op: 'list', cursor: 'abc' });
    expect(s.last().body).toEqual({ op: 'list', cursor: 'abc', reqId: 1 });
    s.b.receive({ type: 'column', reqId: 1, ok: true, reason: null, detail: null, data: { items: [{ id: 'c', title: 't', firstLine: 'f', publishedOn: '2027-2-1', author: null }], nextCursor: 'x'.repeat(201) } });
    expect(await p).toEqual({ ok: true, data: { op: 'list', items: [{ id: 'c', title: 't', firstLine: 'f', publishedOn: null, author: null }], nextCursor: null } });
  });
  it('mine 의 updatedOn 과 모르는 state 를 다룬다', async () => {
    const s = setup();
    const p = s.b.column({ op: 'mine' });
    s.b.receive({ type: 'column', reqId: 1, ok: true, data: { items: [{ id: 'a', title: 't', body: 'b', state: 'published', rejectReason: null, updatedOn: '2027-02-03' }, { id: 'b', title: 't', body: 'b', state: 'zzz', rejectReason: 'quotedItem', updatedOn: 'x' }] } });
    expect(await p).toEqual({ ok: true, data: { op: 'mine', items: [{ id: 'a', title: 't', body: 'b', state: 'published', rejectReason: null, updatedOn: '2027-02-03' }, { id: 'b', title: 't', body: 'b', state: null, rejectReason: 'quotedItem', updatedOn: null }] } });
  });
});

describe('하단 배너', () => {
  it('show 와 hide 는 reqId 없이 보내고 응답을 기다리지 않는다', () => {
    const s = setup();
    expect(s.b.bannerShow()).toBe(true);
    expect(s.b.bannerHide()).toBe(true);
    expect(s.sent).toEqual([{ name: 'saBanner', body: { op: 'show' } }, { name: 'saBanner', body: { op: 'hide' } }]);
    expect(s.b.pendingCount()).toBe(0);
    expect(s.timers.size).toBe(0);
  });
  it('banner 알림의 filled 가 참거짓이 아니면 버리고, 첫 알림 전의 값은 거짓이다', () => {
    const s = setup();
    const heard: boolean[] = [];
    s.b.onBanner((f) => heard.push(f));
    expect(s.b.bannerFilled()).toBe(false);
    for (const v of [1, 'true', null, undefined, {}]) s.b.receive({ type: 'banner', filled: v });
    expect(s.b.bannerFilled()).toBe(false);
    s.b.receive({ type: 'banner', filled: true });
    s.b.receive({ type: 'banner', filled: true });
    expect(s.b.bannerFilled()).toBe(true);
    s.b.receive({ type: 'banner', filled: false });
    expect(s.b.bannerFilled()).toBe(false);
    expect(heard).toEqual([true, false]);
  });
  it('hide 를 보내도 filled 는 바뀌지 않는다', () => {
    const s = setup();
    s.b.receive({ type: 'banner', filled: true });
    s.b.bannerHide();
    expect(s.b.bannerFilled()).toBe(true);
  });
});

describe('바깥 연결', () => {
  it('policy, appSettings 는 op 와 reqId 만, mail 은 kind 만 보낸다(주소, 제목, 시험 칸은 없다)', () => {
    const s = setup();
    void s.b.openPolicy();
    void s.b.openAppSettings();
    void s.b.openMail('contact');
    void s.b.openMail('adReport');
    void s.b.openMail('suspensionQuestion');
    expect(s.sent.map((m) => m.name)).toEqual(['saOpen', 'saOpen', 'saOpen', 'saOpen', 'saOpen']);
    expect(s.sent.map((m) => Object.keys(m.body).sort())).toEqual([['op', 'reqId'], ['op', 'reqId'], ['kind', 'op', 'reqId'], ['kind', 'op', 'reqId'], ['kind', 'op', 'reqId']]);
    for (const m of s.sent) for (const bad of ['url', 'href', 'to', 'subject', 'title', 'body', 'examId', 'no']) expect(m.body).not.toHaveProperty(bad);
  });
  it('kind "solutionError" 와 모르는 kind 는 보내지 않고 거절로 끝낸다', async () => {
    const s = setup();
    expect(await s.b.openMail('solutionError' as never)).toEqual({ ok: false, reason: 'unavailable' });
    expect(await s.b.openMail('zzz' as never)).toEqual({ ok: false, reason: 'unavailable' });
    expect(s.sent).toEqual([]);
  });
  it('ok 거짓, 모르는 reason, 참거짓이 아닌 ok, 10초 응답 없음은 같은 결과로 끝난다', async () => {
    const s = setup();
    const want = { ok: false, reason: 'unavailable' };
    const msgs = [{ ok: false, reason: 'unavailable' }, { ok: false, reason: 'zzz' }, { ok: 'yes' }, {}];
    for (const [i, m] of msgs.entries()) {
      const p = s.b.openPolicy();
      s.b.receive({ type: 'openResult', reqId: i + 1, ...m });
      expect(await p).toEqual(want);
    }
    const t = s.b.openMail('contact');
    s.advance(10_000);
    expect(await t).toEqual(want);
    const ok = s.b.openAppSettings();
    s.b.receive({ type: 'openResult', reqId: s.sent.length, ok: true, reason: null });
    expect(await ok).toEqual({ ok: true });
  });
});

describe('성적표 촬영', () => {
  it('status 는 camera 다섯 값을 받고, 그 밖의 값과 틀린 모양과 10초 응답 없음은 unavailable 이다', async () => {
    const s = setup();
    for (const [i, cam] of ['notDetermined', 'authorized', 'denied', 'restricted', 'unavailable'].entries()) {
      const p = s.b.scanStatus();
      s.b.receive({ type: 'scanResult', reqId: i + 1, ok: true, reason: null, data: { camera: cam } });
      expect(await p).toBe(cam);
    }
    const bad: unknown[] = [{ ok: true, data: { camera: 'granted' } }, { ok: true, data: null }, { ok: true }, { ok: false, reason: 'error', data: null }, { ok: true, data: { camera: 3 } }];
    for (const [i, m] of bad.entries()) {
      const p = s.b.scanStatus();
      s.b.receive({ type: 'scanResult', reqId: 6 + i, ...(m as object) });
      expect(await p).toBe('unavailable');
    }
    const t = s.b.scanStatus();
    s.advance(10_000);
    expect(await t).toBe('unavailable');
  });
  it('capture 는 ok 참에서 mathGrade 가 1에서 9까지의 정수일 때만 받고 아니면 error 다. data 의 모르는 칸은 읽지 않는다', async () => {
    const s = setup();
    const run = async (m: object) => {
      const p = s.b.scanCapture();
      s.b.receive({ type: 'scanResult', reqId: s.sent.filter((x) => x.name === 'saScan').length, ...m });
      return p;
    };
    expect(await run({ ok: true, reason: null, data: { mathGrade: 1 } })).toEqual({ ok: true, mathGrade: 1 });
    expect(await run({ ok: true, reason: null, data: { mathGrade: 9, name: '홍길동', exam: '모의' } })).toEqual({ ok: true, mathGrade: 9 });
    for (const g of [0, 10, 3.5, '3', null, undefined, -1, NaN]) expect(await run({ ok: true, data: { mathGrade: g } }), String(g)).toEqual({ ok: false, reason: 'error' });
    expect(await run({ ok: true, data: null })).toEqual({ ok: false, reason: 'error' });
  });
  it('capture 의 거절 일곱은 그대로, 표에 없는 reason 은 error 다', async () => {
    const s = setup();
    let n = 0;
    for (const r of ['cancelled', 'declined', 'denied', 'restricted', 'unavailable', 'notFound', 'error']) {
      const p = s.b.scanCapture();
      s.b.receive({ type: 'scanResult', reqId: ++n, ok: false, reason: r, data: null });
      expect(await p).toEqual({ ok: false, reason: r });
    }
    for (const r of ['zzz', 7, null, undefined, 'other']) {
      const p = s.b.scanCapture();
      s.b.receive({ type: 'scanResult', reqId: ++n, ok: false, reason: r, data: null });
      expect(await p).toEqual({ ok: false, reason: 'error' });
    }
  });
  it('capture 는 시간 상한이 없고, 보내기 전에 saBanner hide 를 보낸다', () => {
    const s = setup();
    void s.b.scanCapture();
    expect(s.sent.map((m) => [m.name, m.body.op])).toEqual([['saBanner', 'hide'], ['saScan', 'capture']]);
    expect(s.timers.size).toBe(0);
    s.advance(24 * 60 * 60 * 1000);
    expect(s.b.pendingCount()).toBe(1);
  });
  it('saScan 은 saQuota 를 보내지 않는다', async () => {
    const s = setup();
    void s.b.scanStatus();
    void s.b.scanCapture();
    s.b.receive({ type: 'scanResult', reqId: 1, ok: true, data: { camera: 'authorized' } });
    s.b.receive({ type: 'scanResult', reqId: 2, ok: true, data: { mathGrade: 2 } });
    await flush();
    expect(s.sent.some((m) => m.name === 'saQuota')).toBe(false);
  });
});

describe('규격 2 이하와 브라우저', () => {
  it('문이 닫혀 있으면 층이 만들어지지 않아 보내는 길이 없다', () => {
    for (const no of [null, 1, 2]) {
      const s = setup(no);
      expect(s.bridge).toBeNull();
      expect(s.sent).toEqual([]);
      expect(s.timers.size).toBe(0);
    }
  });
  it('이 층이 아는 type 이 아닌 메시지는 쓰지 않는다', () => {
    const s = setup();
    for (const m of [null, 3, 'x', [], {}, { type: 'remote', remote: null }, { type: 'quotaOpened', reqId: 1, items: [] }, { type: 'adResult', reqId: 1, ok: true }]) expect(s.b.receive(m)).toBe(false);
    expect(s.b.pendingCount()).toBe(0);
  });
});

describe('날짜 글자', () => {
  it('실제로 있는 YYYY-MM-DD 만 받는다', () => {
    for (const v of ['2027-02-16', '2028-02-29']) expect(isDay(v)).toBe(true);
    for (const v of ['2027-02-29', '2027-13-01', '2027-2-1', '20270216', '', null, 5]) expect(isDay(v)).toBe(false);
  });
});
