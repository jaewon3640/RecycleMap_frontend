// 로트·가동률 API 목(mock) 서버. VITE_USE_MOCK=true 일 때만 lotApi.ts가 쓴다.
// 라인·로트·이벤트와 지난 기록용 인계서(#80001~)는 이 목의 저장소에만 둔다. 인계서 목은 읽기만 하고 쓰지 않으므로
// 로트 화면에서 무엇을 해도 배차판·계근 피드·정산·대사·관제는 그대로다.
//   OO자원(30): 라인 4개. 선별 → 파쇄 → 압축으로 이어지는 지난 30일 기록과 작업 중 로트 1개
//   △△환경(31): 라인 없음(lotRequired = false)
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import type { Page } from '../../discrepancy/types';
import { toOffsetIso } from '../../manifest/labels';
import { MOCK_LOT_STORAGE_KEY, mockManifestStore } from '../../manifest/mock/mockServer';
import { loadManifestUser } from '../../manifest/session';
import type { ManifestErrorCode, ManifestStatus, ManifestUser } from '../../manifest/types';
import { kstDate } from '../../settlement/labels';
import { previewLoss, subtractKg, sumKg, toCents } from '../labels';
import type {
  InputManifest,
  LinePatch,
  LineRequest,
  LineState,
  LineType,
  ListLotsParams,
  ListOutputsParams,
  LotAvailability,
  LotDetail,
  LotErrorCode,
  LotInputRequest,
  LotOutputRequest,
  LotSummary,
  OeeDay,
  OeeRunResult,
  OutputItem,
  ProcessLine,
  StartedLot,
  TraceEmitter,
  TraceResponse,
  TraceTree,
} from '../types';

const LATENCY_MS = 200;
const PLANNED_MIN = 480;
const LOSS_WARNING_RATE = 0.15; // 서버 설정 recycle.lot.loss-warning-rate의 기본값
const MAX_DEPTH = 20; // 거쳐 간 로트 수
const DAY_MS = 86_400_000;
const PROCESSOR = 30;
const FIRST_OWN_MANIFEST_ID = 80001;

// ───────────── 저장소 ─────────────
interface StoredLine {
  id: number;
  processorId: number;
  name: string;
  type: LineType;
  ratedKgPerHour: number;
  active: boolean;
}
interface StoredEvent {
  lineId: number;
  type: LineState;
  at: number;
}
interface StoredLot {
  id: number;
  lineId: number;
  startedAt: number;
  endedAt: number | null; // null이면 OPEN
  lossKg: number | null;
  lossRate: number | null;
  lossWarning: boolean;
}
interface StoredInput {
  id: number;
  lotId: number;
  manifestId: number | null;
  sourceOutputId: number | null;
  kg: number;
}
interface StoredOutput {
  id: number;
  lotId: number;
  productType: string;
  kg: number;
  residue: boolean;
  parentOutputId: number | null;
  createdAt: number;
}
interface OwnManifest {
  id: number;
  emitterId: number;
  weighedKg: number;
}
interface LotDb {
  seq: number; // 라인을 뺀 모든 표가 같이 쓰는 번호
  lines: StoredLine[];
  events: StoredEvent[];
  lots: StoredLot[];
  inputs: StoredInput[];
  outputs: StoredOutput[];
  manifests: OwnManifest[];
  oee: Array<OeeDay & { lineId: number }>;
}

function loadDb(): LotDb {
  const raw = sessionStorage.getItem(MOCK_LOT_STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as LotDb;
    } catch {
      /* 손상되면 새로 시드 */
    }
  }
  const db = seed();
  saveDb(db);
  return db;
}

function saveDb(db: LotDb): void {
  sessionStorage.setItem(MOCK_LOT_STORAGE_KEY, JSON.stringify(db));
}

const iso = (ms: number): string => toOffsetIso(new Date(ms));
const kstMidnight = (day: string): number => Date.parse(`${day}T00:00:00+09:00`);
const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;

// ───────────── 시드 ─────────────
type Source = { manifestId: number; kg: number } | { sourceOutputId: number; kg: number };

function insertInput(db: LotDb, lotId: number, src: Source): void {
  db.inputs.push({
    id: db.seq++,
    lotId,
    manifestId: 'manifestId' in src ? src.manifestId : null,
    sourceOutputId: 'sourceOutputId' in src ? src.sourceOutputId : null,
    kg: round2(src.kg),
  });
}

function insertOutput(db: LotDb, lotId: number, productType: string, kg: number, residue: boolean, at: number): StoredOutput {
  const row = { id: db.seq++, lotId, productType, kg: round2(kg), residue, parentOutputId: null, createdAt: at };
  db.outputs.push(row);
  return row;
}

