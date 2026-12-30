// 계근 대사·SPC·클레임 API 목(mock) 서버. VITE_USE_MOCK=true 일 때만 discrepancyApi.ts가 쓴다.
// 계약(w6-api-contract.md)의 판정 규칙·권한·상태·오류 응답을 흉내 낸다.
// 오차는 인계서 목의 계근에서, 조정액은 정산 목의 원장에서 나온다. 여기에 가짜 무게나 금액을 따로 두지 않는다.
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import type { ManifestErrorCode, ManifestUser } from '../../manifest/types';
import { loadManifestUser } from '../../manifest/session';
import { toOffsetIso } from '../../manifest/labels';
import { MOCK_DISCREPANCY_STORAGE_KEY, mockManifestStore } from '../../manifest/mock/mockServer';
import { mockSettlementStore } from '../../settlement/mock/settlementMock';
import { currentPeriod, kstDate, shiftPeriod } from '../../settlement/labels';
import { BASELINE_N, MAX_CLAIMED_KG, MAX_TEXT } from '../labels';
import type {
  Claim,
  ClaimStatus,
  CreateClaimRequest,
  Discrepancy,
  DiscrepancyErrorCode,
  DiscrepancyMethod,
  DiscrepancyRun,
  DiscrepancyRunResult,
  DiscrepancyStatus,
  ListClaimsParams,
  ListDiscrepanciesParams,
  Page,
  SpcBaseline,
  SpcChartData,
  SpcPoint,
  SpcSummaryRow,
} from '../types';

const TOLERANCE = 0.1;
const RUN_LENGTH = 8;

const LATENCY_MS = 250;
const RUN_MS = 900;
const MAX_MONTHS = 24; // W5 §2c
const DEFAULT_MONTHS = 12;
const METHODS: DiscrepancyMethod[] = ['FIXED', 'SPC_RULE1', 'SPC_RULE2'];
const STATUSES: DiscrepancyStatus[] = ['OPEN', 'CLAIMED', 'RESOLVED', 'DISMISSED'];
const CLAIM_STATUSES: ClaimStatus[] = ['OPEN', 'ACCEPTED', 'REJECTED'];

// ───────────── 저장소 ─────────────
type StoredDiscrepancy = Omit<Discrepancy, 'generatorName'>;
interface StoredClaim {
  id: number;
  discrepancyId: number;
  claimedKg: number;
  reason: string;
  status: ClaimStatus;
  decidedBy: number | null;
  decidedAt: string | null;
  decisionMemo: string | null;
  adjustLedgerId: number | null;
  createdBy: number;
  createdAt: string;
  version: number;
}

interface DiscrepancyDb {
  seq: number;
  rows: StoredDiscrepancy[];
  claims: StoredClaim[];
  runs: DiscrepancyRun[];
  locks: Record<string, number>; // 기간별 "실행 중"이 끝나는 시각(ms)
  failNextRun?: boolean;
  conflictNextDecision?: boolean;
}

function fail(
  status: number,
  code: DiscrepancyErrorCode | ManifestErrorCode | 'UNAUTHORIZED' | 'SERVER_ERROR',
  message: string,
): never {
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

// ───────────── 권한 · 입력 검사 ─────────────
function currentUser(): ManifestUser {
  const u = loadManifestUser();
  if (!u) fail(401, 'UNAUTHORIZED', '로그인이 필요합니다.');
  return u;
}

function requireAdmin(): ManifestUser {
  const u = currentUser();
  if (u.role !== 'ADMIN') fail(403, 'ACCESS_DENIED', '관리자만 할 수 있습니다.');
  return u;
}

// ADMIN 또는 배출 회사. 운반·처리 회사는 볼 수 없다
function requireViewer(): ManifestUser {
  const u = currentUser();
  if (u.role !== 'ADMIN' && u.role !== 'EMITTER_STAFF') fail(403, 'ACCESS_DENIED', '권한이 없습니다.');
  return u;
}

function requirePeriod(period: unknown, field = 'period'): asserts period is string {
  if (typeof period !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period))
    fail(400, 'INVALID_INPUT', `${field} 는 YYYY-MM 형식이어야 합니다.`);
  // 실행과 조회가 같은 규칙이다(§4c-5)
  if (period > currentPeriod()) fail(400, 'INVALID_INPUT', `${field} 는 미래 달일 수 없습니다.`);
}

