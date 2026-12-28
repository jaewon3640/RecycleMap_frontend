// 계근 연동 API 목(mock) 서버. VITE_USE_MOCK=true 일 때만 weighingApi.ts가 쓴다.
// 계약(mqtt-api-contract.md §1·§3·§4·§5b~§5e)의 매칭 규칙, 권한, 오류 응답을 흉내 낸다.
// 인계서는 W3 목, "차량이 실은 인계서"는 W4 목의 CONFIRMED 배차를 그대로 읽는다.
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import type { IdName, ManifestDetail, ManifestErrorCode, ManifestUser } from '../../manifest/types';
import { loadManifestUser } from '../../manifest/session';
import { isWarning, toOffsetIso } from '../../manifest/labels';
import {
  MOCK_LATE_MESSAGE_ID,
  MOCK_SCALE_USER,
  MOCK_WEIGHING_STORAGE_KEY,
  allocateNet,
  mockManifestStore,
  type MockStoredManifest,
} from '../../manifest/mock/mockServer';
import { mockDispatchStore } from '../../dispatch/mock/dispatchMock';
import { sha256Hex } from './sha256';
import type {
  DiscardRequest,
  FeedAllocation,
  FeedItem,
  FeedPage,
  ListFeedParams,
  ListPendingParams,
  PendingPage,
  PendingReading,
  PendingReason,
  ResolveRequest,
  WeighingErrorCode,
  WeighingScale,
} from '../types';

const SCALES: WeighingScale[] = [
  { id: 7, processorId: 30, name: '1번 계근대', status: 'ACTIVE' },
  { id: 8, processorId: 30, name: '2번 계근대', status: 'ACTIVE' },
  { id: 9, processorId: 31, name: '1번 계근대', status: 'ACTIVE' },
];

// ───────────── 저장소 ─────────────
// reading_log 한 줄. 받은 메시지는 중복까지 전부 남는다 (§5b-1)
// pendingStatus는 저장하지 않고 응답을 만들 때 보류 표에서 읽는다 (toFeedItem)
type StoredReading = Omit<FeedItem, 'pendingStatus'> & { id: number; processorId: number };
type StoredPending = Omit<PendingReading, 'candidates'>;

interface WeighingDb {
  seq: number;
  readingLog: StoredReading[];
  pending: StoredPending[];
}

const LATENCY_MS = 250;
const PENDING_ID_BASE = 1;

function loadDb(): WeighingDb {
  const raw = sessionStorage.getItem(MOCK_WEIGHING_STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as WeighingDb;
    } catch {
      /* 손상되면 새로 시드 */
    }
  }
  const db = seed();
  saveDb(db);
  return db;
}

function saveDb(db: WeighingDb): void {
  sessionStorage.setItem(MOCK_WEIGHING_STORAGE_KEY, JSON.stringify(db));
}