function finish(db: LotDb, lot: StoredLot, at: number): void {
  const inputs = db.inputs.filter((i) => i.lotId === lot.id);
  const outputs = db.outputs.filter((o) => o.lotId === lot.id);
  const p = previewLoss(sumKg(inputs), sumKg(outputs), LOSS_WARNING_RATE);
  // 가장 많이 투입된 산출물(같으면 id가 작은 것)이 대표 원료다. 마감 때 정한다(§3c-10)
  const bySource = new Map<number, number>();
  inputs.forEach((i) => i.sourceOutputId !== null && bySource.set(i.sourceOutputId, (bySource.get(i.sourceOutputId) ?? 0) + toCents(i.kg)));
  const parent = [...bySource].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
  outputs.forEach((o) => (o.parentOutputId = parent));
  Object.assign(lot, { endedAt: at, lossKg: p.lossKg, lossRate: p.lossRate, lossWarning: p.warning });
}

function insertLot(db: LotDb, lineId: number, startedAt: number): StoredLot {
  const lot = { id: db.seq++, lineId, startedAt, endedAt: null, lossKg: null, lossRate: null, lossWarning: false };
  db.lots.push(lot);
  return lot;
}

function seed(): LotDb {
  const line = (id: number, name: string, type: LineType, ratedKgPerHour: number, active = true): StoredLine => ({
    id,
    processorId: PROCESSOR,
    name,
    type,
    ratedKgPerHour,
    active,
  });
  const db: LotDb = {
    seq: 1001,
    lines: [
      line(1, '선별 1호', 'SORTING', 600),
      line(2, '파쇄 1호', 'SHREDDING', 400),
      line(3, '압축 1호', 'COMPACTING', 400),
      line(4, '재압출 시험', 'SHREDDING', 100, false),
    ],
    events: [],
    lots: [],
    inputs: [],
    outputs: [],
    manifests: [],
    oee: [],
  };
  const now = Date.now();
  const today = kstDate();
  const dayOf = (back: number) => kstDate(new Date(kstMidnight(today) - back * DAY_MS + DAY_MS / 2));
  const stored = mockManifestStore.load().manifests.filter((m) => m.processorId === PROCESSOR && m.weighing);
  const own = (emitterId: number, weighedKg: number): Source => {
    const id = FIRST_OWN_MANIFEST_ID + db.manifests.length;
    db.manifests.push({ id, emitterId, weighedKg });
    return { manifestId: id, kg: weighedKg };
  };
  const closed = (lineId: number, from: number, to: number, inputs: Source[], shares: Array<[string, number, boolean?]>): StoredOutput[] => {
    const lot = insertLot(db, lineId, from);
    inputs.forEach((i) => insertInput(db, lot.id, i));
    const total = sumKg(inputs);
    const out = shares.map(([name, share, residue = false]) => insertOutput(db, lot.id, name, total * share, residue, to));
    finish(db, lot, to);
    return out;
  };

  // 사용을 멈춘 라인: 같은 재료를 23번 다시 가공했다 → 역·정방향 모두 20단계에서 잘린다
  const trial = kstMidnight(dayOf(45));
  let last = closed(4, trial, trial + 3_600_000, [own(13, 500)], [['시험 펠릿', 0.99]])[0];
  for (let i = 1; i < 23; i++) {
    const from = trial + i * 7_200_000;
    last = closed(4, from, from + 3_600_000, [{ sourceOutputId: last.id, kg: last.kg }], [['시험 펠릿', 0.99]])[0];
  }

  // 지난 30일: 그날 선별 → 다음 날 파쇄 → 그다음 날 압축
  const MIX = [11, 12, 14, 17, 23]; // 배출 회사
  let sorted: StoredOutput | null = null;
  let shredded: StoredOutput | null = null;
  const received = stored.filter((m) => m.status === 'RECEIVED').sort((a, b) => b.id - a.id);
  const ready = received.find((m) => now - Date.parse(m.weighing!.weighedAt) > 1.2 * DAY_MS); // 전부 투입·마감된 입고 건
  for (let back = 30; back >= 1; back--) {
    const day = dayOf(back);
    const at = (hour: number) => kstMidnight(day) + hour * 3_600_000;
    const off = back === 14; // 쉰 날
    const fromSort: StoredOutput | null = sorted;
    const fromShred: StoredOutput | null = shredded;
    sorted = shredded = null;
    if (!off) {
      const inputs = [own(MIX[back % 5], 1100 + (back % 4) * 150)];
      let [from, to] = [at(9.2), at(16.5)];
      // 인계서 목에서 그날 처리 완료된 건이 있으면 그 계근과 처리 완료 사이에 가공한 것으로 둔다 → 인계서 상세에서도 추적할 수 있다
      const real = stored.find((m) => m.status === 'PROCESSED' && kstDate(new Date(Date.parse(m.updatedAt) - 1_200_000)) === day);
      if (real) {
        inputs.push({ manifestId: real.id, kg: real.weighing!.netKg });
        to = Date.parse(real.updatedAt) - 1_200_000;
        from = Date.parse(real.weighing!.weighedAt) + 1_200_000;
      } else inputs.push(own(10, 900 + (back % 3) * 120));
      if (back === 1 && ready) inputs.push({ manifestId: ready.id, kg: ready.weighing!.netKg });
      const pet = back === 8 ? 0.56 : 0.68 - (back % 4) * 0.01; // 8일 전은 손실률 경고
      sorted = closed(1, from, to, inputs, [['선별 PET', pet], ['선별 PP', 0.17], ['잔재물', 0.08, true]])[0];
    }
    if (fromSort)
      shredded = closed(2, at(9.5), at(16), [{ sourceOutputId: fromSort.id, kg: fromSort.kg }], [
        ['PET 플레이크', 0.94 - (back % 3) * 0.01],
        ['잔재물', 0.03, true],
      ])[0];
    if (fromShred) closed(3, at(10), at(15), [{ sourceOutputId: fromShred.id, kg: fromShred.kg }], [['PET 압축 베일', 0.985]]);

    const event = (lineId: number, type: LineState, hour: number) => db.events.push({ lineId, type, at: at(hour) });
    const working = [!off, !!fromSort, !!fromShred];
    working.forEach((on, i) => {
      if (!on) return;
      const lineId = i + 1;
      const down = ((back * 7 + i * 5) % 9) * 0.2; // 고장 시간
      event(lineId, 'RUNNING', 9);
      event(lineId, 'IDLE', 12);
      event(lineId, 'RUNNING', 13);
      if (back === 11) return event(lineId, 'DOWN', 15); // 일찍 고장 났는데 물량은 그대로 → 성능 100% 초과
      if (down > 0) {
        event(lineId, 'DOWN', 14);
        event(lineId, 'RUNNING', 14 + down);
      }
      event(lineId, 'IDLE', 17.5);
    });
  }
  const minutesAgo = (m: number) => now - m * 60_000;
  db.events.push(
    { lineId: 1, type: 'RUNNING', at: minutesAgo(90) },
    { lineId: 2, type: 'IDLE', at: minutesAgo(60) },
    { lineId: 3, type: 'DOWN', at: minutesAgo(30) },
  );

  // 작업 중 로트: 입고 건 하나를 일부만 투입했다
  const lot = insertLot(db, 1, minutesAgo(80));
  const partial = received[received.length - 1];
  if (partial && partial !== ready) {
    const kg = Math.floor(partial.weighing!.netKg / 200) * 100 || partial.weighing!.netKg;
    insertInput(db, lot.id, { manifestId: partial.id, kg });
    insertOutput(db, lot.id, '선별 PET', kg * 0.6, false, minutesAgo(20));
  }

  // 일별 집계. 5일 전은 잡이 돌지 않은 날로 비워 둔다 → 관리자가 수동으로 채울 수 있다
  for (let back = 30; back >= 1; back--) if (back !== 5) aggregate(db, dayOf(back));
  return db;
}

