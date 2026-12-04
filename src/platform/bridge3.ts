// 다리 규격 3 메시지 층(docs/앱_다리_규격.md 8장). 화면에 잇지 않은 순수한 층이다.
//
// - 타입, 받는 메시지의 겉모양 검사, reqId 만들기와 짝짓기, 기다리는 시간을 가진다.
// - 이 층은 규격 번호가 3 이상일 때만 열린다(bridge3Open). 열리는 조건은 이 파일의 BRIDGE3_MIN 한 곳에만 있다.
//   BRIDGE_MAX 가 2 이므로 지금은 어떤 껍데기에서도 열리지 않고, app.ts 도 이 파일을 읽지 않는다(앱용 묶음에 실리지 않는다).
// - 값 이름 "etc" 는 "그 밖"이다. 앱 릴리스 묶음 검사가 막는 글자 때문에 그 이름은 어디에도 쓰지 않는다(docs/앱_다리_규격.md 8-4).
// - 규격 4의 것(풀이, 광고 보고 다시 보기)은 만들지 않는다. 그 메시지와 칸은 모르는 것으로 버린다.

/** 이 층이 열리는 가장 낮은 다리 규격 번호. 문을 여는 조건은 여기 한 곳이다. */
export const BRIDGE3_MIN = 3;

/** 규격 번호(받는 번호가 아니면 null)가 이 층을 열어도 되는 값인지. */
export function bridge3Open(bridgeNo: number | null): boolean {
  return typeof bridgeNo === 'number' && Number.isInteger(bridgeNo) && bridgeNo >= BRIDGE3_MIN;
}

/** 기다리는 시간(제안 값). */
export const STATUS_WAIT_MS = 10_000;
export const SLOW_WAIT_MS = 30_000;

// ---------- 받는 값의 타입 ----------

export interface Rights {
  features: string[];
  pending: boolean;
  /** 한국 날짜 "YYYY-MM-DD" 또는 null. */
  endsAt: string | null;
}
export interface Grading {
  left: number;
  refillSeconds: number | null;
  needsOnline: boolean;
}
/** quota 알림에서 읽는 칸. 규격 3 은 rights 와 grading 만 읽는다(그 밖의 칸은 모르는 칸이라 읽지 않는다). */
export interface Quota {
  rights: Rights;
  grading: Grading;
}

export type GradingResult =
  | { ok: true; counted: 'new' | 'already' }
  | { ok: false; reason: 'exhausted'; secondsLeft: number | null }
  | { ok: false; reason: 'needsOnline' | 'refused' | 'noResponse' };
export type QuotaStatusResult = { ok: true; quota: Quota } | { ok: false; reason: 'noResponse' };

export type OpenKind = 'contact' | 'adReport' | 'suspensionQuestion';
export type OpenResult = { ok: true } | { ok: false; reason: 'unavailable' };

export type CameraState = 'notDetermined' | 'authorized' | 'denied' | 'restricted' | 'unavailable';
export type ScanFailReason = 'cancelled' | 'declined' | 'denied' | 'restricted' | 'unavailable' | 'notFound' | 'error';
export type ScanResult = { ok: true; mathGrade: number } | { ok: false; reason: ScanFailReason };

export type AuthorState = 'none' | 'emailVerified' | 'reviewing' | 'approved' | 'rejected' | 'suspended';
/** 신고 사유 다섯. 정지 사유도 같은 이름이다. */
export type ReportCategory = 'contact' | 'sexualOrViolent' | 'abuse' | 'wrongInfo' | 'etc';
export interface AuthorDisplay {
  penName: string;
  examLine: string;
  badge: string;
}
export interface Auth {
  reqId: number | null;
  state: 'none' | 'loggedIn';
  provider: 'apple' | 'kakao' | null;
  sync: 'off' | 'on';
  consentVersion: number | null;
  lastSyncMs: number | null;
  syncFailed: boolean;
  author: AuthorState;
  authorDisplay: AuthorDisplay | null;
  suspension: { reason: ReportCategory; endsAt: string | null } | null;
  ended: 'accountGone' | null;
}