// ───────────── 시드 ─────────────
// 이미 끝난 수신(매칭·중복·늦음)은 계근기가 입고시킨 인계서에서 뽑아 상세 화면의 이력과 맞춘다.
// 보류 4종은 메시지를 실제 매칭 규칙(ingest)에 넣어 만든다. 그래야 사유와 원문·배차가 어긋나지 않는다.
function seed(): WeighingDb {
  const db: WeighingDb = { seq: 1, readingLog: [], pending: [] };
  const push = (processorId: number, item: Omit<StoredReading, 'id' | 'processorId'>) =>
    db.readingLog.push({ ...item, id: 0, processorId });

  const { manifests } = mockManifestStore.load();
  for (const plate of mockDispatchStore.plates) {
    for (const { stopIds } of mockDispatchStore.confirmedOf(plate)) {
      const rows = rowsOf(manifests, stopIds).filter((m) => m.weighing?.source === 'MQTT');
      if (rows.length === 0) continue;
      const [m] = rows;
      const w = m.weighing!;
      const receivedAt = m.history.find((h) => h.kind === 'TRANSITION' && h.to === 'RECEIVED')!.at;
      const base = {
        messageId: `a7b3c2d1-0000-4000-8000-${String(m.id).padStart(12, '0')}`,
        scaleId: w.scaleId,
        plate,
        netKg: w.truckNetKg,
        measuredAt: w.weighedAt,
        manifestIds: rows.map((x) => x.id),
        allocations: [],
        pendingId: null,
        reason: null,
      };
      push(m.processorId, { ...base, receivedAt, result: 'MATCHED', allocations: allocationsOf(rows) });
      const late = m.history.find(isWarning);
      if (late) {
        const netKg = w.truckNetKg! - 30;
        push(m.processorId, { ...base, messageId: MOCK_LATE_MESSAGE_ID, netKg, receivedAt: late.at, result: 'LATE_IGNORED' });
      } else {
        // QoS 1은 같은 메시지가 두 번 올 수 있다
        const again = toOffsetIso(new Date(new Date(receivedAt).getTime() + 60_000));
        push(m.processorId, { ...base, receivedAt: again, result: 'DUPLICATE_IGNORED', manifestIds: [] });
      }
    }
  }

  const at = (min: number) => new Date(Date.now() - min * 60_000);
  ingest(db, 30, reading({ scaleId: 99, plate: '34나5678' }, at(48)), at(48));
  ingest(db, 30, reading({ scaleId: 7, plate: '99허0000' }, at(36)), at(36));
  ingest(db, 30, reading({ scaleId: 7, plate: '78라3456', grossKg: 15380 }, at(24)), at(24));
  ingest(db, 30, reading({ scaleId: 8, plate: '34나5678', grossKg: 14000, tareKg: 15500 }, at(15)), at(15));
  ingest(db, 30, brokenPayload(7), at(9), 7);
  ingest(db, 31, reading({ scaleId: 9, plate: '99허0000', grossKg: 14800 }, at(20)), at(20));

  db.readingLog.sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime());
  db.readingLog.forEach((f) => (f.id = db.seq++));
  return db;
}

// 보내다 끊긴 메시지
function brokenPayload(scaleId: number): string {
  return `{"messageId":"broken","scaleId":${scaleId},"plate":"12가34`;
}

interface Reading {
  messageId: string;
  scaleId: number;
  plate: string;
  grossKg: number;
  tareKg: number;
  measuredAt: string;
}

function reading(patch: Partial<Reading>, measuredAt: Date): string {
  return JSON.stringify({
    messageId: newMessageId(),
    scaleId: 7,
    plate: '12가3456',
    grossKg: 15200,
    tareKg: 14000,
    measuredAt: toOffsetIso(measuredAt),
    ...patch,
  });
}

function newMessageId(): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
}

// ───────────── 매칭 규칙 (§1) ─────────────
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
// 반올림하지 않고 저장할 수 있는 무게: 소수 1자리, 정수부 9자리까지 (§5e-1)
const storableKg = (v: number) => Number(v.toFixed(1)) === v && Math.abs(v) < 1e9;
const kg = (v: unknown) => {
  const n = num(v);
  return n !== null && storableKg(n) ? n : null;
};
// offset이 있는 시각만 받는다
const time = (v: unknown) => {
  const t = text(v);
  return t !== null && /(Z|[+-]\d\d:\d\d)$/.test(t) && !Number.isNaN(new Date(t).getTime()) ? t : null;
};
const MAX_MESSAGE_ID = 64;
const MAX_MEMO = 500;