// ───────────── 가동률 집계 (§4) ─────────────
function runningMinutes(events: StoredEvent[], from: number, to: number): number {
  let ms = 0;
  events.forEach((e, i) => {
    if (e.type !== 'RUNNING') return;
    const end = events[i + 1]?.at ?? Infinity;
    ms += Math.max(0, Math.min(end, to) - Math.max(e.at, from));
  });
  return Math.round(ms / 60_000);
}

function aggregate(db: LotDb, day: string): void {
  const from = kstMidnight(day);
  const to = Math.min(from + DAY_MS, Date.now());
  db.oee = db.oee.filter((r) => r.day !== day);
  db.lines
    .filter((l) => l.active)
    .forEach((l) => {
      const events = db.events.filter((e) => e.lineId === l.id).sort((a, b) => a.at - b.at);
      const runningMin = runningMinutes(events, from, to);
      const lots = db.lots.filter((x) => x.lineId === l.id && x.endedAt !== null && x.endedAt >= from && x.endedAt < from + DAY_MS);
      const ids = new Set(lots.map((x) => x.id));
      const processedKg = sumKg(db.inputs.filter((i) => ids.has(i.lotId)));
      const lossKg = sumKg(lots.map((x) => ({ kg: x.lossKg! })));
      db.oee.push({
        lineId: l.id,
        day,
        availability: round4(Math.min(1, runningMin / PLANNED_MIN)),
        performance: runningMin > 0 ? round4(processedKg / ((l.ratedKgPerHour * runningMin) / 60)) : null,
        lossRate: processedKg > 0 ? round4(lossKg / processedKg) : null,
        runningMin,
        plannedMin: PLANNED_MIN,
        processedKg,
      });
    });
}