function requireText(value: unknown, field: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) fail(400, 'INVALID_INPUT', `${field} 는 필수입니다.`);
  checkLength(text, field);
  return text;
}

function checkLength(text: string, field: string): void {
  if (text.length > MAX_TEXT) fail(400, 'INVALID_INPUT', `${field} 는 ${MAX_TEXT}자 이하입니다.`);
}

function paginate<T>(rows: T[], page = 0, size = 20): Page<T> {
  if (!Number.isInteger(page) || page < 0) fail(400, 'INVALID_INPUT', 'page 는 0 이상입니다.');
  if (!Number.isInteger(size) || size < 1 || size > 100) fail(400, 'INVALID_INPUT', 'size 는 1 이상 100 이하입니다.');
  return {
    items: rows.slice(page * size, (page + 1) * size),
    page,
    size,
    totalElements: rows.length,
    totalPages: Math.ceil(rows.length / size),
  };
}

// ───────────── 판정 (§2) ─────────────
interface Measured {
  manifestId: number;
  generatorId: number;
  period: string;
  measuredAt: string;
  declaredKg: number;
  netKg: number;
  e: number;
}

// 절댓값을 반올림한 뒤 부호를 붙인다(HALF_UP). Math.round는 음수의 .5를 0 쪽으로 보낸다
function halfUp(value: number, scale: number): number {
  return (Math.sign(value) * Math.floor(Math.abs(value) * scale + 0.5 + 1e-9)) / scale;
}

// 대상 인계서: 계근이 있고 RECEIVED·PROCESSED. 계근 시각 오름차순
function measured(): Measured[] {
  return mockManifestStore
    .load()
    .manifests.flatMap((m) =>
      m.weighing && (m.status === 'RECEIVED' || m.status === 'PROCESSED') && m.declaredKg > 0
        ? [
            {
              manifestId: m.id,
              generatorId: m.emitterId,
              period: kstDate(m.weighing.weighedAt).slice(0, 7),
              measuredAt: m.weighing.weighedAt,
              declaredKg: m.declaredKg,
              netKg: m.weighing.netKg,
              e: halfUp((m.weighing.netKg - m.declaredKg) / m.declaredKg, 10_000),
            },
          ]
        : [],
    )
    .sort((a, b) => Date.parse(a.measuredAt) - Date.parse(b.measuredAt) || a.manifestId - b.manifestId);
}

// 배출자 한 곳의 I-MR 관리도. 한계는 기준 구간(처음 20건)으로만 계산하고, 기준 구간 안의 점도 판정한다
function judge(rows: Measured[]): { baseline: SpcBaseline | null; points: SpcPoint[] } {
  const base = rows.slice(0, BASELINE_N).map((r) => r.e);
  let baseline: SpcBaseline | null = null;
  if (base.length === BASELINE_N) {
    const centerLine = base.reduce((s, e) => s + e, 0) / BASELINE_N;
    const mrBar = base.slice(1).reduce((s, e, i) => s + Math.abs(e - base[i]), 0) / (BASELINE_N - 1);
    const sigma = mrBar / 1.128;
    baseline = { n: BASELINE_N, centerLine, sigma, ucl: centerLine + 3 * sigma, lcl: centerLine - 3 * sigma };
  }
  let side = 0;
  let streak = 0;
  const points = rows.map((r, i) => {
    const point = { manifestId: r.manifestId, measuredAt: r.measuredAt, errorRate: r.e, inBaseline: baseline !== null && i < BASELINE_N };
    if (!baseline) return { ...point, rule1: false, rule2: false };
    const now = Math.sign(r.e - baseline.centerLine);
    streak = now === 0 ? 0 : now === side ? streak + 1 : 1;
    side = now;
    return { ...point, rule1: r.e > baseline.ucl || r.e < baseline.lcl, rule2: streak >= RUN_LENGTH };
  });
  return { baseline, points };
}