// 앱 구독자가 메시지 하나를 받았을 때의 처리. db를 바꾸고(저장은 호출하는 쪽) 피드 행을 돌려준다.
// topicScaleId: 토픽(scale/{processorId}/{scaleId}/reading)의 계근기 번호. 본문을 읽지 못한 메시지에만 쓴다.
function ingest(db: WeighingDb, processorId: number, raw: string, now: Date, topicScaleId?: number): StoredReading {
  let body: Record<string, unknown> = {};
  try {
    body = (JSON.parse(raw) ?? {}) as Record<string, unknown>;
  } catch {
    /* 깨진 JSON → 아래에서 INVALID_PAYLOAD */
  }
  const receivedAt = toOffsetIso(now);
  const grossKg = kg(body.grossKg);
  const tareKg = kg(body.tareKg);
  const measuredAt = time(body.measuredAt);
  const messageId = text(body.messageId);
  const usableId = messageId !== null && messageId.length <= MAX_MESSAGE_ID ? messageId : null;
  const bodyScaleId = num(body.scaleId);
  const item: StoredReading = {
    id: db.seq++,
    processorId,
    // 읽지 못하면 원문으로 만든다. 같은 깨진 메시지가 다시 오면 중복으로 걸러진다 (§5b-5)
    messageId: usableId ?? `invalid-${sha256Hex(raw).slice(0, 32)}`,
    scaleId: bodyScaleId ?? topicScaleId ?? null, // 본문을 못 읽으면 토픽의 번호
    plate: text(body.plate),
    netKg: null,
    measuredAt,
    receivedAt,
    result: 'PENDING',
    manifestIds: [],
    allocations: [],
    pendingId: null,
    reason: null,
  };
  const done = (patch: Partial<StoredReading>) => {
    const row = { ...item, ...patch };
    db.readingLog.push(row);
    return row;
  };

  const valid =
    usableId !== null &&
    bodyScaleId !== null &&
    item.plate !== null &&
    measuredAt !== null &&
    grossKg !== null &&
    tareKg !== null &&
    tareKg >= 0 &&
    grossKg >= tareKg;
  if (valid) item.netKg = Math.round((grossKg - tareKg) * 10) / 10;

  // 3. 중복. 실제 백엔드처럼 처음 메시지의 인계서는 붙이지 않고, 보류 건이면 그 번호만 남긴다
  const first = db.readingLog.find((f) => f.messageId === item.messageId);
  if (first) return done({ result: 'DUPLICATE_IGNORED', pendingId: first.pendingId });

  const hold = (reason: PendingReason) => {
    const id = db.pending.reduce((max, p) => Math.max(max, p.id + 1), PENDING_ID_BASE);
    db.pending.push({
      id,
      messageId: item.messageId,
      processorId,
      scaleId: item.scaleId,
      plate: item.plate,
      grossKg,
      tareKg,
      measuredAt,
      reason,
      rawPayload: raw,
      status: 'PENDING',
      resolvedManifestIds: [],
      resolvedBy: null,
      resolvedAt: null,
      memo: null,
      createdAt: receivedAt,
    });
    return done({ pendingId: id, reason });
  };

  // 5. 값 오류 → 1. 계근기 → 2~4. 차량이 실은 인계서
  if (!valid) return hold('INVALID_PAYLOAD');
  if (!SCALES.some((s) => s.id === item.scaleId && s.processorId === processorId)) return hold('UNKNOWN_SCALE');
  const mdb = mockManifestStore.load();
  const { outcome, targets } = classify(mdb.manifests, item.plate!, processorId, measuredAt!);
  if (outcome === 'NO_CANDIDATE' || outcome === 'MULTIPLE_CANDIDATES') return hold(outcome);
  if (outcome === 'LATE_IGNORED') {
    targets.forEach((m) => mockManifestStore.addLateWarning(m, item.messageId));
  } else {
    receiveAll(targets, { grossKg: grossKg!, tareKg: tareKg!, weighedAt: measuredAt!, scaleId: item.scaleId }, MOCK_SCALE_USER);
  }
  mockManifestStore.save(mdb);
  return done({
    result: outcome === 'LATE_IGNORED' ? 'LATE_IGNORED' : 'MATCHED',
    manifestIds: targets.map((m) => m.id),
    allocations: outcome === 'LATE_IGNORED' ? [] : allocationsOf(targets),
  });
}