// ───────────── 오류·권한 ─────────────
type MockErrorCode = LotErrorCode | Extract<ManifestErrorCode, 'MANIFEST_NOT_FOUND'> | 'UNAUTHORIZED';

function fail(status: number, code: MockErrorCode, message: string): never {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  throw new AxiosError(message, `ERR_${status}`, config, null, {
    status,
    statusText: code,
    data: { code, message },
    headers: {},
    config,
  });
}

const STATUS_OF: Record<LotErrorCode, number> = {
  LINE_NOT_FOUND: 404,
  LOT_NOT_FOUND: 404,
  OUTPUT_NOT_FOUND: 404,
  ACCESS_DENIED: 403,
  INPUT_EXCEEDS_AVAILABLE: 400,
  MANIFEST_NOT_ELIGIBLE: 400,
  MASS_BALANCE_VIOLATION: 400,
  INVALID_INPUT: 400,
  RESOURCE_NOT_FOUND: 404,
  DUPLICATE_LINE_NAME: 409,
  LINE_INACTIVE: 409,
  LOT_CLOSED: 409,
  LOT_ALREADY_OPEN: 409,
  LOT_INPUT_INCOMPLETE: 409,
  CONCURRENT_MODIFICATION: 409,
};
export const MOCK_LOT_ERRORS = Object.keys(STATUS_OF) as LotErrorCode[];
let nextFailure: LotErrorCode | null = null;

function read<T>(fn: (db: LotDb, user: ManifestUser) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        const user = loadManifestUser();
        if (!user) fail(401, 'UNAUTHORIZED', '로그인이 필요합니다.');
        resolve(fn(loadDb(), user));
      } catch (e) {
        reject(e);
      }
    }, LATENCY_MS);
  });
}

// 오류가 나면 저장하지 않는다
function write<T>(fn: (db: LotDb, user: ManifestUser) => T): Promise<T> {
  return read((db, user) => {
    const code = nextFailure;
    nextFailure = null;
    if (code) fail(STATUS_OF[code], code, `목에서 만든 ${code} 오류입니다.`);
    const result = fn(db, user);
    saveDb(db);
    return result;
  });
}

const owns = (user: ManifestUser, processorId: number): boolean =>
  user.role === 'ADMIN' || (user.role === 'PROCESSOR_STAFF' && user.company?.id === processorId);

function requireOwner(user: ManifestUser, processorId: number): void {
  if (!mockManifestStore.companies.some((c) => c.id === processorId && c.role === 'PROCESSOR'))
    fail(404, 'RESOURCE_NOT_FOUND', `처리시설 #${processorId}를 찾을 수 없습니다.`);
  if (!owns(user, processorId)) fail(403, 'ACCESS_DENIED', '이 처리시설의 처리자와 관리자만 할 수 있습니다.');
}

function lineOf(db: LotDb, user: ManifestUser, id: number): StoredLine {
  const line = db.lines.find((l) => l.id === id);
  if (!line) fail(404, 'LINE_NOT_FOUND', `라인 #${id}를 찾을 수 없습니다.`);
  requireOwner(user, line.processorId);
  return line;
}

function lotOf(db: LotDb, user: ManifestUser, id: number): { lot: StoredLot; line: StoredLine } {
  const lot = db.lots.find((l) => l.id === id);
  if (!lot) fail(404, 'LOT_NOT_FOUND', `로트 #${id}를 찾을 수 없습니다.`);
  return { lot, line: lineOf(db, user, lot.lineId) };
}

function requireOpen(lot: StoredLot): void {
  if (lot.endedAt !== null) fail(409, 'LOT_CLOSED', '마감된 로트는 바꿀 수 없습니다.');
}

const validKg = (kg: number): boolean => Number.isFinite(kg) && kg > 0 && Math.abs(kg * 100 - Math.round(kg * 100)) < 1e-6;

function requireValid(ok: boolean, message: string): void {
  if (!ok) fail(400, 'INVALID_INPUT', message);
}

function requireFreeName(db: LotDb, processorId: number, name: string, exceptId?: number): void {
  if (db.lines.some((l) => l.processorId === processorId && l.name === name && l.id !== exceptId))
    fail(409, 'DUPLICATE_LINE_NAME', `라인 이름 "${name}"이 이미 있습니다.`);
}

// ───────────── 조회용 계산 ─────────────
interface ManifestInfo {
  id: number;
  emitterId: number;
  transporterId: number | null;
  processorId: number;
  weighedKg: number | null;
  status: ManifestStatus;
}

// 인계서 목과 지난 기록용 인계서를 같은 모양으로 읽는다
function manifestOf(db: LotDb, id: number): ManifestInfo | null {
  const mine = db.manifests.find((m) => m.id === id);
  if (mine) return { ...mine, transporterId: null, processorId: PROCESSOR, status: 'PROCESSED' };
  const m = mockManifestStore.load().manifests.find((x) => x.id === id);
  return m ? { ...m, weighedKg: m.weighing?.netKg ?? null } : null;
}