export type FailReason = 'offline' | 'serverError' | 'expired' | 'rejected' | 'cancelled';
const FAIL_REASONS: readonly string[] = ['offline', 'serverError', 'expired', 'rejected', 'cancelled'];
const DETAILS: readonly string[] = [
  'under14', 'accountGone', 'applicationsFull', 'domainNotListed', 'emailInUse', 'resendWait', 'dailyLimit', 'codeWrong', 'codeExpired',
  'tooManyAttempts', 'notPdf', 'fileTooLarge', 'penNameInvalid', 'wrongState', 'rateLimited', 'notFound', 'notAuthor', 'suspended',
  'contactBlocked', 'wordBlocked', 'length', 'invalid', 'tooLarge',
];
/** 모르는 detail 은 null 이고, 웹은 null 을 일반 문구로 보인다. */
export type Detail = string | null;
export type Failure = { ok: false; reason: FailReason; detail: Detail };

export type RejectReason = 'unreadable' | 'mismatch' | 'tooOld' | 'noMath' | 'penName' | 'etc';
export interface ApplyStatus {
  intakeOpen: boolean;
  reopensOn: string | null;
  rejectReason: RejectReason | null;
}
export interface MigrateData {
  moved: number;
  failed: { id: string; detail: 'invalid' | 'tooLarge' | null }[];
}
/** 성공한 authResult 의 data. 요청마다 모양이 다르다. 데이터가 없는 요청은 null. */
export type AuthData =
  | { op: 'login'; needAge: boolean }
  | { op: 'logout'; removeIds: string[] }
  | { op: 'migrate'; data: MigrateData }
  /** received 가 null 이면 "모름"이다(받을 기록이 없다고 말하지 않는다). */
  | { op: 'syncDown'; received: number | null }
  | { op: 'applyAuthor'; status: ApplyStatus }
  | { op: 'none' };
export type AuthResult = { ok: true; data: AuthData } | Failure;
export type AuthStatusResult = { ok: true; auth: Auth } | Failure;

export interface SyncRecords {
  sessions: Record<string, unknown>[];
  deletedIds: string[];
}

export type ColumnAuthor = { authorKey: string; penName: string; examLine: string; badge: string };
export type ColumnId = string | number;
export interface ColumnListItem {
  id: ColumnId;
  title: string;
  firstLine: string;
  publishedOn: string | null;
  author: ColumnAuthor | null;
}
export type RangeKind = 'phone' | 'email' | 'url' | 'openChat' | 'handle' | 'word';
export interface TextRange {
  field: 'title' | 'body';
  start: number;
  end: number;
  kind: RangeKind;
}
export interface MineItem {
  id: ColumnId;
  title: string;
  body: string;
  state: 'reviewing' | 'published' | 'rejected' | 'revisionReviewing' | null;
  rejectReason: string | null;
  updatedOn: string | null;
}
export type ColumnData =
  | { op: 'list'; items: ColumnListItem[]; nextCursor: string | null }
  | { op: 'read'; id: ColumnId; title: string; body: string; publishedOn: string | null; author: ColumnAuthor | null }
  | { op: 'mine'; items: MineItem[] }
  | { op: 'write' | 'edit'; id: ColumnId; state: string | null }
  | { op: 'none' };
/** 실패의 data. ranges 는 검사를 통과한 것만(비면 밑줄 없이 한 줄만), field 는 length 일 때, cached 는 오프라인 list 일 때. */
export type ColumnFailure = Failure & {
  ranges: TextRange[];
  lengthField: 'title' | 'body' | null;
  cached: { items: ColumnListItem[]; cachedOn: string | null } | null;
};
export type ColumnResult = { ok: true; data: ColumnData } | ColumnFailure;

// ---------- 보내는 값의 타입 ----------

export type AuthRequest =
  | { op: 'login'; provider: 'apple' | 'kakao' }
  | { op: 'ageConfirm'; over14: boolean }
  | { op: 'logout' }
  | { op: 'sync'; on: true; consentVersion: number }
  | { op: 'sync'; on: false; deleteServer: boolean }
  | { op: 'migrate'; recordIds: string[] }
  | { op: 'syncUp' }
  | { op: 'syncDown' }
  | { op: 'deleteRecord'; recordId: string }
  | { op: 'deleteAccount' }
  | { op: 'status' }
  | { op: 'requestDomain'; domain: string }
  | { op: 'applyAuthor'; step: 'status' }
  | { op: 'applyAuthor'; step: 'email'; email: string }
  | { op: 'applyAuthor'; step: 'code'; code: string }
  | { op: 'applyAuthor'; step: 'certificate'; penName: string };