function judgeAll(all: Measured[]): Map<number, SpcPoint> {
  const byGenerator = new Map<number, Measured[]>();
  all.forEach((r) => byGenerator.set(r.generatorId, [...(byGenerator.get(r.generatorId) ?? []), r]));
  const out = new Map<number, SpcPoint>();
  byGenerator.forEach((rows) => judge(rows).points.forEach((p) => out.set(p.manifestId, p)));
  return out;
}

function methodsOf(m: Measured, p: SpcPoint): DiscrepancyMethod[] {
  return [
    ...(Math.abs(m.e) > TOLERANCE ? (['FIXED'] as const) : []),
    ...(p.rule1 ? (['SPC_RULE1'] as const) : []),
    ...(p.rule2 ? (['SPC_RULE2'] as const) : []),
  ];
}

// ───────────── 대사 (§3) ─────────────
// 이미 있는 (인계서, 방식) 행은 건드리지 않고 새로 걸린 것만 더한다. until은 시드에서 "그때까지의 계근"을 자르는 용도다
function detect(db: DiscrepancyDb, period: string, at: string, until = Infinity): DiscrepancyRunResult {
  const rerun = db.runs.some((r) => r.period === period);
  const runId = db.seq++;
  const all = measured().filter((m) => Date.parse(m.measuredAt) <= until);
  const points = judgeAll(all);
  const targets = all.filter((m) => m.period === period);
  for (const m of targets) {
    for (const method of methodsOf(m, points.get(m.manifestId)!)) {
      if (db.rows.some((r) => r.manifestId === m.manifestId && r.method === method)) continue;
      db.rows.push({
        id: db.seq++,
        manifestId: m.manifestId,
        generatorId: m.generatorId,
        period,
        declaredKg: m.declaredKg,
        netKg: m.netKg,
        errorRate: m.e,
        method,
        // §4b-4: 수락된 클레임이 있는 인계서에서 새로 잡힌 행은 바로 해결로 둔다
        status: hasClaim(db, m.manifestId, 'ACCEPTED') ? 'RESOLVED' : 'OPEN',
        detectedAt: at,
        runId,
        dismissMemo: null,
      });
    }
  }
  const discrepancyCount = db.rows.filter((r) => r.period === period).length;
  db.runs.push(runRow(runId, period, 'COMPLETED', targets.length, discrepancyCount, at, at));
  return { runId, period, status: 'COMPLETED', manifestCount: targets.length, discrepancyCount, rerun };
}

function runRow(
  id: number,
  period: string,
  status: DiscrepancyRun['status'],
  manifestCount: number,
  discrepancyCount: number,
  startedAt: string,
  finishedAt: string | null,
): DiscrepancyRun {
  return { id, period, status, tolerance: TOLERANCE, baselineN: BASELINE_N, manifestCount, discrepancyCount, startedAt, finishedAt };
}

function rowOf(db: DiscrepancyDb, discrepancyId: number): StoredDiscrepancy {
  return db.rows.find((r) => r.id === discrepancyId)!;
}

function hasClaim(db: DiscrepancyDb, manifestId: number, status: ClaimStatus): boolean {
  return db.claims.some((c) => c.status === status && rowOf(db, c.discrepancyId).manifestId === manifestId);
}

// ───────────── 클레임 (§4) ─────────────
// (claimedKg − netKg) × 단가 / 1000, HALF_UP. g 단위 정수로 계산해 부동소수점 오차를 피한다
function expectedAdjust(db: DiscrepancyDb, c: StoredClaim): number | null {
  const row = rowOf(db, c.discrepancyId);
  const charge = mockSettlementStore.chargeOf(row.manifestId);
  if (!charge) return null;
  const grams = Math.round(c.claimedKg * 1000) - Math.round(row.netKg * 1000);
  return Math.sign(grams) * Math.floor((Math.abs(grams) * charge.unitPrice + 500_000) / 1_000_000) || 0;
}