const emitterName = (db: LotDb, manifestId: number): string => mockManifestStore.companyIdName(manifestOf(db, manifestId)!.emitterId).name;

const outputRemaining = (db: LotDb, o: StoredOutput): number =>
  subtractKg(o.kg, sumKg(db.inputs.filter((i) => i.sourceOutputId === o.id)));

function toSummary(db: LotDb, lot: StoredLot): LotSummary {
  return {
    id: lot.id,
    lineId: lot.lineId,
    lineName: db.lines.find((l) => l.id === lot.lineId)!.name,
    status: lot.endedAt === null ? 'OPEN' : 'CLOSED',
    startedAt: iso(lot.startedAt),
    endedAt: lot.endedAt === null ? null : iso(lot.endedAt),
    inputKg: sumKg(db.inputs.filter((i) => i.lotId === lot.id)),
    outputKg: sumKg(db.outputs.filter((o) => o.lotId === lot.id)),
    lossKg: lot.lossKg,
    lossRate: lot.lossRate,
    lossWarning: lot.lossWarning,
    lossWarningRate: LOSS_WARNING_RATE,
  };
}

function toDetail(db: LotDb, lot: StoredLot): LotDetail {
  return {
    ...toSummary(db, lot),
    inputs: db.inputs
      .filter((i) => i.lotId === lot.id)
      .map(({ id, manifestId, sourceOutputId, kg }) => ({
        id,
        manifestId,
        sourceOutputId,
        kg,
        label: manifestId !== null ? emitterName(db, manifestId) : db.outputs.find((o) => o.id === sourceOutputId)!.productType,
      })),
    outputs: db.outputs
      .filter((o) => o.lotId === lot.id)
      .map((o) => ({
        id: o.id,
        productType: o.productType,
        kg: o.kg,
        residue: o.residue,
        parentOutputId: o.parentOutputId,
        remainingKg: outputRemaining(db, o),
      })),
  };
}

function toPage<T>(rows: T[], page = 0, size = 20): Page<T> {
  requireValid(Number.isInteger(page) && page >= 0 && Number.isInteger(size) && size >= 1 && size <= 100, 'page, size를 확인하세요.');
  return {
    items: rows.slice(page * size, (page + 1) * size),
    page,
    size,
    totalElements: rows.length,
    totalPages: Math.ceil(rows.length / size),
  };
}

function availabilityOf(db: LotDb, m: ManifestInfo): LotAvailability {
  const weighedKg = m.weighedKg ?? 0;
  const inputs = db.inputs.filter((i) => i.manifestId === m.id);
  const closed = new Set(db.lots.filter((l) => l.endedAt !== null).map((l) => l.id));
  const inputKg = sumKg(inputs);
  return {
    weighedKg,
    inputKg,
    closedInputKg: sumKg(inputs.filter((i) => closed.has(i.lotId))),
    remainingKg: subtractKg(weighedKg, inputKg),
    lotRequired: db.lines.some((l) => l.processorId === m.processorId && l.active),
  };
}

// ───────────── 추적 ─────────────
function lotNode(db: LotDb, lotId: number, children: TraceTree[]): TraceTree {
  const s = toSummary(db, db.lots.find((l) => l.id === lotId)!);
  return { node: { kind: 'LOT', id: lotId, label: s.lineName, kg: s.inputKg }, children };
}

function repeatedLot(db: LotDb, lotId: number): TraceTree {
  const { node } = lotNode(db, lotId, []);
  return { node: { ...node, repeated: true }, children: [] };
}

const outputNode = (o: StoredOutput, children: TraceTree[]): TraceTree => ({
  node: { kind: 'OUTPUT', id: o.id, label: o.productType, kg: o.kg },
  children,
});