// 트럭 한 번의 계근을 인계서들에 기록한다. 2건 이상이면 신고량 비율로 나눈다 (§5b-2, §5c-7).
function receiveAll(
  targets: MockStoredManifest[],
  truck: { grossKg: number; tareKg: number; weighedAt: string; scaleId: number | null },
  actor: IdName,
  memo?: string,
): void {
  const shares = allocateNet(truck.grossKg - truck.tareKg, targets.map((m) => m.declaredKg));
  targets.forEach((m, i) =>
    mockManifestStore.receiveByScale(m, targets.length > 1 ? { ...truck, shareKg: shares[i] } : truck, actor, memo),
  );
}

function allocationsOf(rows: MockStoredManifest[]): FeedAllocation[] {
  return rows.map((m) => ({ manifestId: m.id, netKg: m.weighing!.netKg }));
}

// 보류로 받은 행에만 지금의 처리 상태를 붙인다. 보류 건의 중복 행은 pendingId가 있어도 보류가 아니므로 null이다 (§5d-3)
function toFeedItem(db: WeighingDb, { id: _id, processorId: _p, ...item }: StoredReading): FeedItem {
  const pending = item.result === 'PENDING' ? db.pending.find((p) => p.id === item.pendingId) : undefined;
  return { ...item, pendingStatus: pending?.status ?? null };
}

type Outcome = 'SINGLE' | 'PROPORTIONAL' | 'LATE_IGNORED' | 'NO_CANDIDATE' | 'MULTIPLE_CANDIDATES';

// 차량이 실은 인계서로 결과를 정한다 (§5b-2·3, §5c-4~6·8). targets는 정지점 순서다.
// 계근한 날(KST)의 배차만 본다. 다른 날 배차까지 보면 지난 배차의 늦은 계근이 엉뚱한 인계서에 붙는다.
function classify(
  manifests: MockStoredManifest[],
  plate: string,
  processorId: number,
  measuredAt: string,
): { outcome: Outcome; targets: MockStoredManifest[] } {
  const day = kstDate(measuredAt);
  const stopIds = mockDispatchStore.confirmedOf(plate).find((d) => d.date === day)?.stopIds ?? []; // 차량은 하루에 배차 하나
  const loaded = rowsOf(manifests, stopIds).filter((m) => m.processorId === processorId && m.status !== 'CANCELLED');

  const targets = loaded.filter((m) => m.status === 'IN_TRANSIT');
  if (targets.length > 0) return { outcome: targets.length === 1 ? 'SINGLE' : 'PROPORTIONAL', targets };
  if (loaded.length > 0 && loaded.every((m) => ['RECEIVED', 'PROCESSED', 'REJECTED'].includes(m.status)))
    return { outcome: 'LATE_IGNORED', targets: loaded };

  // 배차 없이 직접 배정된 인계서는 운반 회사까지만 안다. 여러 건이면 사람이 고른다.
  const transporterId = mockDispatchStore.transporterIdOf(plate);
  const dispatched = mockDispatchStore.dispatchedIds();
  const loose = manifests.filter(
    (m) =>
      m.status === 'IN_TRANSIT' &&
      m.processorId === processorId &&
      m.transporterId === transporterId &&
      !dispatched.has(m.id),
  );
  return { outcome: loose.length > 1 ? 'MULTIPLE_CANDIDATES' : 'NO_CANDIDATE', targets: [] };
}

function rowsOf(manifests: MockStoredManifest[], ids: number[]): MockStoredManifest[] {
  return ids.flatMap((id) => manifests.find((m) => m.id === id) ?? []);
}

function kstDate(iso: string): string {
  return new Date(new Date(iso).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

// ───────────── 오류·지연·권한 ─────────────
function fail(status: number, code: WeighingErrorCode | ManifestErrorCode | 'UNAUTHORIZED', message: string): never {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  throw new AxiosError(message, `ERR_${status}`, config, null, {
    status,
    statusText: code,
    data: { code, message },
    headers: {},
    config,
  });
}

function delay<T>(fn: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(fn());
      } catch (e) {
        reject(e);
      }
    }, LATENCY_MS);
  });
}

