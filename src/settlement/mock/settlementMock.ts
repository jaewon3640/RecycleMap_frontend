// 정산 API 목(mock) 서버. VITE_USE_MOCK=true 일 때만 settlementApi.ts가 쓴다.
// 계약(w5-api-contract.md)의 부호·권한·멱등·초과 지급·실행 중 규칙과 오류 응답을 흉내 낸다.
// 원장은 W3 목 저장소의 PROCESSED 인계서와 계근 순중량으로 만든다.
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import type { CompanyRef, CompanyRole, ManifestErrorCode, ManifestUser } from '../../manifest/types';
import { loadManifestUser } from '../../manifest/session';
import { toOffsetIso } from '../../manifest/labels';
import {
  MOCK_SETTLEMENT_STORAGE_KEY,
  mockManifestStore,
  type MockStoredManifest,
} from '../../manifest/mock/mockServer';
import { MAX_MEMO, MAX_WON, currentPeriod, kstDate, shiftPeriod } from '../labels';
import type {
  AdjustmentRequest,
  BalanceHistoryParams,
  BalanceHistoryPoint,
  BalanceSource,
  CompanyBalance,
  CreateUnitPriceRequest,
  LedgerEntry,
  LedgerPage,
  LedgerType,
  ListLedgerParams,
  MoneyRequest,
  MoneyResponse,
  ReconcileResult,
  RunResult,
  SettlementErrorCode,
  SettlementRun,
  SettlementSummary,
  UnitPrice,
} from '../types';
import { LEDGER_TYPES } from '../types';

// ───────────── 저장소 ─────────────
interface StoredPrice {
  id: number;
  wasteTypeId: number;
  partyRole: CompanyRole;
  pricePerTon: number;
  validFrom: string;
}

interface StoredLedger {
  id: number;
  companyId: number;
  type: LedgerType;
  amount: number;
  manifestId: number | null;
  period: string;
  memo: string | null;
  createdAt: string;
  unitPrice?: number; // CHARGE 행에만. 클레임 조정액을 정산 때의 단가로 계산한다(응답에는 넣지 않음)
}

interface SettlementDb {
  seq: number;
  prices: StoredPrice[];
  ledger: StoredLedger[];
  runs: SettlementRun[];
  locks: Record<string, number>; // 기간별 "실행 중"이 끝나는 시각(ms). 새로고침으로 잡이 끊겨도 저절로 풀린다
  snapshot: Record<number, { balance: number; updatedAt: string }>;
  source: BalanceSource; // 잔액 API가 읽는 곳. 백엔드 실험 2단계 이후를 흉내 내 기본은 SNAPSHOT
  idempotency: Record<string, { hash: string; response: { ledgerIds: number[] } }>;
  failNextRun?: boolean; // 다음 정산 실행이 500으로 끝난다
  loseNextResponse: boolean; // 다음 지급·입금·조정을 반영한 뒤 응답만 잃어버린다
}

// 지급·입금·조정 요청 기록(확인용). Playwright와 화면 아래 표에서 멱등 키를 볼 때 쓴다.
export interface MockMoneyRequest {
  path: string;
  key: string;
  body: string;
  result: string;
}
const REQUEST_LOG_KEY = 'mockSettlementRequests';

const LATENCY_MS = 250;
const RUN_MS = 900;
const MAX_HISTORY_MONTHS = 24; // §2c
const DEFAULT_HISTORY_MONTHS = 12; // §2c

function fail(status: number, code: SettlementErrorCode | ManifestErrorCode | 'UNAUTHORIZED' | 'SERVER_ERROR', message: string): never {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  throw new AxiosError(message, `ERR_${status}`, config, null, {
    status,
    statusText: code,
    data: { code, message },
    headers: {},
    config,
  });
}

function delay<T>(fn: () => T, ms = LATENCY_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        resolve(fn());
      } catch (e) {
        reject(e);
      }
    }, ms);
  });
}

function currentUser(): ManifestUser {
  const u = loadManifestUser();
  if (!u) fail(401, 'UNAUTHORIZED', '로그인이 필요합니다.');
  return u;
}