export type ColumnRequest =
  | { op: 'list'; cursor: string | null }
  | { op: 'read'; id: ColumnId }
  | { op: 'mine' }
  | { op: 'write'; title: string; body: string }
  | { op: 'edit'; id: ColumnId; title: string; body: string }
  | { op: 'delete'; id: ColumnId }
  | { op: 'withdraw'; id: ColumnId }
  | { op: 'report'; columnId: ColumnId; category: ReportCategory; note: string };

// ---------- 겉모양 검사 ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isNat = (v: unknown): v is number => isInt(v) && v >= 0;
const isStr = (v: unknown): v is string => typeof v === 'string';

/** 실제로 있는 "YYYY-MM-DD". */
export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
const dayOrNull = (v: unknown): string | null => (isDay(v) ? v : null);
const posInt = (v: unknown): number | null => (isInt(v) && v >= 1 ? v : null);

/** quota 칸이나 알림. 틀리면 null. 규격 3 은 rights 와 grading 만 읽고, 모르는 칸(규격 4 의 solution, trustedNow, online 등)은 읽지 않는다. */
export function parseQuota(v: unknown): Quota | null {
  if (!isObj(v)) return null;
  const g = v.grading;
  if (!isObj(g) || !isNat(g.left) || typeof g.needsOnline !== 'boolean') return null;
  const refill = g.refillSeconds;
  if (!(refill === null || (typeof refill === 'number' && Number.isFinite(refill) && refill >= 0))) return null;
  const r = v.rights;
  // rights 가 객체가 아니면 첫 빌드의 값과 같게 본다. 칸은 하나씩 틀리면 그 칸만 기본으로 둔다.
  const rr = isObj(r) ? r : {};
  const rights: Rights = {
    features: Array.isArray(rr.features) ? rr.features.filter(isStr) : [],
    pending: rr.pending === true,
    endsAt: dayOrNull(rr.endsAt),
  };
  return { rights, grading: { left: g.left, refillSeconds: refill, needsOnline: g.needsOnline } };
}

const AUTHORS: readonly string[] = ['none', 'emailVerified', 'reviewing', 'approved', 'rejected', 'suspended'];
const CATEGORIES: readonly string[] = ['contact', 'sexualOrViolent', 'abuse', 'wrongInfo', 'etc'];

/** 로그인 안 한 상태. auth 가 틀리면 이 값으로 본다. */
export const AUTH_NONE: Auth = {
  reqId: null,
  state: 'none',
  provider: null,
  sync: 'off',
  consentVersion: null,
  lastSyncMs: null,
  syncFailed: false,
  author: 'none',
  authorDisplay: null,
  suspension: null,
  ended: null,
};

function parseDisplay(v: unknown): AuthorDisplay | null {
  if (!isObj(v) || !isStr(v.penName) || !isStr(v.examLine) || !isStr(v.badge)) return null;
  return { penName: v.penName, examLine: v.examLine, badge: v.badge };
}

/** auth 칸이나 알림. 객체가 아니거나 state 가 틀리면 state "none" 으로 본다. 로그인 안 한 사람은 늘 필자 none 이다. */
export function parseAuth(v: unknown): Auth {
  if (!isObj(v) || (v.state !== 'none' && v.state !== 'loggedIn')) return { ...AUTH_NONE };
  const reqId = posInt(v.reqId);
  const ended = v.ended === 'accountGone' ? 'accountGone' : null;
  if (v.state === 'none') return { ...AUTH_NONE, reqId, ended };
  const author = (AUTHORS.includes(v.author as string) ? v.author : 'none') as AuthorState;
  const showsDisplay = author === 'approved' || author === 'suspended';
  let suspension: Auth['suspension'] = null;
  if (author === 'suspended') {
    // suspension 이 없거나 틀려도 정지는 정지다. 글쓰기를 막는 쪽으로 읽고 사유는 "etc", 끝나는 날은 없음(운영자가 풀 때까지)으로 둔다.
    const s = isObj(v.suspension) ? v.suspension : {};
    suspension = {
      reason: (CATEGORIES.includes(s.reason as string) ? s.reason : 'etc') as ReportCategory,
      endsAt: dayOrNull(s.endsAt),
    };
  }
  return {
    reqId,
    state: 'loggedIn',
    provider: v.provider === 'apple' || v.provider === 'kakao' ? v.provider : null,
    sync: v.sync === 'on' ? 'on' : 'off',
    consentVersion: v.sync === 'on' && isInt(v.consentVersion) ? v.consentVersion : null,
    lastSyncMs: typeof v.lastSyncMs === 'number' && Number.isFinite(v.lastSyncMs) ? v.lastSyncMs : null,
    syncFailed: v.syncFailed === true,
    author,
    authorDisplay: showsDisplay ? parseDisplay(v.authorDisplay) : null,
    suspension,
    ended,
  };
}