function toDiscrepancy(r: StoredDiscrepancy): Discrepancy {
  return { ...r, generatorName: mockManifestStore.companyIdName(r.generatorId).name };
}

function toClaim(db: DiscrepancyDb, c: StoredClaim): Claim {
  const { manifestId, generatorId, declaredKg, netKg, errorRate, method } = rowOf(db, c.discrepancyId);
  const settlementPeriod = mockSettlementStore.chargeOf(manifestId)?.period ?? null;
  return {
    ...c,
    manifestId,
    generatorId,
    generatorName: mockManifestStore.companyIdName(generatorId).name,
    declaredKg,
    netKg,
    errorRate,
    method,
    expectedAdjustAmount: expectedAdjust(db, c),
    settlementPeriod,
    expectedSettlementPeriod: settlementPeriod ?? mockSettlementStore.expectedPeriodOf(manifestId),
  };
}

function addClaim(db: DiscrepancyDb, body: CreateClaimRequest, userId: number, at: string): StoredClaim {
  const claim: StoredClaim = {
    id: db.seq++,
    ...body,
    status: 'OPEN',
    decidedBy: null,
    decidedAt: null,
    decisionMemo: null,
    adjustLedgerId: null,
    createdBy: userId,
    createdAt: at,
    version: 0,
  };
  db.claims.push(claim);
  rowOf(db, body.discrepancyId).status = 'CLAIMED';
  return claim;
}

function settleClaim(db: DiscrepancyDb, c: StoredClaim, status: 'ACCEPTED' | 'REJECTED', userId: number, memo: string | null, at: string) {
  const row = rowOf(db, c.discrepancyId);
  if (status === 'ACCEPTED') {
    const charge = mockSettlementStore.chargeOf(row.manifestId);
    if (!charge) fail(409, 'NOT_SETTLED', '정산되지 않은 인계서입니다. 정산을 먼저 실행하세요.');
    const amount = expectedAdjust(db, c)!;
    // 조정액이 0이면 원장을 만들지 않는다. 기간은 결정한 달이 아니라 CHARGE 원장의 기간이다(§4b-3)
    if (amount !== 0)
      c.adjustLedgerId = mockSettlementStore.adjustOnce(
        `claim-${c.id}`,
        { companyId: row.generatorId, amount, period: charge.period, memo: `클레임 #${c.id} 수락` },
        at,
      );
    db.rows.forEach((r) => {
      if (r.manifestId === row.manifestId && r.status !== 'DISMISSED') r.status = 'RESOLVED';
    });
  } else {
    row.status = 'OPEN';
  }
  Object.assign(c, { status, decidedBy: userId, decidedAt: at, decisionMemo: memo, version: c.version + 1 });
}