function currentUser(): ManifestUser {
  const u = loadManifestUser();
  if (!u) fail(401, 'UNAUTHORIZED', '로그인이 필요합니다.');
  return u;
}

function requireAccess(u: ManifestUser, processorId: number): void {
  if (u.role === 'ADMIN') return;
  if (u.role !== 'PROCESSOR_STAFF' || u.company?.id !== processorId)
    fail(403, 'ACCESS_DENIED', '이 처리 회사의 계근 정보를 볼 권한이 없습니다.');
}

function requireProcessorId(processorId: number): void {
  const u = currentUser();
  requireAccess(u, processorId);
  if (!mockManifestStore.companies.some((c) => c.id === processorId && c.role === 'PROCESSOR'))
    fail(400, 'INVALID_INPUT', '처리 회사(processorId)를 지정하세요.');
}

function paginate<T extends { id: number }>(rows: T[], cursor: string | null | undefined, size = 20) {
  if (!Number.isInteger(size) || size < 1 || size > 100) fail(400, 'INVALID_INPUT', 'size 는 1 이상 100 이하입니다.');
  const after = cursor ? Number(atob(cursor)) : Infinity;
  const rest = rows.filter((r) => r.id < after).sort((a, b) => b.id - a.id);
  const page = rest.slice(0, size);
  return { page, nextCursor: rest.length > size ? btoa(String(page[page.length - 1].id)) : null };
}

// 검사 순서는 W3 §4b와 같다: 401 → 404 → 403 → 400 → 409
function pendingFor(db: WeighingDb, id: number): { row: StoredPending; user: ManifestUser } {
  const user = currentUser();
  const row = db.pending.find((p) => p.id === id);
  if (!row) fail(404, 'PENDING_READING_NOT_FOUND', `보류 건 #${id}를 찾을 수 없습니다.`);
  requireAccess(user, row.processorId);
  return { row, user };
}

function requirePending(row: StoredPending): void {
  if (row.status !== 'PENDING') fail(409, 'ALREADY_RESOLVED', `이미 처리된 보류 건입니다. (${row.status})`);
}

function close(row: StoredPending, status: 'RESOLVED' | 'DISCARDED', userId: number): void {
  row.status = status;
  row.resolvedBy = userId;
  row.resolvedAt = toOffsetIso(new Date());
}

