// 계근 연동 API 목(mock) 서버. VITE_USE_MOCK=true 일 때만 weighingApi.ts가 쓴다.
// 계약(mqtt-api-contract.md §1·§3·§4)의 매칭 규칙, 권한, 오류 응답을 흉내 낸다.
// 인계서는 W3 목, "차량이 실은 인계서"는 W4 목의 CONFIRMED 배차를 그대로 읽는다.
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import type { ManifestDetail, ManifestErrorCode, ManifestUser } from '../../manifest/types';
import { loadManifestUser } from '../../manifest/session';
import { isLateWeighing, toOffsetIso } from '../../manifest/labels';
import {
  MOCK_SCALE_USER,
  MOCK_WEIGHING_STORAGE_KEY,
  mockManifestStore,
  type MockStoredManifest,
} from '../../manifest/mock/mockServer';
import { mockDispatchStore } from '../../dispatch/mock/dispatchMock';
import type {
  DiscardRequest,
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
type StoredFeed = FeedItem & { id: number; processorId: number };
type StoredPending = Omit<PendingReading, 'candidates'> & { discardMemo: string | null };

interface WeighingDb {
  seq: number;
  feed: StoredFeed[];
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
  const db: WeighingDb = { seq: 1, feed: [], pending: [] };
  const push = (processorId: number, item: FeedItem) => db.feed.push({ ...item, id: 0, processorId });

  for (const m of mockManifestStore.load().manifests) {
    const received = m.history.find((h) => h.to === 'RECEIVED');
    if (m.weighing?.source !== 'MQTT' || !received) continue;
    const plate = mockDispatchStore.plates.find((p) => mockDispatchStore.loadedManifestIds(p).includes(m.id)) ?? null;
    const base = {
      messageId: `a7b3c2d1-0000-4000-8000-${String(m.id).padStart(12, '0')}`,
      scaleId: m.weighing.scaleId,
      plate,
      netKg: m.weighing.netKg,
      measuredAt: m.weighing.weighedAt,
      manifestId: m.id,
      pendingId: null,
      reason: null,
    };
    push(m.processorId, { ...base, receivedAt: received.at, result: 'MATCHED' });
    const late = m.history.find(isLateWeighing);
    if (late) {
      const messageId = late.memo!.split('messageId ')[1];
      push(m.processorId, { ...base, messageId, netKg: m.weighing.netKg - 30, receivedAt: late.at, result: 'LATE_IGNORED' });
    } else {
      // QoS 1은 같은 메시지가 두 번 올 수 있다
      const again = toOffsetIso(new Date(new Date(received.at).getTime() + 60_000));
      push(m.processorId, { ...base, receivedAt: again, result: 'DUPLICATE_IGNORED' });
    }
  }

  const at = (min: number) => new Date(Date.now() - min * 60_000);
  ingest(db, 30, reading({ scaleId: 99, plate: '34나5678' }, at(48)), at(48));
  ingest(db, 30, reading({ scaleId: 7, plate: '99허0000' }, at(36)), at(36));
  ingest(db, 30, reading({ scaleId: 7, plate: '56다9012', grossKg: 15380 }, at(24)), at(24));
  ingest(db, 30, reading({ scaleId: 8, plate: '34나5678', grossKg: 14000, tareKg: 15500 }, at(15)), at(15));
  ingest(db, 30, '{"messageId":"broken","scaleId":7,"plate":"12가34', at(9));
  ingest(db, 31, reading({ scaleId: 9, plate: '99허0000', grossKg: 14800 }, at(20)), at(20));

  db.feed.sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime());
  db.feed.forEach((f) => (f.id = db.seq++));
  return db;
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

// 앱 구독자가 메시지 하나를 받았을 때의 처리. db를 바꾸고(저장은 호출하는 쪽) 피드 행을 돌려준다.
function ingest(db: WeighingDb, processorId: number, raw: string, now: Date): StoredFeed {
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    /* 깨진 JSON → 아래에서 INVALID_PAYLOAD */
  }
  const receivedAt = toOffsetIso(now);
  const grossKg = num(body.grossKg);
  const tareKg = num(body.tareKg);
  const measuredAt = text(body.measuredAt);
  const item: StoredFeed = {
    id: db.seq++,
    processorId,
    // 원문에서 읽지 못하면 새로 만든다(계약의 message_id는 NULL을 허용하지 않는다)
    messageId: text(body.messageId) ?? newMessageId(),
    scaleId: num(body.scaleId),
    plate: text(body.plate),
    netKg: null,
    measuredAt,
    receivedAt,
    result: 'PENDING',
    manifestId: null,
    pendingId: null,
    reason: null,
  };
  const done = (patch: Partial<StoredFeed>) => {
    const row = { ...item, ...patch };
    db.feed.push(row);
    return row;
  };

  const valid =
    text(body.messageId) !== null &&
    item.scaleId !== null &&
    item.plate !== null &&
    measuredAt !== null &&
    !Number.isNaN(new Date(measuredAt).getTime()) &&
    grossKg !== null &&
    tareKg !== null &&
    tareKg >= 0 &&
    grossKg >= tareKg;
  if (valid) item.netKg = Math.round((grossKg - tareKg) * 10) / 10;

  // 3. 중복
  const first = db.feed.find((f) => f.messageId === item.messageId);
  if (first) return done({ result: 'DUPLICATE_IGNORED', manifestId: first.manifestId, pendingId: first.pendingId });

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
      resolvedManifestId: null,
      resolvedBy: null,
      resolvedAt: null,
      createdAt: receivedAt,
      discardMemo: null,
    });
    return done({ pendingId: id, reason });
  };

  // 5. 값 오류 → 1. 계근기 → 2. 차량이 실은 운반 중 인계서
  if (!valid) return hold('INVALID_PAYLOAD');
  if (!SCALES.some((s) => s.id === item.scaleId && s.processorId === processorId)) return hold('UNKNOWN_SCALE');
  const mdb = mockManifestStore.load();
  const loaded = loadedOn(mdb.manifests, item.plate!, processorId);
  const candidates = loaded.filter((m) => m.status === 'IN_TRANSIT');
  if (candidates.length > 1) return hold('MULTIPLE_CANDIDATES');
  if (candidates.length === 1) {
    const [m] = candidates;
    mockManifestStore.receiveByScale(
      m,
      { grossKg: grossKg!, tareKg: tareKg!, weighedAt: measuredAt!, scaleId: item.scaleId },
      MOCK_SCALE_USER,
    );
    mockManifestStore.save(mdb);
    return done({ result: 'MATCHED', manifestId: m.id });
  }
  // 4. 늦음: 실은 것 중 이미 입고된 인계서가 있으면 가장 최근 것에 경고만 남긴다
  const [received] = loaded.filter((m) => m.weighing).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (!received) return hold('NO_CANDIDATE');
  mockManifestStore.addLateWarning(received, item.messageId);
  mockManifestStore.save(mdb);
  return done({ result: 'LATE_IGNORED', manifestId: received.id });
}

