import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from '@playwright/test';
import { ROOT } from './helpers';

// 앱용 묶음을 가짜 다리와 함께 여는 도구(e2e/app.spec.ts, e2e/appRemote.spec.ts, e2e/webkit.spec.ts).
// 껍데기처럼 문서가 시작될 때 window.__SA_APP__ 와 window.webkit.messageHandlers 를 넣는다(docs/앱_다리_규격.md).
// 다리 규격 2 이상(bridge 가 2 이상의 숫자)이면 껍데기처럼 saRemote 도 받고, 시험 자료(remote)를 넘겨줄 수 있다(같은 문서 7장).
// 다리 규격 3 이상(bridge 가 3 이상의 숫자)이면 saQuota, saBanner, saOpen, saScan, saAuth, saColumn 도 받는다(같은 문서 8장).
// 규격 3 의 답하는 방식은 setB3Reply 로 정한다(허용, 거절마다, 답하지 않음, 늦게 답함). 요청 없이 오는 알림은 sendQuota, sendAuth, sendBanner 로 보낸다.
// 웹이 규격 3 을 아직 받지 않으므로(BRIDGE_MAX 2) 이 방식을 쓰는 화면 테스트는 아직 없다. 화면을 잇는 지시서의 준비물이다.

export type Bundle = 'app-test' | 'app-release';
export const BUNDLES: readonly Bundle[] = ['app-test', 'app-release'];
export const bundlePath = (b: Bundle) => resolve(ROOT, 'ios/ScoreAnatomy/Web', b, 'index.html');
export const bundleUrl = (b: Bundle) => pathToFileURL(bundlePath(b)).href;

/** saCopy 에 답하는 방식: ok(성공), fail(실패), silent(답하지 않음). 열린 뒤에는 window.__copyMode 로 바꾼다. */
export type CopyMode = 'ok' | 'fail' | 'silent';

/**
 * saRemote({ op: 'refresh' })에 답하는 방식(다리 규격 2 이상). 열린 뒤에는 window.__remoteMode 로 바꾼다(setRemoteMode).
 * - same: 껍데기가 가진 자료를 seq 그대로 remote 로 보낸다(새 자료가 없을 때. 가진 자료가 없으면 remote 가 null 이다).
 * - new: 새 자료(window.__remoteNext, setRemoteNext)를 받아들인 것으로 하고 그 자료를 remote 로 보낸다.
 * - failed: remoteFailed 를 보낸다.
 * - silent: 답하지 않는다(응답 없음).
 */
export type RemoteMode = 'same' | 'new' | 'failed' | 'silent';

/**
 * 규격 3 껍데기가 한 요청에 답하는 방식. 답의 내용은 reply 가 정한다(없으면 허용하는 기본 답).
 * - answer: 곧 답한다(reply 가 있으면 그 내용, 없으면 허용). 요청의 reqId 는 자동으로 붙는다.
 * - silent: 답하지 않는다(응답 없음).
 * - late: lateMs(기본 31000)가 지난 뒤에 답한다(웹이 10초나 30초 만에 포기한 뒤에 도착).
 * reply 는 그대로 웹에 가는 메시지다. type 을 빼면 요청에 맞는 type 이 붙는다(saQuota status 는 quota, useGrading 은 quotaResult,
 * saOpen 은 openResult, saScan 은 scanResult, saAuth 는 authResult(op status 만 auth), saColumn 은 column).
 */
export interface B3Reply {
  mode?: 'answer' | 'silent' | 'late';
  reply?: Record<string, unknown>;
  lateMs?: number;
}
/** 답하는 방식의 이름: "saQuota:useGrading" 처럼 이름과 op 를 붙이거나(먼저 찾음), "saQuota" 처럼 이름만 쓴다. saBanner 는 답이 없다. */
export type B3Key = string;