function requireAdmin(): ManifestUser {
  const u = currentUser();
  if (u.role !== 'ADMIN') fail(403, 'ACCESS_DENIED', '정산 관리는 관리자만 할 수 있습니다.');
  return u;
}

function requirePeriod(period: unknown): asserts period is string {
  if (typeof period !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period))
    fail(400, 'INVALID_INPUT', '기간은 YYYY-MM 형식입니다.');
}

// 서버와 같은 순서와 문장: 상한 → 원 단위 정수
function requireWon(value: unknown, field: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(400, 'INVALID_INPUT', `${field} 는 필수입니다.`);
  if (Math.abs(value) > MAX_WON) fail(400, 'INVALID_INPUT', `${field} 가 너무 큽니다.`);
  if (!Number.isInteger(value)) fail(400, 'INVALID_INPUT', `${field} 는 원 단위 정수여야 합니다.`);
}

function requireMemo(memo: string | null): void {
  if (memo !== null && memo.length > MAX_MEMO) fail(400, 'INVALID_INPUT', `memo 는 ${MAX_MEMO}자 이하입니다.`);
}

function companyRef(id: number): CompanyRef {
  const c = mockManifestStore.companies.find((x) => x.id === id)!;
  return { id: c.id, name: c.name, role: c.role };
}

// ───────────── 정산 계산 ─────────────
// round(netKg / 1000 × 단가), HALF_UP. netKg는 소수 첫째 자리까지라 10배 한 정수로 계산해 부동소수점 오차를 피한다.
function amountOf(netKg: number, pricePerTon: number): number {
  return Math.floor((Math.round(netKg * 10) * pricePerTon + 5_000) / 10_000);
}

// valid_from ≤ 처리 날짜인 것 중 가장 최근 단가
function priceAt(db: SettlementDb, wasteTypeId: number, role: CompanyRole, date: string): number | null {
  const hits = db.prices
    .filter((p) => p.wasteTypeId === wasteTypeId && p.partyRole === role && p.validFrom <= date)
    .sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  return hits[0]?.pricePerTon ?? null;
}

function processedDate(m: MockStoredManifest): string | null {
  const at = m.history.find((h) => h.to === 'PROCESSED')?.at;
  return m.status === 'PROCESSED' && at ? kstDate(at) : null;
}

function append(db: SettlementDb, row: Omit<StoredLedger, 'id'>): number {
  const id = db.seq++;
  db.ledger.push({ id, ...row });
  const snap = db.snapshot[row.companyId];
  db.snapshot[row.companyId] = { balance: (snap?.balance ?? 0) + row.amount, updatedAt: row.createdAt };
  return id;
}

// 재실행 멱등: 이미 있는 (인계서, 회사, 종류) 행은 다시 쓰지 않는다. 세 단가가 모두 있어야 정산한다.
function settle(db: SettlementDb, period: string, at: string): Omit<RunResult, 'elapsedMs'> {
  const rerun = db.runs.some((r) => r.period === period);
  const startedAt = at;
  const skipped: RunResult['skipped'] = [];
  let manifestCount = 0;
  for (const m of mockManifestStore.load().manifests) {
    const date = processedDate(m);
    if (!date?.startsWith(period) || !m.weighing || m.transporterId === null) continue;
    const parties: Array<[number, CompanyRole, LedgerType, 1 | -1]> = [
      [m.emitterId, 'EMITTER', 'CHARGE', 1],
      [m.transporterId, 'TRANSPORTER', 'PAYABLE', -1],
      [m.processorId, 'PROCESSOR', 'PAYABLE', -1],
    ];
    const prices = parties.map(([, role]) => priceAt(db, m.wasteTypeId, role, date));
    const settled = db.ledger.some((l) => l.manifestId === m.id);
    if (!settled && prices.some((p) => p === null)) {
      skipped.push({ manifestId: m.id, reason: 'NO_UNIT_PRICE' });
      continue;
    }
    manifestCount += 1;
    if (settled) continue;
    parties.forEach(([companyId, , type, sign], i) =>
      append(db, {
        companyId,
        type,
        amount: sign * amountOf(m.weighing!.netKg, prices[i]!),
        manifestId: m.id,
        period,
        memo: null,
        createdAt: at,
        ...(type === 'CHARGE' ? { unitPrice: prices[i]! } : {}),
      }),
    );
  }
  recordRun(db, { period, status: 'DONE', manifestCount, startedAt, finishedAt: at });
  const ledgerCount = db.ledger.filter((l) => l.period === period && l.manifestId !== null).length;
  return { period, status: 'DONE', manifestCount, ledgerCount, skipped, rerun };
}