function loadedOn(manifests: MockStoredManifest[], plate: string, processorId: number): MockStoredManifest[] {
  const ids = mockDispatchStore.loadedManifestIds(plate);
  return manifests.filter((m) => ids.includes(m.id) && m.processorId === processorId);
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
      const rows = loadDb().feed.filter((f) => f.processorId === params.processorId);
      const { page, nextCursor } = paginate(rows, params.cursor, params.size);
      return { items: page.map(({ id: _id, processorId: _p, ...item }) => item), nextCursor };
    });
  },

  listPending(params: ListPendingParams): Promise<PendingPage> {
    return delay(() => {
      requireProcessorId(params.processorId);
      const rows = loadDb().pending.filter(
        (p) => p.processorId === params.processorId && p.status === (params.status ?? 'PENDING'),
      );
      const { page, nextCursor } = paginate(rows, params.cursor, params.size);
      const candidates = mockManifestStore
        .load()
        .manifests.filter((m) => m.processorId === params.processorId && m.status === 'IN_TRANSIT')
        .sort((a, b) => a.id - b.id)
        .map(mockManifestStore.toSummary);
      return { items: page.map(({ discardMemo: _m, ...p }) => ({ ...p, candidates })), nextCursor };
    });
  },

  resolve(id: number, body: ResolveRequest): Promise<ManifestDetail> {
    return delay(() => {
      const db = loadDb();
      const { row, user } = pendingFor(db, id);
      const mdb = mockManifestStore.load();
      const m = mdb.manifests.find((x) => x.id === body.manifestId);
      if (!m) fail(400, 'INVALID_INPUT', `인계서 #${body.manifestId}가 없습니다.`);
      if (row.reason === 'INVALID_PAYLOAD' && (body.grossKg === null || body.tareKg === null))
        fail(400, 'INVALID_INPUT', '값 오류로 보류된 건은 총중량과 공차중량을 모두 입력해야 합니다.');
      const grossKg = body.grossKg ?? row.grossKg;
      const tareKg = body.tareKg ?? row.tareKg;
      if (grossKg === null || tareKg === null) fail(400, 'INVALID_INPUT', '총중량과 공차중량을 입력하세요.');
      if (grossKg < 0 || tareKg < 0) fail(400, 'INVALID_INPUT', '무게는 음수일 수 없습니다.');
      if (tareKg > grossKg) fail(400, 'INVALID_INPUT', '공차중량(tare)이 총중량(gross)보다 클 수 없습니다.');
      requirePending(row);
      if (m.processorId !== row.processorId)
        fail(409, 'ILLEGAL_TRANSITION', `인계서 #${m.id}의 처리 회사가 이 보류 건과 다릅니다.`);
      if (m.weighing) fail(409, 'ALREADY_WEIGHED', '이미 계근된 인계서입니다.');
      if (m.status !== 'IN_TRANSIT') fail(409, 'ILLEGAL_TRANSITION', `${m.status} 상태에서는 계근할 수 없습니다.`);

      const ownScale = SCALES.some((s) => s.id === row.scaleId && s.processorId === row.processorId);
      const measured = row.measuredAt !== null && !Number.isNaN(new Date(row.measuredAt).getTime());
      mockManifestStore.receiveByScale(
        m,
        {
          grossKg,
          tareKg,
          weighedAt: measured ? row.measuredAt! : toOffsetIso(new Date()),
          scaleId: ownScale ? row.scaleId : null, // 모르는 계근기는 가리킬 행이 없다
        },
        { id: user.id, name: user.name },
        `MQTT 계근 수동 매칭 (보류 #${row.id})`,
      );
      mockManifestStore.save(mdb);
      close(row, 'RESOLVED', user.id);
      row.resolvedManifestId = m.id;
      // 피드의 결과는 받을 때 값(PENDING)을 그대로 두고, 이어진 인계서만 채운다
      db.feed.filter((f) => f.pendingId === row.id).forEach((f) => (f.manifestId = m.id));
      saveDb(db);
      return mockManifestStore.toDetail(m, user);
    });
  },

  discard(id: number, body: DiscardRequest): Promise<void> {
    return delay(() => {
      const db = loadDb();
      const { row, user } = pendingFor(db, id);
      if (!body.memo?.trim()) fail(400, 'INVALID_INPUT', '폐기 사유(memo)를 입력하세요.');
      requirePending(row);
      close(row, 'DISCARDED', user.id);
      row.discardMemo = body.memo.trim();
      saveDb(db);
    });
  },

  // ── 화면 확인용 도구 (실제 API 아님) ──
  // 계근기가 메시지를 보낸 것처럼 매칭 규칙을 그대로 태운다. 조건에 맞는 차량이 없으면 null.
  simulate(processorId: number, kind: SimulateKind): FeedItem | null {
    const db = loadDb();
    const now = new Date();
    const scaleId = SCALES.find((s) => s.processorId === processorId)?.id ?? 0;
    const { manifests } = mockManifestStore.load();
    const plateWhere = (ok: (inTransit: number, weighed: number) => boolean) =>
      mockDispatchStore.plates.find((p) => {
        const loaded = loadedOn(manifests, p, processorId);
        return ok(loaded.filter((m) => m.status === 'IN_TRANSIT').length, loaded.filter((m) => m.weighing).length);
      });

    let raw: string | null = null;
    switch (kind) {
      case 'MATCHED': {
        const plate = plateWhere((n) => n === 1);
        if (plate) raw = reading({ scaleId, plate }, now);
        break;
      }
      case 'MULTIPLE_CANDIDATES': {
        const plate = plateWhere((n) => n > 1);
        if (plate) raw = reading({ scaleId, plate }, now);
        break;
      }
      case 'LATE_IGNORED': {
        const plate = plateWhere((n, weighed) => n === 0 && weighed > 0);
        if (plate) raw = reading({ scaleId, plate }, new Date(now.getTime() - 40 * 60_000));
        break;
      }
      case 'NO_CANDIDATE':
        raw = reading({ scaleId, plate: '99허0000' }, now);
        break;
      case 'UNKNOWN_SCALE':
        raw = reading({ scaleId: 99 }, now);
        break;
      case 'INVALID_PAYLOAD':
        raw = reading({ scaleId, grossKg: 14000, tareKg: 15200 }, now);
        break;
      case 'DUPLICATE_IGNORED': {
        const last = db.feed.filter((f) => f.processorId === processorId && f.netKg !== null).pop();
        if (last)
          raw = reading(
            {
              messageId: last.messageId,
              scaleId: last.scaleId!,
              plate: last.plate!,
              grossKg: 14000 + last.netKg!,
              measuredAt: last.measuredAt!,
            },
            now,
          );
        break;
      }
    }
    if (raw === null) return null;
    const { id: _id, processorId: _p, ...item } = ingest(db, processorId, raw, now);
    saveDb(db);
    return item;
  },

  // 다른 사용자가 먼저 폐기한 것처럼 만든다 → 이 화면의 매칭·폐기가 409 ALREADY_RESOLVED.
  simulateResolvedElsewhere(id: number): void {
    const db = loadDb();
    const row = db.pending.find((p) => p.id === id);
    if (!row || row.status !== 'PENDING') return;
    close(row, 'DISCARDED', 4);
    saveDb(db);
  },

  // 처리 회사가 다른 인계서 → 매칭하면 409 ILLEGAL_TRANSITION.
  foreignManifestId(processorId: number): number {
    return mockManifestStore.load().manifests.find((m) => m.processorId !== processorId && !m.weighing)!.id;
  },
};

export type SimulateKind = 'MATCHED' | PendingReason | 'DUPLICATE_IGNORED' | 'LATE_IGNORED';