/** syncRecords 알림. 틀리면 null. sessions 는 객체만, deletedIds 는 글자만 남긴다. */
export function parseSyncRecords(v: unknown): SyncRecords | null {
  if (!isObj(v) || !Array.isArray(v.sessions) || !Array.isArray(v.deletedIds)) return null;
  return { sessions: v.sessions.filter(isObj), deletedIds: v.deletedIds.filter(isStr) };
}

const CAMERAS: readonly string[] = ['notDetermined', 'authorized', 'denied', 'restricted', 'unavailable'];
const SCAN_REASONS: readonly string[] = ['cancelled', 'declined', 'denied', 'restricted', 'unavailable', 'notFound', 'error'];
const REJECTS: readonly string[] = ['unreadable', 'mismatch', 'tooOld', 'noMath', 'penName', 'etc'];
const RANGE_KINDS: readonly string[] = ['phone', 'email', 'url', 'openChat', 'handle', 'word'];
const MINE_STATES: readonly string[] = ['reviewing', 'published', 'rejected', 'revisionReviewing'];

export function parseApplyStatus(v: unknown): ApplyStatus | null {
  if (!isObj(v) || typeof v.intakeOpen !== 'boolean') return null;
  return {
    intakeOpen: v.intakeOpen,
    // intakeOpen 이 참이면 null 이다. 거짓일 때 "YYYY-MM-DD" 모양이 아니면 null(날짜를 말하지 않는다).
    reopensOn: v.intakeOpen ? null : dayOrNull(v.reopensOn),
    rejectReason: REJECTS.includes(v.rejectReason as string) ? (v.rejectReason as RejectReason) : null,
  };
}

const columnId = (v: unknown): ColumnId | null => (isStr(v) && v !== '') || (isInt(v) && v >= 0) ? (v as ColumnId) : null;

function parseColumnAuthor(v: unknown): ColumnAuthor | null {
  if (!isObj(v) || !isStr(v.authorKey) || !isStr(v.penName) || !isStr(v.examLine) || !isStr(v.badge)) return null;
  return { authorKey: v.authorKey, penName: v.penName, examLine: v.examLine, badge: v.badge };
}

function parseListItems(v: unknown): ColumnListItem[] {
  if (!Array.isArray(v)) return [];
  const out: ColumnListItem[] = [];
  for (const it of v) {
    if (!isObj(it)) continue;
    const id = columnId(it.id);
    if (id === null || !isStr(it.title) || !isStr(it.firstLine)) continue;
    out.push({ id, title: it.title, firstLine: it.firstLine, publishedOn: dayOrNull(it.publishedOn), author: parseColumnAuthor(it.author) });
  }
  return out;
}

/**
 * 거절된 write 와 edit 의 data.ranges. 한 줄이라도 모양이 틀리거나 위치가 글 길이를 넘으면 전부 버린다(웹은 밑줄 없이 한 줄만 보인다).
 * 위치는 자바스크립트 문자열의 위치이고 end 는 포함하지 않는다. 비어 있거나 start 가 end 이상이어도 버린다.
 */
export function parseRanges(v: unknown, lengths: { title: number; body: number }): TextRange[] {
  if (!Array.isArray(v) || v.length === 0) return [];
  const out: TextRange[] = [];
  for (const it of v) {
    if (!isObj(it) || (it.field !== 'title' && it.field !== 'body') || !isNat(it.start) || !isNat(it.end) || !RANGE_KINDS.includes(it.kind as string)) return [];
    if (it.start >= it.end || it.end > lengths[it.field]) return [];
    out.push({ field: it.field, start: it.start, end: it.end, kind: it.kind as RangeKind });
  }
  return out;
}