// 실행 기록은 기간마다 한 줄. 실패한 기록만 있어도 다음 실행은 rerun: true다
function recordRun(db: SettlementDb, run: SettlementRun): void {
  db.runs = [...db.runs.filter((r) => r.period !== run.period), run];
}

function balanceOf(db: SettlementDb, companyId: number): number {
  return db.ledger.filter((l) => l.companyId === companyId).reduce((s, l) => s + l.amount, 0);
}

// 그 달 말까지의 누적 잔액. 요약의 closingBalance와 월별 추이가 같은 값을 쓴다.
function closingBalanceOf(db: SettlementDb, companyId: number, period: string): number {
  return db.ledger
    .filter((l) => l.companyId === companyId && l.period <= period)
    .reduce((s, l) => s + l.amount, 0);
}

// ───────────── 시드: 단가, 지난 9개월 정산, 일부 지급·입금 ─────────────
function seed(): SettlementDb {
  const now = currentPeriod();
  const old = `${shiftPeriod(now, -12)}-01`;
  const db: SettlementDb = {
    seq: 1,
    prices: [],
    ledger: [],
    runs: [],
    locks: {},
    snapshot: {},
    source: 'SNAPSHOT',
    idempotency: {},
    loseNextResponse: false,
  };
  // [배출, 운반, 처리] 원/톤. 폐지는 처리 단가를 비워 두어 skipped를 볼 수 있다.
  const table: Record<number, [number, number, number | null]> = {
    1: [180_000, 50_000, 90_000],
    2: [210_000, 55_000, 110_000],
    3: [120_000, 45_000, 50_000],
    4: [90_000, 40_000, 30_000],
    5: [70_000, 30_000, null],
  };
  const roles: CompanyRole[] = ['EMITTER', 'TRANSPORTER', 'PROCESSOR'];
  let priceId = 1;
  Object.entries(table).forEach(([wasteTypeId, prices]) =>
    prices.forEach((pricePerTon, i) => {
      if (pricePerTon !== null)
        db.prices.push({ id: priceId++, wasteTypeId: Number(wasteTypeId), partyRole: roles[i], pricePerTon, validFrom: old });
    }),
  );
  // 단가 인상 이력: 두 달 전부터 폐합성수지 배출 단가
  db.prices.push({
    id: priceId++,
    wasteTypeId: 1,
    partyRole: 'EMITTER',
    pricePerTon: 190_000,
    validFrom: `${shiftPeriod(now, -2)}-01`,
  });

  // 지난달까지는 다음 달 1일에 정산하고, 그다음 날 일부를 주고받은 것으로 둔다. 이번 달은 아직 정산 전.
  const settledRatio: Record<number, number> = { 2: 0.6, 1: 0 }; // 그보다 앞은 전액
  for (const back of [9, 8, 7, 6, 5, 4, 3, 2, 1]) {
    const ratio = settledRatio[back] ?? 1;
    const period = shiftPeriod(now, -back);
    const next = shiftPeriod(period, 1);
    // 오늘이 1일 이른 시각이어도 미래 시각이 되지 않게 한다
    const clamp = (iso: string) => toOffsetIso(new Date(Math.min(new Date(iso).getTime(), Date.now())));
    settle(db, period, clamp(`${next}-01T02:00:00+09:00`));
    const at = clamp(`${next}-02T11:00:00+09:00`);
    const sums = new Map<number, number>();
    db.ledger.filter((l) => l.period === period).forEach((l) => sums.set(l.companyId, (sums.get(l.companyId) ?? 0) + l.amount));
    sums.forEach((sum, companyId) => {
      const amount = Math.round((-sum * ratio) / 1000) * 1000;
      const capped = ratio === 1 ? -sum : amount;
      if (capped === 0) return;
      append(db, {
        companyId,
        type: capped > 0 ? 'PAYMENT' : 'RECEIPT',
        amount: capped,
        manifestId: null,
        period,
        memo: `${Number(period.slice(5))}월 ${capped > 0 ? '지급' : '입금'}`,
        createdAt: at,
      });
    });
  }
  return db;
}