// ───────────── API 흉내 ─────────────
export const weighingMock = {
  listScales(processorId: number): Promise<WeighingScale[]> {
    return delay(() => {
      requireProcessorId(processorId);
      return SCALES.filter((s) => s.processorId === processorId);
    });
  },

  listFeed(params: ListFeedParams): Promise<FeedPage> {
    return delay(() => {
      requireProcessorId(params.processorId);
      const db = loadDb();
      const rows = db.readingLog.filter(
        (f) =>
          f.processorId === params.processorId &&
          (params.scaleId === undefined || f.scaleId === params.scaleId) &&
          (params.result === undefined || f.result === params.result),
      );
      const { page, nextCursor } = paginate(rows, params.cursor, params.size);
      return { items: page.map((f) => toFeedItem(db, f)), nextCursor };
    });
  },

  listPending(params: ListPendingParams): Promise<PendingPage> {
    return delay(() => {
      requireProcessorId(params.processorId);
      const rows = loadDb().pending.filter(
        (p) =>
          p.processorId === params.processorId &&
          p.status === (params.status ?? 'PENDING') &&
          (params.reason === undefined || p.reason === params.reason),
      );
      const { page, nextCursor } = paginate(rows, params.cursor, params.size);
      const candidates = mockManifestStore
        .load()
        .manifests.filter((m) => m.processorId === params.processorId && m.status === 'IN_TRANSIT')
        .sort((a, b) => a.id - b.id)
        .map(mockManifestStore.toSummary);
      // 후보는 아직 고를 수 있는 건에만 붙는다 (§5e-2)
      return { items: page.map((p) => ({ ...p, candidates: p.status === 'PENDING' ? candidates : [] })), nextCursor };
    });
  },

  resolve(id: number, body: ResolveRequest): Promise<ManifestDetail[]> {
    return delay(() => {
      const db = loadDb();
      const { row, user } = pendingFor(db, id);
      const mdb = mockManifestStore.load();
      const ids = body.manifestIds;
      if (!Array.isArray(ids) || ids.length === 0) fail(400, 'INVALID_INPUT', '매칭할 인계서(manifestIds)를 고르세요.');
      if (new Set(ids).size !== ids.length) fail(400, 'INVALID_INPUT', 'manifestIds에 같은 인계서가 두 번 있습니다.');
      const targets = rowsOf(mdb.manifests, ids); // 요청 순서. 나누고 남은 양은 마지막 건에 더한다
      const missing = ids.find((x) => !targets.some((m) => m.id === x));
      if (missing !== undefined) fail(400, 'INVALID_INPUT', `인계서 #${missing}가 없습니다.`);
      if (row.reason === 'INVALID_PAYLOAD' && (body.grossKg === null || body.tareKg === null))
        fail(400, 'INVALID_INPUT', '값 오류로 보류된 건은 총중량과 공차중량을 모두 입력해야 합니다.');
      const grossKg = body.grossKg ?? row.grossKg;
      const tareKg = body.tareKg ?? row.tareKg;
      if (grossKg === null || tareKg === null) fail(400, 'INVALID_INPUT', '총중량과 공차중량을 입력하세요.');
      if (grossKg < 0 || tareKg < 0) fail(400, 'INVALID_INPUT', '무게는 음수일 수 없습니다.');
      if (!storableKg(grossKg) || !storableKg(tareKg)) fail(400, 'INVALID_INPUT', '무게는 소수 1자리까지 입력하세요.');
      if (tareKg > grossKg) fail(400, 'INVALID_INPUT', '공차중량(tare)이 총중량(gross)보다 클 수 없습니다.');
      requirePending(row);
      // 모두 검사한 뒤에 기록한다. 한 건이라도 안 되면 아무것도 바꾸지 않는다
      for (const m of targets) {
        if (m.processorId !== row.processorId)
          fail(409, 'ILLEGAL_TRANSITION', `인계서 #${m.id}의 처리 회사가 이 보류 건과 다릅니다.`);
        if (m.weighing) fail(409, 'ALREADY_WEIGHED', `인계서 #${m.id}는 이미 계근되었습니다.`);
        if (m.status !== 'IN_TRANSIT')
          fail(409, 'ILLEGAL_TRANSITION', `인계서 #${m.id}는 ${m.status} 상태라 계근할 수 없습니다.`);
      }

      const ownScale = SCALES.some((s) => s.id === row.scaleId && s.processorId === row.processorId);
      receiveAll(
        targets,
        {
          grossKg,
          tareKg,
          weighedAt: row.measuredAt ?? row.createdAt, // 시각을 못 읽었으면 받은 시각
          scaleId: ownScale ? row.scaleId : null, // 모르는 계근기는 가리킬 행이 없다
        },
        { id: user.id, name: user.name },
        `MQTT 보류 #${row.id} 수동 매칭`,
      );
      mockManifestStore.save(mdb);
      close(row, 'RESOLVED', user.id);
      row.resolvedManifestIds = [...ids];
      // 피드의 결과는 받을 때 값(PENDING)을 그대로 두고, 이어진 인계서와 몫만 채운다 (§5d-3)
      const log = db.readingLog.find((f) => f.pendingId === row.id && f.result === 'PENDING');
      if (log) Object.assign(log, { manifestIds: ids, allocations: allocationsOf(targets) });
      saveDb(db);
      return targets.map((m) => mockManifestStore.toDetail(m, user));
    });
  },

  discard(id: number, body: DiscardRequest): Promise<void> {
    return delay(() => {
      const db = loadDb();
      const { row, user } = pendingFor(db, id);
      if (!body.memo?.trim()) fail(400, 'INVALID_INPUT', '폐기 사유(memo)를 입력하세요.');
      if (body.memo.length > MAX_MEMO) fail(400, 'INVALID_INPUT', `폐기 사유는 ${MAX_MEMO}자 이하입니다.`);
      requirePending(row);
      close(row, 'DISCARDED', user.id);
      row.memo = body.memo.trim();
      saveDb(db);
    });
  },

  // ── 화면 확인용 도구 (실제 API 아님) ──
  // 계근기가 메시지를 보낸 것처럼 매칭 규칙을 그대로 태운다. 조건에 맞는 차량이 없으면 null.
  simulate(processorId: number, kind: SimulateKind): FeedItem | null {
    const db = loadDb();
    const now = new Date();
    const scaleId = SCALES.find((s) => s.processorId === processorId)?.id ?? 0;
    const raw = simulatedPayload(db, processorId, scaleId, kind, now);
    if (raw === null) return null;
    const row = ingest(db, processorId, raw, now, kind === 'BROKEN_JSON' ? scaleId : undefined);
    saveDb(db);
    return toFeedItem(db, row);
  },

  // 다른 사용자가 먼저 폐기한 것처럼 만든다 → 이 화면의 매칭·폐기가 409 ALREADY_RESOLVED.
  simulateResolvedElsewhere(id: number): void {
    const db = loadDb();
    const row = db.pending.find((p) => p.id === id);
    if (!row || row.status !== 'PENDING') return;
    close(row, 'DISCARDED', 4);
    row.memo = '다른 사용자가 먼저 폐기';
    saveDb(db);
  },

  // 처리 회사가 다른 인계서 → 매칭하면 409 ILLEGAL_TRANSITION.
  foreignManifestId(processorId: number): number {
    return mockManifestStore.load().manifests.find((m) => m.processorId !== processorId && !m.weighing)!.id;
  },
};