// ---------- 층 ----------

export type Handler = 'saQuota' | 'saBanner' | 'saOpen' | 'saScan' | 'saAuth' | 'saColumn';

export interface Deps {
  /** 껍데기가 알려 준 규격 번호(받는 번호가 아니면 null). */
  bridgeNo: number | null;
  /** 껍데기에 보낸다. 받을 곳이 없으면 false. */
  post(name: Handler, body: unknown): boolean;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(t: unknown): void;
  /** 개발자 콘솔 경고. 없으면 console.warn. */
  warn?(msg: string): void;
}

type Kind = 'quotaStatus' | 'useGrading' | 'open' | 'scanStatus' | 'scanCapture' | 'authStatus' | 'auth' | 'column';
interface Pending {
  kind: Kind;
  op: string;
  /** 응답이 온 메시지(type 이 맞는 것)를 받는다. */
  resolve: (msg: Record<string, unknown>) => void;
  /** 기다리는 시간이 지났거나 보낼 곳이 없을 때. */
  expire: () => void;
  timer: unknown;
}

export interface Bridge3 {
  /** __SA_APP__.quota 를 읽는다. 틀리면 null(이유를 경고로 남기고 웹은 곧 status 를 묻는다). */
  readStartQuota(v: unknown): Quota | null;
  /** __SA_APP__.auth 를 읽는다. 틀리면 state "none"(이유를 경고로 남긴다). */
  readStartAuth(v: unknown): Auth;
  quotaStatus(): Promise<QuotaStatusResult>;
  useGrading(recordId: string, examId: string): Promise<GradingResult>;
  /** 응답이 없는 메시지. 보냈으면 true. */
  bannerShow(): boolean;
  bannerHide(): boolean;
  /** 첫 알림 전에는 거짓. */
  bannerFilled(): boolean;
  openPolicy(): Promise<OpenResult>;
  openAppSettings(): Promise<OpenResult>;
  openMail(kind: OpenKind): Promise<OpenResult>;
  scanStatus(): Promise<CameraState>;
  /** 시간 상한이 없다. 보내기 전에 saBanner hide 를 보낸다. */
  scanCapture(): Promise<ScanResult>;
  auth(req: AuthRequest): Promise<AuthResult>;
  /** op "status" 의 응답은 reqId 가 붙은 auth 알림이다. */
  authStatus(): Promise<AuthStatusResult>;
  column(req: ColumnRequest): Promise<ColumnResult>;
  /** window.__saFromApp 로 온 메시지. 이 층이 아는 type 만 다루고 나머지는 false 로 돌려준다. */
  receive(msg: unknown): boolean;
  onQuota(fn: (q: Quota) => void): () => void;
  onAuth(fn: (a: Auth) => void): () => void;
  onBanner(fn: (filled: boolean) => void): () => void;
  onSyncRecords(fn: (r: SyncRecords) => void): () => void;
  /** 응답을 기다리는 요청 수(시험용). */
  pendingCount(): number;
}

const HANDLED = ['quota', 'quotaResult', 'banner', 'openResult', 'scanResult', 'auth', 'authResult', 'syncRecords', 'column'];