export interface BridgeOptions {
  /** __SA_APP__.store. 글자나 null, 또는 껍데기가 잘못 넣은 값(객체, 숫자 등). */
  store?: unknown;
  fontScale?: number;
  /** __SA_APP__.bridge(다리 규격 번호). 2 이상의 숫자면 다리에 saRemote 도 넣는다. */
  bridge?: unknown;
  copy?: CopyMode;
  /** __SA_APP__ 를 넣는 방식: object(규격대로), string(글자로 잘못 넣음), none(넣지 않음). */
  app?: 'object' | 'string' | 'none';
  /** 다리(messageHandlers)를 넣을지. app 이 none 이고 이것도 false 면 브라우저에서 연 것과 같다. */
  handlers?: boolean;
  /**
   * __SA_APP__.remote(껍데기가 넘겨주는 시험 자료). 주지 않으면 칸을 넣지 않는다. null 이나 틀린 모양도 준 그대로 넣는다.
   * 이 값이 껍데기가 처음 가진 자료가 된다(remoteMode 의 same 이 보내는 자료).
   */
  remote?: unknown;
  /** saRemote 에 답하는 방식. 기본은 same. */
  remoteMode?: RemoteMode;
  /** remoteMode 가 new 일 때 보낼 새 자료. 기본은 null. */
  remoteNext?: unknown;
  /** 규격 3 껍데기의 답하는 방식. 키는 B3Key. bridge 가 3 이상일 때만 쓴다. 열린 뒤에는 setB3Reply 로 바꾼다. */
  b3?: Record<B3Key, B3Reply>;
  /** __SA_APP__.quota 와 __SA_APP__.auth(규격 3). 주지 않으면 칸을 넣지 않는다. 틀린 모양도 준 그대로 넣는다. */
  quota?: unknown;
  auth?: unknown;
}

export type LogEntry = [string, unknown];

/** 묶음 파일 자신 말고 읽으려 한 주소(옆 파일도 밖으로 센다). */
const otherRequests = new WeakMap<Page, string[]>();