// ───────────── 시드 ─────────────
// 지난 9개월은 다음 달 1일에 대사했고, 이번 달은 도중에 한 번 돌린 것으로 둔다 → 다시 실행하면 새 불일치가 더해진다
function seed(): DiscrepancyDb {
  const db: DiscrepancyDb = { seq: 1, rows: [], claims: [], runs: [], locks: {} };
  const now = currentPeriod();
  const clamp = (ms: number) => toOffsetIso(new Date(Math.min(ms, Date.now())));
  for (let back = 9; back >= 1; back--) {
    const period = shiftPeriod(now, -back);
    detect(db, period, clamp(Date.parse(`${shiftPeriod(period, 1)}-01T03:00:00+09:00`)));
  }
  const firstBiased = measured().find((m) => m.period === now && m.generatorId === 10);
  if (firstBiased) {
    const until = Date.parse(firstBiased.measuredAt);
    detect(db, now, clamp(until + 3_600_000), until);
  }

  const at = (day: number, hour: number) => clamp(Date.parse(`${now}-0${day}T${hour}:00:00+09:00`));
  const pick = (generatorId: number, period: string, method: DiscrepancyMethod, nth = 0) =>
    db.rows.filter((r) => r.generatorId === generatorId && r.period === period && r.method === method && r.status === 'OPEN')[nth];
  const last = shiftPeriod(now, -1);
  // 접수는 1일 10시. 그 뒤에 감지된 건은 감지 1시간 뒤
  const claim = (row: StoredDiscrepancy | undefined, claimedKg: number, reason: string, userId: number) =>
    row &&
    addClaim(
      db,
      { discrepancyId: row.id, claimedKg, reason },
      userId,
      clamp(Math.max(Date.parse(at(1, 10)), Date.parse(row.detectedAt) + 3_600_000)),
    );

  // OO제조: 수락 1건, 거절 1건, 검토 중 2건(정산 뒤 1건, 정산 전 1건)
  const accepted = pick(10, shiftPeriod(now, -2), 'SPC_RULE2');
  const c1 = claim(accepted, accepted?.declaredKg ?? 0, '자체 계근 기록과 다릅니다. 신고량이 맞습니다.', 1);
  if (c1) settleClaim(db, c1, 'ACCEPTED', 4, '배출사 계근표 확인', at(1, 14));
  const c2 = claim(pick(10, last, 'SPC_RULE2'), 2600, '계근 때 다른 짐이 섞인 것 같습니다.', 1);
  if (c2) settleClaim(db, c2, 'REJECTED', 4, '계근 사진에 다른 짐이 없습니다. 증빙을 붙여 다시 내세요.', at(1, 15));
  const open = pick(10, last, 'SPC_RULE2', 2);
  claim(open, open?.declaredKg ?? 0, '포장재를 뺀 무게로 다시 확인해 주세요.', 1);
  const unsettled = pick(10, now, 'SPC_RULE2');
  claim(unsettled, unsettled?.declaredKg ?? 0, '우천으로 젖은 상태에서 계근했습니다.', 1);
  // △△화학: 관리한계를 크게 벗어난 건
  const outlier = pick(11, last, 'SPC_RULE1');
  claim(outlier, outlier?.declaredKg ?? 0, '공차 중량이 잘못 입력된 것 같습니다.', 99);
  // 가람정밀: 관리자가 종결한 건
  const dismissed = pick(12, shiftPeriod(now, -3), 'FIXED');
  if (dismissed) Object.assign(dismissed, { status: 'DISMISSED', dismissMemo: '젖은 폐기물. 배출사와 통화해 확인함' });
  return db;
}

function loadDb(): DiscrepancyDb {
  const raw = sessionStorage.getItem(MOCK_DISCREPANCY_STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as DiscrepancyDb;
    } catch {
      /* 손상되면 새로 시드 */
    }
  }
  const db = seed();
  saveDb(db);
  return db;
}

function saveDb(db: DiscrepancyDb): void {
  sessionStorage.setItem(MOCK_DISCREPANCY_STORAGE_KEY, JSON.stringify(db));
}

function isRunning(db: DiscrepancyDb, period: string): boolean {
  return (db.locks[period] ?? 0) > Date.now();
}

function findClaim(db: DiscrepancyDb, id: number): StoredClaim {
  const c = db.claims.find((x) => x.id === id);
  if (!c) fail(404, 'CLAIM_NOT_FOUND', '클레임을 찾을 수 없습니다.');
  return c;
}