/** 규격 번호가 3 미만이면 null 을 돌려주고 아무것도 하지 않는다(보내지도 기다리지도 않는다). */
export function createBridge3(deps: Deps): Bridge3 | null {
  if (!bridge3Open(deps.bridgeNo)) return null;
  const warn = deps.warn ?? ((m: string) => console.warn(m));
  let nextId = 1;
  const pending = new Map<number, Pending>();
  let filled = false;
  const quotaFns = new Set<(q: Quota) => void>();
  const authFns = new Set<(a: Auth) => void>();
  const bannerFns = new Set<(f: boolean) => void>();
  const syncFns = new Set<(r: SyncRecords) => void>();

  /** 요청 하나를 보내고 응답을 기다린다. waitMs 가 null 이면 상한이 없다. */
  function request<T>(name: Handler, kind: Kind, op: string, body: Record<string, unknown>, waitMs: number | null, make: (msg: Record<string, unknown> | null) => T): Promise<T> {
    return new Promise<T>((resolve) => {
      const reqId = nextId++;
      const entry: Pending = {
        kind,
        op,
        timer: null,
        resolve: (msg) => {
          finish();
          resolve(make(msg));
        },
        expire: () => {
          finish();
          resolve(make(null));
        },
      };
      function finish() {
        pending.delete(reqId);
        if (entry.timer !== null) deps.clearTimer(entry.timer);
      }
      pending.set(reqId, entry);
      if (!deps.post(name, { ...body, reqId })) {
        entry.expire();
        return;
      }
      if (waitMs !== null) entry.timer = deps.setTimer(entry.expire, waitMs);
    });
  }

  const failure = (reason: FailReason, detail: Detail = null): Failure => ({ ok: false, reason, detail });
  const grabFailure = (m: Record<string, unknown>): Failure => {
    const reason = FAIL_REASONS.includes(m.reason as string) ? (m.reason as FailReason) : 'serverError';
    return failure(reason, DETAILS.includes(m.detail as string) ? (m.detail as string) : null);
  };

  function authData(op: string, d: unknown): AuthData | null {
    switch (op) {
      case 'login':
        return isObj(d) && typeof d.needAge === 'boolean' ? { op: 'login', needAge: d.needAge } : null;
      case 'logout':
        return { op: 'logout', removeIds: isObj(d) && Array.isArray(d.removeIds) ? d.removeIds.filter(isStr) : [] };
      case 'migrate': {
        if (!isObj(d) || !isNat(d.moved) || !Array.isArray(d.failed)) return null;
        const failed = d.failed.filter(isObj).filter((f) => isStr(f.id)).map((f): MigrateData['failed'][number] => ({ id: f.id as string, detail: f.detail === 'invalid' || f.detail === 'tooLarge' ? f.detail : null }));
        return { op: 'migrate', data: { moved: d.moved, failed } };
      }
      case 'syncDown':
        // received 가 0 이상의 정수가 아니면 0 으로 보지 않고 "모름"(null)이다.
        return { op: 'syncDown', received: isObj(d) && isNat(d.received) ? d.received : null };
      case 'applyAuthor': {
        const s = parseApplyStatus(d);
        return s ? { op: 'applyAuthor', status: s } : null;
      }
      default:
        return { op: 'none' };
    }
  }

  function columnData(op: string, d: unknown): ColumnData | null {
    switch (op) {
      case 'list': {
        if (!isObj(d) || !Array.isArray(d.items)) return null;
        return { op: 'list', items: parseListItems(d.items), nextCursor: isStr(d.nextCursor) && d.nextCursor.length <= 200 ? d.nextCursor : null };
      }
      case 'read': {
        const id = isObj(d) ? columnId(d.id) : null;
        if (!isObj(d) || id === null || !isStr(d.title) || !isStr(d.body)) return null;
        return { op: 'read', id, title: d.title, body: d.body, publishedOn: dayOrNull(d.publishedOn), author: parseColumnAuthor(d.author) };
      }
      case 'mine': {
        if (!isObj(d) || !Array.isArray(d.items)) return null;
        const items: MineItem[] = [];
        for (const it of d.items) {
          if (!isObj(it)) continue;
          const id = columnId(it.id);
          if (id === null || !isStr(it.title) || !isStr(it.body)) continue;
          items.push({
            id,
            title: it.title,
            body: it.body,
            state: MINE_STATES.includes(it.state as string) ? (it.state as MineItem['state']) : null,
            rejectReason: isStr(it.rejectReason) ? it.rejectReason : null,
            updatedOn: dayOrNull(it.updatedOn),
          });
        }
        return { op: 'mine', items };
      }
      case 'write':
      case 'edit': {
        const id = isObj(d) ? columnId(d.id) : null;
        if (!isObj(d) || id === null) return null;
        return { op, id, state: isStr(d.state) ? d.state : null };
      }
      default:
        return { op: 'none' };
    }
  }

  const refusedGrading = (m: Record<string, unknown>): GradingResult => {
    if (m.reason === 'exhausted') {
      const s = m.secondsLeft;
      return { ok: false, reason: 'exhausted', secondsLeft: typeof s === 'number' && Number.isFinite(s) && s >= 0 ? s : null };
    }
    if (m.reason === 'needsOnline') return { ok: false, reason: 'needsOnline' };
    // 표에 없는 reason(규격 4 의 이름 포함)은 일반 거절이다.
    return { ok: false, reason: 'refused' };
  };

  const openOf = (msg: Record<string, unknown> | null): OpenResult => (msg !== null && msg.ok === true ? { ok: true } : { ok: false, reason: 'unavailable' });
  const sendOpen = (op: string, extra: Record<string, unknown> = {}) => request('saOpen', 'open', op, { op, ...extra }, STATUS_WAIT_MS, openOf);

  const self: Bridge3 = {
    readStartQuota(v) {
      const q = parseQuota(v);
      if (q === null && v !== null && v !== undefined) warn('__SA_APP__.quota 의 모양이 틀려 null 로 봐요. 곧 status 를 물어요.');
      return q;
    },
    readStartAuth(v) {
      if (!isObj(v) || (v.state !== 'none' && v.state !== 'loggedIn')) {
        warn('__SA_APP__.auth 의 모양이 틀려 state "none" 으로 봐요.');
        return { ...AUTH_NONE };
      }
      return parseAuth(v);
    },
    quotaStatus: () =>
      request('saQuota', 'quotaStatus', 'status', { op: 'status' }, STATUS_WAIT_MS, (m): QuotaStatusResult => {
        const q = m === null ? null : parseQuota(m);
        return q ? { ok: true, quota: q } : { ok: false, reason: 'noResponse' };
      }),
    useGrading: (recordId, examId) =>
      request('saQuota', 'useGrading', 'useGrading', { op: 'useGrading', recordId, examId }, STATUS_WAIT_MS, (m): GradingResult => {
        if (m === null) return { ok: false, reason: 'noResponse' };
        if (m.ok === true) return m.counted === 'new' || m.counted === 'already' ? { ok: true, counted: m.counted } : { ok: false, reason: 'refused' };
        if (m.ok === false) return refusedGrading(m);
        return { ok: false, reason: 'refused' };
      }),
    bannerShow: () => deps.post('saBanner', { op: 'show' }),
    bannerHide: () => deps.post('saBanner', { op: 'hide' }),
    bannerFilled: () => filled,
    openPolicy: () => sendOpen('policy'),
    openAppSettings: () => sendOpen('appSettings'),
    openMail(kind) {
      // 규격 3 의 kind 는 셋뿐이다(풀이 오류 알리기 "solutionError" 는 규격 4). 그 밖은 보내지 않는다. 주소와 제목은 보내지 않는다.
      if (kind !== 'contact' && kind !== 'adReport' && kind !== 'suspensionQuestion') return Promise.resolve<OpenResult>({ ok: false, reason: 'unavailable' });
      return sendOpen('mail', { kind });
    },
    scanStatus: () =>
      request('saScan', 'scanStatus', 'status', { op: 'status' }, STATUS_WAIT_MS, (m): CameraState => {
        if (m !== null && m.ok === true && isObj(m.data) && CAMERAS.includes(m.data.camera as string)) return m.data.camera as CameraState;
        return 'unavailable';
      }),
    scanCapture() {
      // 찍는 화면이 뜨기 전에 배너를 숨긴다(시트가 열려 이미 숨겨져 있어도 보낸다).
      deps.post('saBanner', { op: 'hide' });
      return request('saScan', 'scanCapture', 'capture', { op: 'capture' }, null, (m): ScanResult => {
        if (m === null) return { ok: false, reason: 'error' };
        if (m.ok === true) {
          const g = isObj(m.data) ? m.data.mathGrade : undefined;
          return isInt(g) && g >= 1 && g <= 9 ? { ok: true, mathGrade: g } : { ok: false, reason: 'error' };
        }
        return { ok: false, reason: SCAN_REASONS.includes(m.reason as string) ? (m.reason as ScanFailReason) : 'error' };
      });
    },
    auth(req) {
      const slow = req.op === 'login' || req.op === 'deleteAccount' || (req.op === 'applyAuthor' && req.step === 'certificate');
      const op = req.op === 'applyAuthor' && req.step === 'status' ? 'applyAuthor' : req.op;
      return request('saAuth', 'auth', op, { ...req }, slow ? null : SLOW_WAIT_MS, (m): AuthResult => {
        if (m === null) return failure('serverError');
        if (m.ok === true) {
          const data = authData(op, m.data);
          return data ? { ok: true, data } : failure('serverError');
        }
        return m.ok === false ? grabFailure(m) : failure('serverError');
      });
    },
    authStatus: () =>
      request('saAuth', 'authStatus', 'status', { op: 'status' }, SLOW_WAIT_MS, (m): AuthStatusResult => (m === null ? failure('serverError') : { ok: true, auth: parseAuth(m) })),
    column(req) {
      const lengths = req.op === 'write' || req.op === 'edit' ? { title: req.title.length, body: req.body.length } : undefined;
      return request('saColumn', 'column', req.op, { ...req }, SLOW_WAIT_MS, (m): ColumnResult => {
        const none = { ranges: [], lengthField: null, cached: null };
        if (m === null) return { ...failure('serverError'), ...none };
        if (m.ok === true) {
          const data = columnData(req.op, m.data);
          return data ? { ok: true, data } : { ...failure('serverError'), ...none };
        }
        if (m.ok !== false) return { ...failure('serverError'), ...none };
        const f = grabFailure(m);
        const d = m.data;
        const ranges = lengths && isObj(d) && (f.detail === 'contactBlocked' || f.detail === 'wordBlocked') ? parseRanges(d.ranges, lengths) : [];
        const lengthField = f.detail === 'length' && isObj(d) && (d.field === 'title' || d.field === 'body') ? d.field : null;
        // 오프라인 list: 받아 둔 첫 쪽이 있으면 data 가 객체이고, 없으면 null 이다.
        const cached = req.op === 'list' && f.reason === 'offline' && isObj(d) ? { items: parseListItems(d.items), cachedOn: dayOrNull(d.cachedOn) } : null;
        return { ...f, ranges, lengthField, cached };
      });
    },
    receive(msg) {
      if (!isObj(msg) || !HANDLED.includes(msg.type as string)) return false;
      const type = msg.type as string;
      const reqId = posInt(msg.reqId);
      if (type === 'banner') {
        if (typeof msg.filled === 'boolean') {
          const changed = msg.filled !== filled;
          filled = msg.filled;
          if (changed) for (const fn of bannerFns) fn(filled);
        }
        return true;
      }
      if (type === 'syncRecords') {
        const r = parseSyncRecords(msg);
        if (r) for (const fn of syncFns) fn(r);
        return true;
      }
      if (reqId !== null || msg.reqId !== undefined) {
        // 응답이다. reqId 가 보낸 요청과 맞고 종류가 맞을 때만 받는다. 늦게 온 것과 두 번째 것은 버린다.
        const p = reqId === null ? undefined : pending.get(reqId);
        const fits =
          p !== undefined &&
          ((type === 'quota' && p.kind === 'quotaStatus') ||
            (type === 'quotaResult' && p.kind === 'useGrading') ||
            (type === 'openResult' && p.kind === 'open') ||
            (type === 'scanResult' && (p.kind === 'scanStatus' || p.kind === 'scanCapture')) ||
            (type === 'authResult' && p.kind === 'auth') ||
            (type === 'auth' && p.kind === 'authStatus') ||
            (type === 'column' && p.kind === 'column'));
        if (fits) p.resolve(msg);
        // 요청 없이 오는 알림의 한 종류인 auth 는 reqId 가 맞았어도 듣는 쪽에 알려 준다(상태가 바뀐 것이므로).
        if (type === 'auth' && fits) for (const fn of authFns) fn(parseAuth(msg));
        return true;
      }
      if (type === 'quota') {
        const q = parseQuota(msg);
        if (q) for (const fn of quotaFns) fn(q);
        else warn('quota 알림의 모양이 틀려 버려요.');
      } else if (type === 'auth') {
        const a = parseAuth(msg);
        for (const fn of authFns) fn(a);
      }
      return true;
    },
    onQuota: (fn) => (quotaFns.add(fn), () => void quotaFns.delete(fn)),
    onAuth: (fn) => (authFns.add(fn), () => void authFns.delete(fn)),
    onBanner: (fn) => (bannerFns.add(fn), () => void bannerFns.delete(fn)),
    onSyncRecords: (fn) => (syncFns.add(fn), () => void syncFns.delete(fn)),
    pendingCount: () => pending.size,
  };
  return self;
}