function loadDb(): SettlementDb {
  const raw = sessionStorage.getItem(MOCK_SETTLEMENT_STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as SettlementDb;
    } catch {
      /* 손상되면 새로 시드 */
    }
  }
  const db = seed();
  saveDb(db);
  return db;
}

function saveDb(db: SettlementDb): void {
  sessionStorage.setItem(MOCK_SETTLEMENT_STORAGE_KEY, JSON.stringify(db));
}

function isRunning(db: SettlementDb, period: string): boolean {
  return (db.locks[period] ?? 0) > Date.now();
}

function toEntry(l: StoredLedger): LedgerEntry {
  const { companyId, unitPrice: _unitPrice, ...rest } = l;
  return { ...rest, company: companyRef(companyId) };
}

function toPrice(p: StoredPrice): UnitPrice {
  const { wasteTypeId, ...rest } = p;
  return { ...rest, wasteType: mockManifestStore.wasteTypes.find((w) => w.id === wasteTypeId)! };
}

// ───────────── 멱등 처리 ─────────────
function logRequest(entry: MockMoneyRequest): void {
  const log = readMockMoneyRequests();
  log.push(entry);
  sessionStorage.setItem(REQUEST_LOG_KEY, JSON.stringify(log.slice(-50)));
}

export function readMockMoneyRequests(): MockMoneyRequest[] {
  return JSON.parse(sessionStorage.getItem(REQUEST_LOG_KEY) ?? '[]') as MockMoneyRequest[];
}

// 같은 키·같은 요청이면 처음 응답을 그대로(replayed만 true), 같은 키·다른 요청이면 409.
// 성공한 요청만 기록한다: 실패는 원장을 바꾸지 않으므로 금액을 고쳐 같은 키로 다시 보낼 수 있다.
function idempotent(
  path: string,
  key: string,
  body: unknown,
  validate: () => void,
  apply: (db: SettlementDb, at: string) => number[],
): Promise<MoneyResponse> {
  const json = JSON.stringify(body);
  return delay(() => {
    try {
      requireAdmin();
      if (!key?.trim() || key.length > 100) fail(400, 'INVALID_INPUT', 'Idempotency-Key 헤더가 필요합니다 (100자 이하).');
      validate();
      const db = loadDb();
      const hash = `${path} ${json}`;
      const before = db.idempotency[key];
      if (before) {
        if (before.hash !== hash) fail(409, 'IDEMPOTENCY_KEY_REUSED', '같은 Idempotency-Key 로 다른 요청이 이미 처리되었습니다.');
        logRequest({ path, key, body: json, result: '200 replayed' });
        return { ...before.response, replayed: true };
      }
      const ledgerIds = apply(db, toOffsetIso(new Date()));
      db.idempotency[key] = { hash, response: { ledgerIds } };
      const lost = db.loseNextResponse;
      db.loseNextResponse = false;
      saveDb(db);
      if (lost) throw new AxiosError('Network Error', 'ERR_NETWORK');
      logRequest({ path, key, body: json, result: 'ok' });
      return { ledgerIds, replayed: false };
    } catch (e) {
      const code = (e as AxiosError<{ code?: string }>).response?.data?.code ?? 'NETWORK';
      logRequest({ path, key, body: json, result: code });
      throw e;
    }
  });
}