export type SimulateKind = Outcome | PendingReason | 'BROKEN_JSON' | 'DUPLICATE_IGNORED';

function simulatedPayload(
  db: WeighingDb,
  processorId: number,
  scaleId: number,
  kind: SimulateKind,
  now: Date,
): string | null {
  switch (kind) {
    case 'UNKNOWN_SCALE':
      return reading({ scaleId: 99 }, now);
    case 'INVALID_PAYLOAD':
      return reading({ scaleId, grossKg: 14000, tareKg: 15200 }, now);
    case 'BROKEN_JSON':
      return brokenPayload(scaleId); // 원문이 늘 같아서 두 번째부터는 중복으로 걸러진다 (§5b-5)
    case 'NO_CANDIDATE':
      return reading({ scaleId, plate: '99허0000' }, now);
    case 'DUPLICATE_IGNORED': {
      const last = db.readingLog.filter((f) => f.processorId === processorId && f.netKg !== null).pop();
      if (!last) return null;
      const { messageId, plate, measuredAt } = last;
      const grossKg = 14000 + last.netKg!;
      return reading({ messageId, scaleId: last.scaleId!, plate: plate!, grossKg, measuredAt: measuredAt! }, now);
    }
    default: {
      // 이 결과가 나오는 차량과 계근 시각을 찾는다. 늦은 계근은 지난 배차 날짜의 시각이어야 한다.
      const { manifests } = mockManifestStore.load();
      for (const plate of mockDispatchStore.plates) {
        const past = mockDispatchStore.confirmedOf(plate).map((d) => new Date(`${d.date}T15:00:00+09:00`));
        for (const at of [now, ...past.filter((d) => d < now)]) {
          const { outcome, targets } = classify(manifests, plate, processorId, toOffsetIso(at));
          if (outcome !== kind) continue;
          const netKg = targets.length === 0 ? 1200 : targets.reduce((sum, m) => sum + m.declaredKg, 0) + 70;
          return reading({ scaleId, plate, grossKg: 14000 + netKg }, at);
        }
      }
      return null;
    }
  }
}