/** 가짜 다리를 넣고 묶음을 연다. 다리로 온 메시지는 window.__bridgeLog 에 쌓인다. */
export async function openBundle(page: Page, bundle: Bundle, opts: BridgeOptions = {}, hash = '/'): Promise<void> {
  const own = bundleUrl(bundle);
  if (!otherRequests.has(page)) {
    const list: string[] = [];
    otherRequests.set(page, list);
    page.on('request', (r) => {
      const u = r.url();
      const base = u.split('#')[0]!.split('?')[0]!;
      if (!u.startsWith('data:') && !u.startsWith('blob:') && !base.endsWith('/ios/ScoreAnatomy/Web/app-test/index.html') && !base.endsWith('/ios/ScoreAnatomy/Web/app-release/index.html')) list.push(u);
    });
  }
  await page.addInitScript(
    ({ store, fontScale, bridge, copy, app, handlers, hasRemote, remote, remoteMode, remoteNext, b3, hasQuota, quota, hasAuth, auth }) => {
      const log: [string, unknown][] = [];
      const w = window as unknown as Record<string, unknown>;
      w.__bridgeLog = log;
      w.__copyMode = copy;
      // 껍데기가 가진 시험 자료와 saRemote 에 답하는 방식(다리 규격 2 이상).
      w.__remoteCurrent = hasRemote ? remote : null;
      w.__remoteMode = remoteMode;
      w.__remoteNext = remoteNext;
      // 규격 3: 답하는 방식(B3Reply)과 껍데기가 가진 횟수 상태.
      w.__b3Replies = b3;
      w.__b3Quota = {
        rights: { features: [], pending: false, endsAt: null },
        grading: { left: 3, refillSeconds: null, needsOnline: false },
      };
      const b3Default = (name: string, body: Record<string, unknown>): Record<string, unknown> | null => {
        const op = body.op;
        if (name === 'saQuota') return op === 'status' ? { type: 'quota', ...(w.__b3Quota as object) } : { type: 'quotaResult', ok: true, reason: null, counted: 'new' };
        if (name === 'saOpen') return { type: 'openResult', ok: true, reason: null };
        if (name === 'saScan') return { type: 'scanResult', ok: true, reason: null, data: op === 'status' ? { camera: 'authorized' } : { mathGrade: 3 } };
        if (name === 'saAuth') {
          if (op === 'status') return { type: 'auth', state: 'none' };
          let data: unknown = null;
          if (op === 'login') data = { needAge: false };
          else if (op === 'logout') data = { removeIds: [] };
          else if (op === 'migrate') data = { moved: 0, failed: [] };
          else if (op === 'syncDown') data = { received: 0 };
          else if (op === 'applyAuthor' && body.step === 'status') data = { intakeOpen: true, reopensOn: null, rejectReason: null };
          return { type: 'authResult', ok: true, reason: null, detail: null, data };
        }
        if (name === 'saColumn') {
          let data: unknown = null;
          if (op === 'list') data = { items: [], nextCursor: null };
          else if (op === 'mine') data = { items: [] };
          else if (op === 'write' || op === 'edit') data = { id: 'c1', state: 'reviewing' };
          return { type: 'column', ok: true, reason: null, detail: null, data };
        }
        return null;
      };
      const b3Answer = (name: string, body: Record<string, unknown>) => {
        const table = (w.__b3Replies ?? {}) as Record<string, { mode?: string; reply?: Record<string, unknown>; lateMs?: number } | undefined>;
        const cfg = table[`${name}:${String(body.op)}`] ?? table[name] ?? {};
        if (cfg.mode === 'silent') return;
        const base = b3Default(name, body);
        const msg = { ...(base ?? {}), ...(cfg.reply ?? {}), reqId: body.reqId };
        const send = () => (w.__saFromApp as ((m: unknown) => void) | undefined)?.(msg);
        setTimeout(send, cfg.mode === 'late' ? (cfg.lateMs ?? 31_000) : 10);
      };
      const toWeb = (m: unknown) => setTimeout(() => (w.__saFromApp as ((m: unknown) => void) | undefined)?.(m), 10);
      const handler = (name: string) => ({
        postMessage: (body: unknown) => {
          log.push([name, body]);
          if (name === 'saCopy' && w.__copyMode !== 'silent') {
            const ok = w.__copyMode === 'ok';
            toWeb({ type: 'copied', ok });
          }
          if (name === 'saRemote') {
            // 껍데기는 새로 확인 하나에 remote 나 remoteFailed 를 하나 보낸다(docs/앱_다리_규격.md 7-3). silent 면 답하지 않는다.
            if (w.__remoteMode === 'same') toWeb({ type: 'remote', remote: w.__remoteCurrent });
            else if (w.__remoteMode === 'new') {
              w.__remoteCurrent = w.__remoteNext;
              toWeb({ type: 'remote', remote: w.__remoteCurrent });
            } else if (w.__remoteMode === 'failed') toWeb({ type: 'remoteFailed' });
          }
          // 규격 3: saBanner 는 답이 없다. 나머지는 b3Replies 가 정한 대로 답한다(같은 reqId 로).
          if (['saQuota', 'saOpen', 'saScan', 'saAuth', 'saColumn'].includes(name)) b3Answer(name, body as Record<string, unknown>);
        },
      });
      // saRemote 는 다리 규격 2 이상의 껍데기에만 있다.
      const remoteBridge = typeof bridge === 'number' && bridge >= 2;
      // 규격 3 의 saQuota, saBanner, saOpen, saScan, saAuth, saColumn 은 다리 규격 3 이상의 껍데기에만 있다.
      const b3Bridge = typeof bridge === 'number' && bridge >= 3;
      const names = ['saStore', 'saHaptic', 'saCopy', ...(remoteBridge ? ['saRemote'] : []), ...(b3Bridge ? ['saQuota', 'saBanner', 'saOpen', 'saScan', 'saAuth', 'saColumn'] : [])];
      if (handlers) w.webkit = { messageHandlers: Object.fromEntries(names.map((n) => [n, handler(n)])) };
      const value: Record<string, unknown> = { platform: 'ios', bridge, appVersion: '0.2.0', store, fontScale };
      if (hasRemote) value.remote = remote;
      if (b3Bridge && hasQuota) value.quota = quota;
      if (b3Bridge && hasAuth) value.auth = auth;
      if (app === 'object') w.__SA_APP__ = value;
      else if (app === 'string') w.__SA_APP__ = JSON.stringify(value);
    },
    {
      store: opts.store === undefined ? null : opts.store,
      fontScale: opts.fontScale ?? 1,
      bridge: opts.bridge === undefined ? 1 : opts.bridge,
      copy: opts.copy ?? 'ok',
      app: opts.app ?? 'object',
      handlers: opts.handlers ?? true,
      hasRemote: opts.remote !== undefined,
      remote: opts.remote === undefined ? null : opts.remote,
      remoteMode: opts.remoteMode ?? 'same',
      remoteNext: opts.remoteNext === undefined ? null : opts.remoteNext,
      b3: opts.b3 ?? {},
      hasQuota: opts.quota !== undefined,
      quota: opts.quota === undefined ? null : opts.quota,
      hasAuth: opts.auth !== undefined,
      auth: opts.auth === undefined ? null : opts.auth,
    },
  );
  await page.goto(`${own}#${hash}`);
  await page.locator('.app').first().waitFor();
}

/** 묶음 파일 자신 말고 읽으려 한 주소. */
export const otherRequestsOf = (page: Page): string[] => (otherRequests.get(page) ?? []).slice();

export const bridgeLog = (page: Page): Promise<LogEntry[]> =>
  page.evaluate(() => ((window as unknown as { __bridgeLog?: [string, unknown][] }).__bridgeLog ?? []).slice());

export const storeMessages = async (page: Page) =>
  (await bridgeLog(page)).filter(([n]) => n === 'saStore').map(([, b]) => b as { op: string; json?: string });