// 지급(+)과 입금(−)은 대상 역할과 부호만 다르다
function moveMoney(kind: 'payments' | 'receipts', period: string, body: MoneyRequest, key: string) {
  const isPayment = kind === 'payments';
  return idempotent(
    `/api/settlements/${period}/${kind}`,
    key,
    body,
    () => {
      requirePeriod(period);
      if (!Array.isArray(body.items) || body.items.length === 0) fail(400, 'INVALID_INPUT', 'items는 비어 있을 수 없습니다.');
      for (const it of body.items) {
        const c = mockManifestStore.companies.find((x) => x.id === it.companyId);
        if (!c) fail(400, 'INVALID_INPUT', `회사 #${it.companyId}가 없습니다.`);
        if ((c.role !== 'EMITTER') !== isPayment)
          fail(400, 'INVALID_INPUT', isPayment ? '지급은 운반·처리 회사만 됩니다.' : '입금은 배출 회사만 됩니다.');
        requireWon(it.amount, 'amount');
        if (it.amount <= 0) fail(400, 'INVALID_INPUT', 'amount 는 0보다 커야 합니다.');
        requireMemo(it.memo);
      }
    },
    (db, at) => {
      // 한 요청에 같은 회사가 여러 번 있으면 합쳐서 비교한다. 하나라도 넘으면 아무것도 쓰지 않는다.
      const totals = new Map<number, number>();
      body.items.forEach((it) => totals.set(it.companyId, (totals.get(it.companyId) ?? 0) + it.amount));
      totals.forEach((total, companyId) => {
        const balance = balanceOf(db, companyId);
        const limit = Math.max(0, isPayment ? -balance : balance);
        if (total > limit)
          fail(409, 'OVERPAYMENT', `회사 ${companyId} 의 잔액 ${balance}원을 넘는 금액입니다.`);
      });
      return body.items.map((it) =>
        append(db, {
          companyId: it.companyId,
          type: isPayment ? 'PAYMENT' : 'RECEIPT',
          amount: isPayment ? it.amount : -it.amount,
          manifestId: null,
          period,
          memo: it.memo,
          createdAt: at,
        }),
      );
    },
  );
}

// ───────────── 클레임 목(src/discrepancy/mock)이 쓰는 저장소 접근 ─────────────
export const mockSettlementStore = {
  // 인계서의 정산(CHARGE 원장). 정산 전이면 null
  chargeOf(manifestId: number): { period: string; unitPrice: number } | null {
    const row = loadDb().ledger.find((l) => l.manifestId === manifestId && l.type === 'CHARGE');
    return row?.unitPrice === undefined ? null : { period: row.period, unitPrice: row.unitPrice };
  },
  // 인계서가 정산에 들어갈 달(처리를 끝낸 달). 처리 전이면 null
  expectedPeriodOf(manifestId: number): string | null {
    const m = mockManifestStore.load().manifests.find((x) => x.id === manifestId);
    return (m && processedDate(m)?.slice(0, 7)) ?? null;
  },
  // 클레임 수락의 조정 원장. 조정 API와 같은 멱등 기록을 써서 같은 키로는 한 번만 만든다
  adjustOnce(key: string, body: AdjustmentRequest, at: string): number {
    const db = loadDb();
    const before = db.idempotency[key];
    if (before) return before.response.ledgerIds[0];
    const id = append(db, { ...body, type: 'ADJUST', manifestId: null, createdAt: at });
    db.idempotency[key] = { hash: `/api/settlements/adjustments ${JSON.stringify(body)}`, response: { ledgerIds: [id] } };
    saveDb(db);
    return id;
  },
};