// ───────────── API 흉내 ─────────────
export const lotMock = {
  listLines(processorId: number): Promise<ProcessLine[]> {
    return read((db, user) => {
      requireOwner(user, processorId);
      return db.lines
        .filter((l) => l.processorId === processorId)
        .map(({ processorId: _, ...l }) => ({
          ...l,
          currentState: db.events.filter((e) => e.lineId === l.id).sort((a, b) => b.at - a.at)[0]?.type ?? null,
          openLotId: db.lots.find((x) => x.lineId === l.id && x.endedAt === null)?.id ?? null,
        }));
    });
  },

  createLine(processorId: number, body: LineRequest): Promise<void> {
    return write((db, user) => {
      requireOwner(user, processorId);
      const name = body.name.trim();
      requireValid(name.length > 0 && name.length <= 50 && body.ratedKgPerHour > 0, '라인 이름과 정격 처리량을 확인하세요.');
      requireFreeName(db, processorId, name);
      db.lines.push({ id: Math.max(...db.lines.map((l) => l.id)) + 1, processorId, ...body, name, active: true });
    });
  },

  updateLine(lineId: number, patch: LinePatch): Promise<void> {
    return write((db, user) => {
      const line = lineOf(db, user, lineId);
      const next = { ...line, ...patch };
      next.name = next.name.trim();
      requireValid(next.name.length > 0 && next.name.length <= 50 && next.ratedKgPerHour > 0, '라인 이름과 정격 처리량을 확인하세요.');
      requireFreeName(db, line.processorId, next.name, lineId);
      if (line.active && !next.active && db.lots.some((l) => l.lineId === lineId && l.endedAt === null))
        fail(409, 'LOT_ALREADY_OPEN', '작업 중인 로트가 있는 라인은 멈출 수 없습니다.');
      Object.assign(line, next);
    });
  },

  addEvent(lineId: number, type: LineState): Promise<void> {
    return write((db, user) => {
      lineOf(db, user, lineId);
      const last = db.events.filter((e) => e.lineId === lineId).sort((a, b) => b.at - a.at)[0];
      if (last?.type !== type) db.events.push({ lineId, type, at: Date.now() });
    });
  },

  startLot(lineId: number): Promise<StartedLot> {
    return write((db, user) => {
      const line = lineOf(db, user, lineId);
      if (!line.active) fail(409, 'LINE_INACTIVE', '사용을 멈춘 라인에서는 로트를 시작할 수 없습니다.');
      if (db.lots.some((l) => l.lineId === lineId && l.endedAt === null))
        fail(409, 'LOT_ALREADY_OPEN', '이 라인에는 작업 중인 로트가 있습니다.');
      const lot = insertLot(db, lineId, Date.now());
      return { id: lot.id, status: 'OPEN' as const, startedAt: iso(lot.startedAt) };
    });
  },

  listLots({ lineId, status, page, size }: ListLotsParams): Promise<Page<LotSummary>> {
    return read((db, user) => {
      if (lineId !== undefined) lineOf(db, user, lineId);
      const visible = new Set(db.lines.filter((l) => owns(user, l.processorId)).map((l) => l.id));
      const rows = db.lots
        .filter((l) => visible.has(l.lineId) && (lineId === undefined || l.lineId === lineId))
        .filter((l) => !status || (l.endedAt === null) === (status === 'OPEN'))
        .sort((a, b) => b.startedAt - a.startedAt);
      const paged = toPage(rows, page, size);
      return { ...paged, items: paged.items.map((l) => toSummary(db, l)) };
    });
  },

  getLot(lotId: number): Promise<LotDetail> {
    return read((db, user) => toDetail(db, lotOf(db, user, lotId).lot));
  },

  addInput(lotId: number, body: LotInputRequest): Promise<LotDetail> {
    return write((db, user) => {
      const { lot, line } = lotOf(db, user, lotId);
      requireValid(validKg(body.kg), 'kg는 0보다 크고 소수 둘째 자리까지입니다.');
      let remaining: number;
      if ('manifestId' in body) {
        const m = manifestOf(db, body.manifestId);
        if (!m) fail(404, 'MANIFEST_NOT_FOUND', `인계서 #${body.manifestId}를 찾을 수 없습니다.`);
        if (m.status !== 'RECEIVED' || m.processorId !== line.processorId)
          fail(400, 'MANIFEST_NOT_ELIGIBLE', `인계서 #${body.manifestId}는 이 라인에 투입할 수 없습니다.`);
        remaining = availabilityOf(db, m).remainingKg;
      } else {
        const o = db.outputs.find((x) => x.id === body.sourceOutputId);
        if (!o) fail(404, 'OUTPUT_NOT_FOUND', `산출물 #${body.sourceOutputId}를 찾을 수 없습니다.`);
        const from = db.lots.find((l) => l.id === o.lotId)!;
        const sameProcessor = db.lines.find((l) => l.id === from.lineId)!.processorId === line.processorId;
        requireValid(sameProcessor && from.endedAt !== null, '같은 처리시설의 마감된 로트에서 나온 산출물만 다시 투입할 수 있습니다.');
        remaining = outputRemaining(db, o);
      }
      if (toCents(body.kg) > toCents(remaining)) fail(400, 'INPUT_EXCEEDS_AVAILABLE', `남은 양은 ${remaining}kg입니다.`);
      requireOpen(lot);
      insertInput(db, lotId, body);
      return toDetail(db, lot);
    });
  },

  removeInput(lotId: number, inputId: number): Promise<LotDetail> {
    return write((db, user) => {
      const { lot } = lotOf(db, user, lotId);
      if (!db.inputs.some((i) => i.id === inputId && i.lotId === lotId))
        fail(404, 'RESOURCE_NOT_FOUND', `투입 #${inputId}를 찾을 수 없습니다.`);
      requireOpen(lot);
      db.inputs = db.inputs.filter((i) => i.id !== inputId);
      return toDetail(db, lot);
    });
  },

  addOutput(lotId: number, body: LotOutputRequest): Promise<LotDetail> {
    return write((db, user) => {
      const { lot } = lotOf(db, user, lotId);
      const name = body.productType.trim();
      requireValid(name.length > 0 && name.length <= 50 && validKg(body.kg), '산출물 이름과 무게를 확인하세요.');
      requireOpen(lot);
      insertOutput(db, lotId, name, body.kg, body.residue, Date.now());
      return toDetail(db, lot);
    });
  },

  removeOutput(lotId: number, outputId: number): Promise<LotDetail> {
    return write((db, user) => {
      const { lot } = lotOf(db, user, lotId);
      if (!db.outputs.some((o) => o.id === outputId && o.lotId === lotId))
        fail(404, 'OUTPUT_NOT_FOUND', `산출물 #${outputId}를 찾을 수 없습니다.`);
      requireOpen(lot);
      db.outputs = db.outputs.filter((o) => o.id !== outputId);
      return toDetail(db, lot);
    });
  },

  closeLot(lotId: number): Promise<LotDetail> {
    return write((db, user) => {
      const { lot } = lotOf(db, user, lotId);
      requireOpen(lot);
      const { inputs, outputs, inputKg, outputKg } = toDetail(db, lot);
      requireValid(inputs.length > 0 && outputs.length > 0, '투입과 산출이 하나 이상 있어야 마감할 수 있습니다.');
      if (toCents(outputKg) > toCents(inputKg)) fail(400, 'MASS_BALANCE_VIOLATION', '산출 합이 투입 합보다 많습니다.');
      finish(db, lot, Date.now());
      return toDetail(db, lot);
    });
  },

  listOutputs(processorId: number, { available, residue, page, size }: ListOutputsParams): Promise<Page<OutputItem>> {
    return read((db, user) => {
      requireOwner(user, processorId);
      const lines = new Map(db.lines.filter((l) => l.processorId === processorId).map((l) => [l.id, l.name]));
      const lots = new Map(db.lots.filter((l) => lines.has(l.lineId)).map((l) => [l.id, l]));
      const rows = db.outputs
        .filter((o) => lots.has(o.lotId))
        .map((o) => ({
          id: o.id,
          lotId: o.lotId,
          lineName: lines.get(lots.get(o.lotId)!.lineId)!,
          productType: o.productType,
          kg: o.kg,
          remainingKg: outputRemaining(db, o),
          residue: o.residue,
          createdAt: iso(o.createdAt),
        }))
        .filter((o) => residue === undefined || o.residue === residue)
        // 다시 투입할 수 있는 것은 마감된 로트의 산출물뿐이다
        .filter((o) => !available || (o.remainingKg > 0 && lots.get(o.lotId)!.endedAt !== null))
        .sort((a, b) => b.id - a.id);
      return toPage(rows, page, size);
    });
  },

  inputManifests(processorId: number, { page, size }: { page: number; size: number }): Promise<Page<InputManifest>> {
    return read((db, user) => {
      requireOwner(user, processorId);
      const rows = mockManifestStore
        .load()
        .manifests.filter((m) => m.processorId === processorId && m.status === 'RECEIVED')
        .map((m) => {
          const { weighedKg, inputKg, remainingKg } = availabilityOf(db, manifestOf(db, m.id)!);
          return {
            manifestId: m.id,
            emitterName: emitterName(db, m.id),
            wasteTypeName: mockManifestStore.wasteTypes.find((w) => w.id === m.wasteTypeId)!.name,
            weighedKg,
            inputKg,
            remainingKg,
          };
        })
        .filter((r) => r.remainingKg > 0);
      return toPage(rows, page, size);
    });
  },

  availability(manifestId: number): Promise<LotAvailability> {
    return read((db, user) => {
      const m = manifestOf(db, manifestId);
      if (!m) fail(404, 'MANIFEST_NOT_FOUND', `인계서 #${manifestId}를 찾을 수 없습니다.`);
      if (user.role !== 'ADMIN' && ![m.emitterId, m.transporterId, m.processorId].includes(user.company?.id ?? -1))
        fail(403, 'ACCESS_DENIED', '이 인계서의 당사자가 아닙니다.');
      return availabilityOf(db, m);
    });
  },

  backward(outputId: number): Promise<TraceResponse> {
    return read((db, user) => {
      const root = db.outputs.find((o) => o.id === outputId);
      if (!root) fail(404, 'OUTPUT_NOT_FOUND', `산출물 #${outputId}를 찾을 수 없습니다.`);
      const emitterId = user.role === 'EMITTER_STAFF' ? user.company!.id : null;
      const emitters = new Map<number, TraceEmitter>();
      let [depth, hiddenCount, truncated] = [0, 0, false];
      const expanded = new Set<number>(); // 로트는 한 번만 펼친다(§3c-11)

      const visit = (o: StoredOutput, level: number): TraceTree => {
        if (expanded.has(o.lotId)) return outputNode(o, [repeatedLot(db, o.lotId)]);
        expanded.add(o.lotId);
        depth = Math.max(depth, level);
        const children = db.inputs
          .filter((i) => i.lotId === o.lotId)
          .flatMap((i): TraceTree[] => {
            if (i.manifestId === null) {
              if (level >= MAX_DEPTH) {
                truncated = true;
                return [];
              }
              return [visit(db.outputs.find((x) => x.id === i.sourceOutputId)!, level + 1)];
            }
            const companyId = manifestOf(db, i.manifestId)!.emitterId;
            if (emitterId !== null && companyId !== emitterId) {
              hiddenCount++;
              return [];
            }
            const { name } = mockManifestStore.companyIdName(companyId);
            emitters.set(companyId, { companyId, name, kg: sumKg([{ kg: emitters.get(companyId)?.kg ?? 0 }, i]) });
            return [{ node: { kind: 'MANIFEST', id: i.manifestId, label: name, kg: i.kg }, children: [] }];
          });
        return outputNode(o, [lotNode(db, o.lotId, children)]);
      };
      const tree = visit(root, 1);

      const processorId = db.lines.find((l) => l.id === db.lots.find((x) => x.id === root.lotId)!.lineId)!.processorId;
      if (!owns(user, processorId) && !(emitterId !== null && emitters.size > 0))
        fail(403, 'ACCESS_DENIED', '이 산출물을 추적할 권한이 없습니다.');
      return { ...tree, emitters: [...emitters.values()].sort((a, b) => b.kg - a.kg), depth, hiddenCount, truncated };
    });
  },

  forward(manifestId: number): Promise<TraceResponse> {
    return read((db, user) => {
      const m = manifestOf(db, manifestId);
      if (!m) fail(404, 'MANIFEST_NOT_FOUND', `인계서 #${manifestId}를 찾을 수 없습니다.`);
      if (!owns(user, m.processorId) && !(user.role === 'EMITTER_STAFF' && user.company?.id === m.emitterId))
        fail(403, 'ACCESS_DENIED', '이 인계서를 추적할 권한이 없습니다.');
      let [depth, truncated] = [0, false];
      const expanded = new Set<number>();

      const visit = (inputs: StoredInput[], level: number): TraceTree[] => {
        if (inputs.length > 0 && level > MAX_DEPTH) {
          truncated = true;
          return [];
        }
        return [...new Set(inputs.map((i) => i.lotId))].map((lotId) => {
          if (expanded.has(lotId)) return repeatedLot(db, lotId);
          expanded.add(lotId);
          depth = Math.max(depth, level);
          const outputs = db.outputs.filter((o) => o.lotId === lotId);
          return lotNode(
            db,
            lotId,
            outputs.map((o) => outputNode(o, visit(db.inputs.filter((i) => i.sourceOutputId === o.id), level + 1))),
          );
        });
      };
      const children = visit(db.inputs.filter((i) => i.manifestId === manifestId), 1);
      const { name } = mockManifestStore.companyIdName(m.emitterId);
      return { node: { kind: 'MANIFEST', id: manifestId, label: name, kg: m.weighedKg ?? 0 }, children, depth, hiddenCount: 0, truncated };
    });
  },

  oee(lineId: number, from: string, to: string): Promise<OeeDay[]> {
    return read((db, user) => {
      lineOf(db, user, lineId);
      requireValid(from <= to, 'from은 to보다 늦을 수 없습니다.');
      return db.oee
        .filter((r) => r.lineId === lineId && r.day >= from && r.day <= to)
        .map(({ lineId: _, ...r }) => r)
        .sort((a, b) => a.day.localeCompare(b.day));
    });
  },

  runOee(day: string): Promise<OeeRunResult> {
    return write((db, user) => {
      if (user.role !== 'ADMIN') fail(403, 'ACCESS_DENIED', '관리자만 실행할 수 있습니다.');
      requireValid(/^\d{4}-\d{2}-\d{2}$/.test(day) && day <= kstDate(), '미래 날짜는 집계할 수 없습니다.');
      aggregate(db, day);
      return { day, lineCount: db.lines.filter((l) => l.active).length, status: 'COMPLETED' };
    });
  },

  // ── 화면 확인용 도구 (실제 API 아님) ──
  // 지난 기록용 인계서. 인계서 목에 없어 상세를 열 수 없다
  ownsManifest: (id: number): boolean => id >= FIRST_OWN_MANIFEST_ID,
  failNext(code: LotErrorCode): void {
    nextFailure = code;
  },
};