// 수락·거절 공통. 역할(403) → 404 → 400 → 409 순서
function decide(id: number, status: 'ACCEPTED' | 'REJECTED', memo: string | undefined): Promise<Claim> {
  return delay(() => {
    const u = requireAdmin();
    const db = loadDb();
    const c = findClaim(db, id);
    const text = status === 'REJECTED' ? requireText(memo, 'memo') : memo?.trim() || null;
    if (text) checkLength(text, 'memo');
    if (c.status !== 'OPEN') fail(409, 'INVALID_CLAIM_STATUS', '이미 결정된 클레임입니다.');
    if (db.conflictNextDecision) {
      db.conflictNextDecision = false;
      saveDb(db);
      fail(409, 'CONCURRENT_MODIFICATION', '다른 사용자가 먼저 변경했습니다.');
    }
    settleClaim(db, c, status, u.id, text, toOffsetIso(new Date()));
    saveDb(db);
    return toClaim(db, c);
  });
}

// ───────────── API 흉내 ─────────────
export const discrepancyMock = {
  // 시작할 때 "실행 중"을 저장하고 잠시 뒤 끝낸다 → 그 사이의 두 번째 실행은 409 DISCREPANCY_RUNNING
  async run(period: string): Promise<DiscrepancyRunResult> {
    await delay(() => {
      requireAdmin();
      requirePeriod(period);
      const db = loadDb();
      if (isRunning(db, period)) fail(409, 'DISCREPANCY_RUNNING', '같은 기간의 대사가 이미 실행 중입니다.');
      db.locks[period] = Date.now() + RUN_MS + 1_000;
      saveDb(db);
    }, 50);
    return delay(() => {
      const db = loadDb();
      const at = toOffsetIso(new Date());
      delete db.locks[period];
      if (db.failNextRun) {
        db.failNextRun = false;
        db.runs.push(runRow(db.seq++, period, 'FAILED', 0, db.rows.filter((r) => r.period === period).length, at, at));
        saveDb(db);
        fail(500, 'SERVER_ERROR', '서버 내부 오류가 발생했습니다.');
      }
      const result = detect(db, period, at);
      saveDb(db);
      return result;
    }, RUN_MS);
  },

  // 최신 먼저. period가 없으면 모든 달(§4c-5)
  listRuns(period?: string): Promise<DiscrepancyRun[]> {
    return delay(() => {
      requireAdmin();
      if (period !== undefined) requirePeriod(period);
      const db = loadDb();
      const running = Object.keys(db.locks)
        .filter((p) => isRunning(db, p))
        .map((p, i) => runRow(db.seq + i, p, 'RUNNING', 0, 0, toOffsetIso(new Date()), null));
      return [...running, ...db.runs].filter((r) => !period || r.period === period).sort((a, b) => b.id - a.id);
    });
  },

  listDiscrepancies(params: ListDiscrepanciesParams): Promise<Page<Discrepancy>> {
    return delay(() => {
      const u = requireViewer();
      if (params.period !== undefined) requirePeriod(params.period);
      if (params.method !== undefined && !METHODS.includes(params.method)) fail(400, 'INVALID_INPUT', '없는 method 입니다.');
      if (params.status !== undefined && !STATUSES.includes(params.status)) fail(400, 'INVALID_INPUT', '없는 status 입니다.');
      const generatorId = u.role === 'ADMIN' ? params.generatorId : u.company!.id;
      const rows = loadDb()
        .rows.filter((r) => generatorId === undefined || r.generatorId === generatorId)
        .filter((r) => !params.period || r.period === params.period)
        .filter((r) => !params.method || r.method === params.method)
        .filter((r) => !params.status || r.status === params.status)
        .sort((a, b) => b.id - a.id);
      return paginate(rows.map(toDiscrepancy), params.page, params.size);
    });
  },

  getDiscrepancy(id: number): Promise<Discrepancy> {
    return delay(() => {
      const u = currentUser();
      const row = loadDb().rows.find((r) => r.id === id);
      if (!row) fail(404, 'DISCREPANCY_NOT_FOUND', '계근 불일치를 찾을 수 없습니다.');
      if (u.role !== 'ADMIN' && (u.role !== 'EMITTER_STAFF' || u.company?.id !== row.generatorId))
        fail(403, 'ACCESS_DENIED', '접근 권한이 없습니다.');
      return toDiscrepancy(row);
    });
  },

  dismiss(id: number, memo: string): Promise<void> {
    return delay(() => {
      requireAdmin();
      const db = loadDb();
      const row = db.rows.find((r) => r.id === id);
      if (!row) fail(404, 'DISCREPANCY_NOT_FOUND', '불일치를 찾을 수 없습니다.');
      const text = requireText(memo, 'memo');
      if (row.status !== 'OPEN') fail(409, 'INVALID_DISCREPANCY_STATUS', 'OPEN 상태의 불일치만 닫을 수 있습니다.');
      row.status = 'DISMISSED';
      row.dismissMemo = text;
      saveDb(db);
    });
  },

  // 방식별 건수는 대사가 저장한 불일치 행 수(모든 상태)라 대사 전이면 0이다. 관리도는 저장 여부와 상관없이 바로 판정한다(§4c-1, §4c-7)
  spcSummary(period: string): Promise<SpcSummaryRow[]> {
    return delay(() => {
      requireAdmin();
      requirePeriod(period);
      const all = measured();
      const inPeriod = all.filter((m) => m.period === period);
      const saved = loadDb().rows.filter((r) => r.period === period);
      return [...new Set([...inPeriod, ...saved].map((m) => m.generatorId))]
        .sort((a, b) => a - b)
        .map((generatorId) => {
          const count = (method: DiscrepancyMethod) =>
            saved.filter((r) => r.generatorId === generatorId && r.method === method).length;
          const baselineCount = all.filter((m) => m.generatorId === generatorId).length;
          return {
            generatorId,
            name: mockManifestStore.companyIdName(generatorId).name,
            points: inPeriod.filter((m) => m.generatorId === generatorId).length,
            rule1Count: count('SPC_RULE1'),
            rule2Count: count('SPC_RULE2'),
            fixedCount: count('FIXED'),
            baselineReady: baselineCount >= BASELINE_N,
            baselineCount,
          };
        });
    });
  },

  spcChart(generatorId: number, from?: string, to?: string): Promise<SpcChartData> {
    return delay(() => {
      const u = requireViewer();
      if (!mockManifestStore.companies.some((c) => c.id === generatorId && c.role === 'EMITTER'))
        fail(404, 'RESOURCE_NOT_FOUND', '배출자를 찾을 수 없습니다.');
      if (u.role !== 'ADMIN' && u.company?.id !== generatorId) fail(403, 'ACCESS_DENIED', '자기 회사의 관리도만 볼 수 있습니다.');
      if (from === undefined && to === undefined) {
        to = currentPeriod();
        from = shiftPeriod(to, 1 - DEFAULT_MONTHS);
      }
      requirePeriod(from, 'from');
      requirePeriod(to, 'to');
      if (from > to) fail(400, 'INVALID_INPUT', 'from은 to보다 늦을 수 없습니다.');
      if (to >= shiftPeriod(from, MAX_MONTHS)) fail(400, 'INVALID_INPUT', `기간은 최대 ${MAX_MONTHS}개월까지 조회할 수 있습니다.`);
      // 판정은 전체 이력으로 하고 점만 기간으로 자른다
      const { baseline, points } = judge(measured().filter((m) => m.generatorId === generatorId));
      const month = (p: SpcPoint) => kstDate(p.measuredAt).slice(0, 7);
      return { generatorId, baseline, points: points.filter((p) => month(p) >= from! && month(p) <= to!) };
    });
  },

  createClaim(body: CreateClaimRequest): Promise<Claim> {
    return delay(() => {
      const u = currentUser();
      if (u.role !== 'EMITTER_STAFF') fail(403, 'ACCESS_DENIED', '배출자만 클레임을 낼 수 있습니다.');
      const db = loadDb();
      const row = db.rows.find((r) => r.id === body.discrepancyId);
      if (!row) fail(404, 'DISCREPANCY_NOT_FOUND', '불일치를 찾을 수 없습니다.');
      if (row.generatorId !== u.company?.id) fail(403, 'ACCESS_DENIED', '자기 회사의 불일치가 아닙니다.');
      const { claimedKg } = body;
      if (!Number.isFinite(claimedKg) || claimedKg <= 0) fail(400, 'INVALID_INPUT', 'claimedKg 는 0보다 커야 합니다.');
      if (claimedKg > MAX_CLAIMED_KG) fail(400, 'INVALID_INPUT', 'claimedKg 가 너무 큽니다.');
      if (Number(claimedKg.toFixed(3)) !== claimedKg) fail(400, 'INVALID_INPUT', 'claimedKg 는 소수 3자리까지입니다.');
      const reason = requireText(body.reason, 'reason');
      // §4b-4: 열린 클레임은 인계서당 1개. 방식이 다른 행이어도 막는다
      if (hasClaim(db, row.manifestId, 'OPEN')) fail(409, 'CLAIM_EXISTS', '이 인계서에 처리 중인 클레임이 있습니다.');
      if (row.status !== 'OPEN') fail(409, 'INVALID_DISCREPANCY_STATUS', 'OPEN 상태의 불일치에만 클레임을 낼 수 있습니다.');
      const claim = addClaim(db, { discrepancyId: row.id, claimedKg, reason }, u.id, toOffsetIso(new Date()));
      saveDb(db);
      return toClaim(db, claim);
    });
  },

  listClaims(params: ListClaimsParams): Promise<Page<Claim>> {
    return delay(() => {
      const u = requireViewer();
      if (params.status !== undefined && !CLAIM_STATUSES.includes(params.status)) fail(400, 'INVALID_INPUT', '없는 status 입니다.');
      const db = loadDb();
      const rows = db.claims
        .filter((c) => u.role === 'ADMIN' || rowOf(db, c.discrepancyId).generatorId === u.company?.id)
        .filter((c) => !params.status || c.status === params.status)
        .sort((a, b) => b.id - a.id);
      return paginate(rows.map((c) => toClaim(db, c)), params.page, params.size);
    });
  },

  accept: (id: number, memo?: string) => decide(id, 'ACCEPTED', memo),
  reject: (id: number, memo: string) => decide(id, 'REJECTED', memo),

  // ── 화면 확인용 도구 (실제 API 아님) ──
  // 다른 관리자가 먼저 실행한 것처럼 8초 동안 "실행 중"으로 둔다
  simulateRunning(period: string): void {
    const db = loadDb();
    db.locks[period] = Date.now() + 8_000;
    saveDb(db);
  },

  // 다음 대사 실행이 500으로 끝나고 실행 기록은 FAILED로 남는다
  simulateRunFailure(): void {
    const db = loadDb();
    db.failNextRun = true;
    saveDb(db);
  },

  // 같은 회사의 다른 담당자가 먼저 클레임을 낸 것처럼 만든다 → 이 화면의 접수가 409 CLAIM_EXISTS
  simulateClaimElsewhere(discrepancyId: number): void {
    const db = loadDb();
    const row = rowOf(db, discrepancyId);
    if (row.status !== 'OPEN' || hasClaim(db, row.manifestId, 'OPEN')) return;
    addClaim(db, { discrepancyId, claimedKg: row.declaredKg, reason: '다른 담당자가 낸 클레임' }, 1, toOffsetIso(new Date()));
    saveDb(db);
  },

  // 다른 관리자가 먼저 거절한 것처럼 만든다 → 이 화면의 결정이 409 INVALID_CLAIM_STATUS
  simulateDecidedElsewhere(claimId: number): void {
    const db = loadDb();
    const c = findClaim(db, claimId);
    if (c.status !== 'OPEN') return;
    settleClaim(db, c, 'REJECTED', 4, '다른 관리자가 먼저 거절', toOffsetIso(new Date()));
    saveDb(db);
  },

  // 다음 수락·거절이 409 CONCURRENT_MODIFICATION으로 끝난다
  simulateConflict(): void {
    const db = loadDb();
    db.conflictNextDecision = true;
    saveDb(db);
  },
};