// ───────────── API 흉내 ─────────────
export const settlementMock = {
  listUnitPrices(): Promise<UnitPrice[]> {
    return delay(() => {
      const u = currentUser();
      return loadDb()
        .prices.filter((p) => u.role === 'ADMIN' || p.partyRole === u.company?.role)
        .map(toPrice);
    });
  },

  createUnitPrice(body: CreateUnitPriceRequest): Promise<UnitPrice> {
    return delay(() => {
      requireAdmin();
      if (!mockManifestStore.wasteTypes.some((w) => w.id === body.wasteTypeId))
        fail(400, 'INVALID_INPUT', '폐기물 종류를 선택하세요.');
      if (!['EMITTER', 'TRANSPORTER', 'PROCESSOR'].includes(body.partyRole)) fail(400, 'INVALID_INPUT', '역할을 선택하세요.');
      requireWon(body.pricePerTon, 'pricePerTon');
      if (body.pricePerTon < 0) fail(400, 'INVALID_INPUT', 'pricePerTon 은 음수일 수 없습니다.'); // 0원은 된다
      if (!/^\d{4}-\d{2}-\d{2}$/.test(body.validFrom ?? '')) fail(400, 'INVALID_INPUT', '적용 시작일을 입력하세요.');
      const db = loadDb();
      if (
        db.prices.some(
          (p) => p.wasteTypeId === body.wasteTypeId && p.partyRole === body.partyRole && p.validFrom === body.validFrom,
        )
      )
        fail(409, 'DUPLICATE_PRICE', '같은 폐기물 종류 · 역할 · 적용일의 단가가 이미 있습니다.');
      const p: StoredPrice = { ...body, id: Math.max(0, ...db.prices.map((x) => x.id)) + 1 };
      db.prices.push(p);
      saveDb(db);
      return toPrice(p);
    });
  },

  // 시작할 때 "실행 중"을 저장하고 잠시 뒤 끝낸다 → 그 사이의 두 번째 실행은 409 SETTLEMENT_RUNNING
  async run(period: string): Promise<RunResult> {
    const started = performance.now();
    await delay(() => {
      requireAdmin();
      requirePeriod(period);
      if (period > currentPeriod()) fail(400, 'INVALID_INPUT', '미래 달은 정산할 수 없습니다.');
      const db = loadDb();
      if (isRunning(db, period)) fail(409, 'SETTLEMENT_RUNNING', '같은 기간의 정산이 이미 실행 중입니다.');
      db.locks[period] = Date.now() + RUN_MS + 1_000;
      saveDb(db);
    }, 50);
    return delay(() => {
      const db = loadDb();
      const at = toOffsetIso(new Date());
      delete db.locks[period];
      if (db.failNextRun) {
        db.failNextRun = false;
        const settled = new Set(db.ledger.flatMap((l) => (l.period === period && l.manifestId !== null ? [l.manifestId] : [])));
        recordRun(db, { period, status: 'FAILED', manifestCount: settled.size, startedAt: at, finishedAt: at });
        saveDb(db);
        fail(500, 'SERVER_ERROR', '서버 내부 오류가 발생했습니다.');
      }
      const result = settle(db, period, at);
      saveDb(db);
      return { ...result, elapsedMs: Math.round(performance.now() - started) };
    }, RUN_MS);
  },

  listRuns(): Promise<SettlementRun[]> {
    return delay(() => {
      requireAdmin();
      const db = loadDb();
      const rows = db.runs.map((r) =>
        isRunning(db, r.period) ? { ...r, status: 'RUNNING' as const, finishedAt: null } : r,
      );
      Object.keys(db.locks)
        .filter((p) => isRunning(db, p) && !rows.some((r) => r.period === p))
        .forEach((period) =>
          rows.push({ period, status: 'RUNNING', manifestCount: 0, startedAt: toOffsetIso(new Date()), finishedAt: null }),
        );
      return rows.sort((a, b) => b.period.localeCompare(a.period));
    });
  },

  listLedger(params: ListLedgerParams): Promise<LedgerPage> {
    return delay(() => {
      const u = currentUser();
      const size = params.size ?? 20;
      if (!Number.isInteger(size) || size < 1 || size > 100) fail(400, 'INVALID_INPUT', 'size 는 1 이상 100 이하입니다.');
      if (params.period) requirePeriod(params.period);
      if (params.type && !LEDGER_TYPES.includes(params.type)) fail(400, 'INVALID_INPUT', '없는 원장 종류입니다.');
      const companyId = u.role === 'ADMIN' ? params.companyId : u.company!.id;
      const after = params.cursor ? Number(atob(params.cursor)) : Infinity;
      const rows = loadDb()
        .ledger.filter((l) => companyId === undefined || l.companyId === companyId)
        .filter((l) => !params.period || l.period === params.period)
        .filter((l) => !params.type || l.type === params.type)
        .filter((l) => l.id < after)
        .sort((a, b) => b.id - a.id);
      const page = rows.slice(0, size);
      return {
        items: page.map(toEntry),
        nextCursor: rows.length > size ? btoa(String(page[page.length - 1].id)) : null,
      };
    });
  },

  listBalances(companyId?: number): Promise<CompanyBalance[]> {
    return delay(() => {
      const u = currentUser();
      const db = loadDb();
      const only = u.role === 'ADMIN' ? companyId : u.company!.id;
      // 원장 행이 있는 회사만. 회사를 지정했으면 행이 없어도 0으로 준다.
      const ids = only === undefined ? [...new Set(db.ledger.map((l) => l.companyId))].sort((a, b) => a - b) : [only];
      const known = ids.filter((id) => mockManifestStore.companies.some((c) => c.id === id)); // 없는 회사는 빈 목록
      return known.map((id) => ({
        company: companyRef(id),
        balance: db.source === 'SNAPSHOT' ? db.snapshot[id]?.balance ?? 0 : balanceOf(db, id),
        source: db.source,
        asOf: (db.source === 'SNAPSHOT' && db.snapshot[id]?.updatedAt) || toOffsetIso(new Date()),
      }));
    });
  },

  // §2c: from~to의 모든 달을 오래된 순서로 준다. 원장이 없는 달은 직전 누적 잔액, 첫 원장 전은 0이다
  // from·to를 둘 다 생략하면 이번 달까지 최근 12개월. 하나만 생략하면 400이다
  balanceHistory(params: BalanceHistoryParams): Promise<BalanceHistoryPoint[]> {
    return delay(() => {
      const u = currentUser();
      const id = u.role === 'ADMIN' ? params.companyId : u.company!.id;
      let { from, to } = params;
      if (from === undefined && to === undefined) {
        to = currentPeriod();
        from = shiftPeriod(to, 1 - DEFAULT_HISTORY_MONTHS);
      }
      requirePeriod(from);
      requirePeriod(to);
      if (from > to) fail(400, 'INVALID_INPUT', 'from은 to보다 늦을 수 없습니다.');
      if (to >= shiftPeriod(from, MAX_HISTORY_MONTHS))
        fail(400, 'INVALID_INPUT', `기간은 최대 ${MAX_HISTORY_MONTHS}개월까지 조회할 수 있습니다.`);
      if (id === undefined) fail(400, 'INVALID_INPUT', 'companyId 는 필수입니다.');
      const db = loadDb();
      const points: BalanceHistoryPoint[] = [];
      for (let p = from; p <= to; p = shiftPeriod(p, 1))
        points.push({ period: p, closingBalance: closingBalanceOf(db, id, p) });
      return points;
    });
  },

  summary(period: string): Promise<SettlementSummary> {
    return delay(() => {
      requireAdmin();
      requirePeriod(period);
      const db = loadDb();
      const manifests = new Map(mockManifestStore.load().manifests.map((m) => [m.id, m]));
      const ledger = db.ledger.filter((l) => l.period === period);
      // §2c: 그 달 원장이 없어도 누적 잔액이 남은 회사는 넣는다
      const rows = [...new Set(db.ledger.map((l) => l.companyId))]
        .filter((id) => ledger.some((l) => l.companyId === id) || closingBalanceOf(db, id, period) !== 0)
        .sort((a, b) => a - b)
        .map((id) => {
          const mine = ledger.filter((l) => l.companyId === id);
          const sum = (type: LedgerType) => mine.filter((l) => l.type === type).reduce((s, l) => s + l.amount, 0);
          const netKg = [...new Set(mine.flatMap((l) => (l.manifestId === null ? [] : [l.manifestId])))].reduce(
            (s, mid) => s + (manifests.get(mid)?.weighing?.netKg ?? 0),
            0,
          );
          return {
            company: companyRef(id),
            netKg: Math.round(netKg * 10) / 10,
            charge: sum('CHARGE'),
            payable: sum('PAYABLE'),
            paid: sum('PAYMENT'),
            received: sum('RECEIPT'),
            adjust: sum('ADJUST'),
            balance: mine.reduce((s, l) => s + l.amount, 0), // 이 기간 행만의 합
            closingBalance: closingBalanceOf(db, id, period),
          };
        });
      const charge = rows.reduce((s, r) => s + r.charge, 0);
      const payable = rows.reduce((s, r) => s + r.payable, 0);
      return { period, rows, totals: { charge, payable, platformMargin: charge + payable } };
    });
  },

  payments: (period: string, body: MoneyRequest, key: string) => moveMoney('payments', period, body, key),
  receipts: (period: string, body: MoneyRequest, key: string) => moveMoney('receipts', period, body, key),

  adjust(body: AdjustmentRequest, key: string): Promise<MoneyResponse> {
    return idempotent(
      '/api/settlements/adjustments',
      key,
      body,
      () => {
        requirePeriod(body.period);
        if (!mockManifestStore.companies.some((c) => c.id === body.companyId)) fail(400, 'INVALID_INPUT', '회사를 선택하세요.');
        requireWon(body.amount, 'amount');
        if (body.amount === 0) fail(400, 'INVALID_INPUT', 'amount 는 0일 수 없습니다.');
        if (!body.memo?.trim()) fail(400, 'INVALID_INPUT', 'memo 는 필수입니다.');
        requireMemo(body.memo);
      },
      (db, at) => [append(db, { ...body, type: 'ADJUST', manifestId: null, createdAt: at })],
    );
  },

  reconcile(): Promise<ReconcileResult> {
    return delay(() => {
      requireAdmin();
      const db = loadDb();
      const ids = [...new Set([...db.ledger.map((l) => l.companyId), ...Object.keys(db.snapshot).map(Number)])].sort(
        (a, b) => a - b,
      );
      const mismatches: ReconcileResult['mismatches'] = [];
      for (const companyId of ids) {
        const ledgerSum = balanceOf(db, companyId);
        const snapshot = db.snapshot[companyId]?.balance ?? 0;
        if (ledgerSum === snapshot) continue;
        db.snapshot[companyId] = { balance: ledgerSum, updatedAt: toOffsetIso(new Date()) };
        mismatches.push({ companyId, ledgerSum, snapshot, fixed: true });
      }
      saveDb(db);
      return { checked: ids.length, mismatches };
    });
  },

  // ── 화면 확인용 도구 (실제 API 아님) ──
  // 다른 관리자가 먼저 실행한 것처럼 8초 동안 "실행 중"으로 둔다 → 실행하면 409 SETTLEMENT_RUNNING
  simulateRunning(period: string): void {
    const db = loadDb();
    db.locks[period] = Date.now() + 8_000;
    saveDb(db);
  },

  // 다음 정산 실행이 500으로 끝나고 실행 기록은 FAILED로 남는다
  simulateRunFailure(): void {
    const db = loadDb();
    db.failNextRun = true;
    saveDb(db);
  },

  // 다음 지급·입금·조정은 반영되지만 응답이 오지 않는다 → 같은 키로 다시 보내면 replayed: true
  simulateLostResponse(): void {
    const db = loadDb();
    db.loseNextResponse = true;
    saveDb(db);
  },

  // 스냅샷 두 곳을 원장과 어긋나게 만든다 → 대사가 찾아 고친다
  simulateMismatch(): void {
    const db = loadDb();
    [20, 10].forEach((id, i) => {
      const s = db.snapshot[id];
      if (s) s.balance += i === 0 ? 50_000 : -30_000;
    });
    saveDb(db);
  },
};