export const hapticCount = async (page: Page) => (await bridgeLog(page)).filter(([n, b]) => n === 'saHaptic' && b === 'key').length;

/** 껍데기가 웹에 알리는 것처럼 window.__saFromApp 를 부른다. */
export const sendFromApp = (page: Page, msg: unknown) =>
  page.evaluate((m) => (window as unknown as { __saFromApp: (x: unknown) => void }).__saFromApp(m), msg);

export const setCopyMode = (page: Page, mode: CopyMode) =>
  page.evaluate((m) => {
    (window as unknown as { __copyMode: string }).__copyMode = m;
  }, mode);

/** 마지막으로 saStore 의 save 로 보낸 기록 글자. 보낸 적이 없으면 null. */
export const lastSavedJson = async (page: Page): Promise<string | null> => {
  const saves = (await storeMessages(page)).filter((m) => m.op === 'save');
  return saves.length > 0 ? (saves[saves.length - 1]!.json ?? null) : null;
};

/** 웹이 saRemote 로 보낸 것(다리 규격 2 이상의 껍데기에만 받는 곳이 있다). */
export const remoteRequests = async (page: Page): Promise<unknown[]> =>
  (await bridgeLog(page)).filter(([n]) => n === 'saRemote').map(([, b]) => b);

/**
 * 껍데기가 새 시험 자료를 받아들여 웹에 알린다({ type: 'remote', remote }). 그 자료가 껍데기가 가진 자료가 된다
 * (새로 확인에 same 으로 답할 때 보내는 자료).
 */
export const sendRemote = (page: Page, remote: unknown) =>
  page.evaluate((r) => {
    const w = window as unknown as { __remoteCurrent: unknown; __saFromApp: (m: unknown) => void };
    w.__remoteCurrent = r;
    w.__saFromApp({ type: 'remote', remote: r });
  }, remote);

/** 껍데기가 새 시험 자료를 받지 못했다고 알린다({ type: 'remoteFailed' }). */
export const sendRemoteFailed = (page: Page) => sendFromApp(page, { type: 'remoteFailed' });

/** saRemote 에 답하는 방식을 바꾼다. */
export const setRemoteMode = (page: Page, mode: RemoteMode) =>
  page.evaluate((m) => {
    (window as unknown as { __remoteMode: string }).__remoteMode = m;
  }, mode);

/** remoteMode 가 new 일 때 보낼 새 자료를 정한다. */
export const setRemoteNext = (page: Page, remote: unknown) =>
  page.evaluate((r) => {
    (window as unknown as { __remoteNext: unknown }).__remoteNext = r;
  }, remote);

/** 규격 3 껍데기가 한 요청에 답하는 방식을 바꾼다(B3Key 하나). */
export const setB3Reply = (page: Page, key: B3Key, cfg: B3Reply) =>
  page.evaluate(
    ({ k, c }) => {
      const w = window as unknown as { __b3Replies: Record<string, unknown> };
      w.__b3Replies[k] = c;
    },
    { k: key, c: cfg },
  );

/** 웹이 규격 3 의 한 핸들러(saQuota 등)로 보낸 것. */
export const b3Requests = async (page: Page, name: string): Promise<Record<string, unknown>[]> =>
  (await bridgeLog(page)).filter(([n]) => n === name).map(([, b]) => b as Record<string, unknown>);

/** 껍데기가 가진 횟수 상태를 바꾼다(다음 status 에 이 값으로 답한다). */
export const setB3Quota = (page: Page, quota: unknown) =>
  page.evaluate((q) => {
    (window as unknown as { __b3Quota: unknown }).__b3Quota = q;
  }, quota);

/** 요청 없이 오는 quota 알림(횟수가 다시 채워짐). 그 값이 껍데기가 가진 횟수 상태가 된다. */
export const sendQuota = (page: Page, quota: Record<string, unknown>) =>
  page.evaluate((q) => {
    const w = window as unknown as { __b3Quota: unknown; __saFromApp: (m: unknown) => void };
    w.__b3Quota = q;
    w.__saFromApp({ type: 'quota', ...q });
  }, quota);

/** 요청 없이 오는 auth 알림(상태 변화, 계정 삭제로 인한 ended 포함). */
export const sendAuth = (page: Page, auth: Record<string, unknown>) => sendFromApp(page, { type: 'auth', ...auth });

/** 요청 없이 오는 banner 알림(껍데기가 그릴 광고의 유무가 바뀜). */
export const sendBanner = (page: Page, filled: unknown) => sendFromApp(page, { type: 'banner', filled });
