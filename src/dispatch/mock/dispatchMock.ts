// 배차 API 목(mock) 서버. VITE_USE_MOCK=true 일 때만 dispatchApi.ts가 쓴다.
// 계약(w4-api-contract.md §2·§3·§4·§4b·§4c·§4d·§4e·§4f)의 권한·용량·상태·version 규칙과 오류 응답을 흉내 낸다.
// 인계서는 W3 목(src/manifest/mock/mockServer.ts)의 저장소를 같이 쓴다 → 확정하면 W3 상세에서 ASSIGNED로 보인다.
//
// 자동 배차 알고리즘은 화면 확인용 근사다(실제 백엔드: Clarke-Wright Savings → 2-opt + relocate).
//   초기해: 차량별 최근접 이웃(용량 안에서. 시간창을 쓰면 상차를 가장 빨리 시작할 수 있는 곳) → savingsOnlyMeters
//   개선:   2-opt(시간창을 쓰면 지키는 순서만)                                             → totalMeters
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import type { ManifestErrorCode, ManifestSummary, ManifestUser } from '../../manifest/types';
import { loadManifestUser } from '../../manifest/session';
import {
  MOCK_ACCOUNTS,
  MOCK_DISPATCH_STORAGE_KEY,
  mockManifestStore,
  type MockStoredManifest,
} from '../../manifest/mock/mockServer';
import type {
  AddStopRequest,
  ConfirmRequest,
  CreateDispatchRequest,
  Dispatch,
  DispatchErrorCode,
  DispatchStatus,
  LatLng,
  ListDispatchesParams,
  PlanRequest,
  PlanResponse,
  RouteStop,
  Vehicle,
} from '../types';
import { toMinutes } from '../labels';

// ───────────── 시드 (§5: 운반 회사마다 차량 2~3대, 용량 3,000~8,000kg) ─────────────
// 회사 위치(company.lat/lng 흉내). 수거 지점 = 배출 회사 위치, 하차 = 처리 회사 위치.
const COMPANY_LOCATIONS: Record<number, LatLng> = {
  10: { lat: 37.3005, lng: 127.0102 },
  11: { lat: 37.2105, lng: 126.9532 },
  12: { lat: 37.2521, lng: 127.0713 },
  13: { lat: 37.2823, lng: 127.0198 },
  14: { lat: 37.2601, lng: 127.0502 },
  15: { lat: 37.2498, lng: 126.9905 },
  16: { lat: 37.3049, lng: 126.9951 },
  17: { lat: 37.2052, lng: 126.9748 },
  18: { lat: 37.2719, lng: 127.0097 },
  19: { lat: 37.1502, lng: 127.0751 },
  22: { lat: 37.2751, lng: 127.1152 },
  23: { lat: 37.2003, lng: 127.0801 },
  24: { lat: 37.2448, lng: 127.0603 },
  25: { lat: 37.2552, lng: 127.1049 },
  26: { lat: 37.2622, lng: 126.9748 },
  27: { lat: 37.1651, lng: 127.0502 },
  20: { lat: 37.2402, lng: 126.9851 },
  21: { lat: 37.1553, lng: 127.0602 },
  30: { lat: 37.2349, lng: 127.2011 },
  31: { lat: 36.9921, lng: 127.0853 },
};

interface StoredVehicle {
  id: number;
  transporterId: number;
  plate: string;
  capacityKg: number;
  depot: LatLng;
  shift: [string, string]; // §4e 근무 시간. 기본 09:00~18:00
}

const VEHICLES: StoredVehicle[] = [
  { id: 5, transporterId: 20, plate: '12가3456', capacityKg: 5000, depot: { lat: 37.2402, lng: 126.9851 }, shift: ['09:00', '18:00'] },
  { id: 6, transporterId: 20, plate: '34나5678', capacityKg: 3000, depot: { lat: 37.2431, lng: 126.9902 }, shift: ['08:00', '17:00'] },
  { id: 7, transporterId: 20, plate: '56다9012', capacityKg: 8000, depot: { lat: 37.2378, lng: 126.9801 }, shift: ['09:00', '18:00'] },
  { id: 8, transporterId: 21, plate: '78라3456', capacityKg: 4000, depot: { lat: 37.1553, lng: 127.0602 }, shift: ['09:00', '18:00'] },
  { id: 9, transporterId: 21, plate: '90마7890', capacityKg: 6000, depot: { lat: 37.1581, lng: 127.0653 }, shift: ['10:00', '19:00'] },
];

// ───────────── 저장소 ─────────────
interface StoredDispatch {
  id: number;
  date: string;
  status: DispatchStatus;
  version: number;
  vehicleId: number;
  processorId: number;
  stopIds: number[]; // 인계서 id, 방문 순서
}

interface DispatchDb {
  seq: number;
  dispatches: StoredDispatch[];
}

const LATENCY_MS = 250;

function loadDb(): DispatchDb {
  const raw = sessionStorage.getItem(MOCK_DISPATCH_STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as DispatchDb;
    } catch {
      /* 손상되면 새로 */
    }
  }
  return { seq: 900, dispatches: seedConfirmed() };
}

// 계근 연동(MQTT) 확인용: 지난 날짜로 확정된 배차. "차량이 실은 인계서"를 찾는 근거다(mqtt-api-contract.md §1-2).
// 지난 날짜라 오늘 배차 보드와 자동 배차(같은 날 CONFIRMED 차량 제외)에는 영향이 없다.
function seedConfirmed(): StoredDispatch[] {
  const LOADS: Array<[number, number, number, number[]]> = [
    // [며칠 전, 차량, 처리 회사, 인계서] — 번호는 인계서 목(mockServer.ts)의 시드
    [1, 5, 30, [106]],
    [1, 6, 30, [107]],
    [1, 7, 30, [135, 136]],
    [1, 8, 31, [101]],
    [1, 9, 30, [137, 138]],
    [2, 5, 30, [141]],
  ];
  return LOADS.map(([daysAgo, vehicleId, processorId, stopIds], i) => ({
    id: 890 + i,
    date: kstIso(Date.now() - daysAgo * 86_400_000).slice(0, 10),
    status: 'CONFIRMED',
    version: 1,
    vehicleId,
    processorId,
    stopIds,
  }));
}

function saveDb(db: DispatchDb): void {
  sessionStorage.setItem(MOCK_DISPATCH_STORAGE_KEY, JSON.stringify(db));
}

// ───────────── 오류·지연 (W3 목과 같은 axios 오류 모양) ─────────────
function fail(status: number, code: DispatchErrorCode | ManifestErrorCode | 'UNAUTHORIZED', message: string): never {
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

// ───────────── 거리 (§0: 하버사인 × 도로계수 1.3, 평균 30km/h) ─────────────
const ROAD_FACTOR = 1.3;
const SPEED_MPS = 30_000 / 3600;

function meters(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h)) * ROAD_FACTOR;
}

function locOf(companyId: number): LatLng {
  return COMPANY_LOCATIONS[companyId] ?? { lat: 37.26, lng: 127.03 };
}

// 차고 → 정지점들 → 처리시설. 차고 복귀는 넣지 않는다(§2).
function routeMeters(depot: LatLng, points: LatLng[], end: LatLng): number {
  let sum = 0;
  let prev = depot;
  for (const p of points) {
    sum += meters(prev, p);
    prev = p;
  }
  return sum + meters(prev, end);
}

// ───────────── 조회 헬퍼 ─────────────
function manifestMap(): Map<number, MockStoredManifest> {
  return new Map(mockManifestStore.load().manifests.map((m) => [m.id, m]));
}

function dispatchedIds(db: DispatchDb): Set<number> {
  return new Set(db.dispatches.flatMap((d) => d.stopIds));
}

function vehicleOr404(id: number): StoredVehicle {
  const v = VEHICLES.find((x) => x.id === id);
  if (!v) fail(404, 'VEHICLE_NOT_FOUND', `차량 #${id}를 찾을 수 없습니다.`);
  return v;
}

function dispatchOr404(db: DispatchDb, id: number): StoredDispatch {
  const d = db.dispatches.find((x) => x.id === id);
  if (!d) fail(404, 'DISPATCH_NOT_FOUND', `배차 #${id}를 찾을 수 없습니다.`);
  return d;
}

// 조회: ADMIN 전체, 운반자는 자기 회사 차량만. 수동 배정 권한도 같다(§2).
function canUseVehicle(u: ManifestUser, v: StoredVehicle): boolean {
  if (u.role === 'ADMIN') return true;
  return u.role === 'TRANSPORTER_STAFF' && u.company?.id === v.transporterId;
}

function requireBoardRole(u: ManifestUser): void {
  if (u.role !== 'ADMIN' && u.role !== 'TRANSPORTER_STAFF')
    fail(403, 'ACCESS_DENIED', '배차는 관리자와 운반자만 볼 수 있습니다.');
}

function isDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s).getTime());
}

function isProcessor(id: unknown): id is number {
  return mockManifestStore.companies.some((c) => c.id === id && c.role === 'PROCESSOR');
}

function totalKg(ids: number[], ms: Map<number, MockStoredManifest>): number {
  return ids.reduce((s, id) => s + (ms.get(id)?.declaredKg ?? 0), 0);
}

function toVehicle(v: StoredVehicle): Vehicle {
  return {
    id: v.id,
    transporter: mockManifestStore.companyIdName(v.transporterId),
    plate: v.plate,
    capacityKg: v.capacityKg,
    depot: v.depot,
    shiftStart: v.shift[0],
    shiftEnd: v.shift[1],
  };
}

// ───────────── 시간 계산 (§4e: 차량 근무 시작에 차고 출발 → 도착 → 대기 → 상차 → 출발) ─────────────
interface Schedule {
  stops: Array<{ arrival: number; serviceStart: number; departure: number }>; // 자정부터 분
  endArrival: number | null; // 처리시설 도착(§4f-4). 정지점이 없으면 null
  violation: string | null; // 처음 어긴 곳의 안내. null이면 시간창을 모두 지킨다
}

function hhmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

function travelMinutes(a: LatLng, b: LatLng): number {
  return Math.round(meters(a, b) / SPEED_MPS / 60);
}

function scheduleOf(v: StoredVehicle, ids: number[], end: LatLng, ms: Map<number, MockStoredManifest>): Schedule {
  let now = toMinutes(v.shift[0]);
  let here = v.depot;
  let violation: string | null = null;
  const stops = ids.map((id, i) => {
    const m = ms.get(id)!;
    const { window, serviceMinutes } = mockManifestStore.pickupOf(m);
    const p = locOf(m.emitterId);
    const arrival = now + travelMinutes(here, p);
    const late = arrival - toMinutes(window.close);
    if (late > 0 && violation === null) {
      violation = `정지점 seq ${i + 1} (인계서 ${id}) 도착 ${hhmm(arrival)} 이 시간창 마감 ${window.close} 보다 ${late}분 늦습니다.`;
    }
    const serviceStart = Math.max(arrival, toMinutes(window.open));
    now = serviceStart + serviceMinutes;
    here = p;
    return { arrival, serviceStart, departure: now };
  });
  const endArrival = ids.length === 0 ? null : now + travelMinutes(here, end);
  if (endArrival !== null && violation === null) {
    const late = endArrival - toMinutes(v.shift[1]);
    if (late > 0)
      violation = `처리시설 도착 ${hhmm(endArrival)} 이 차량 근무 종료 ${v.shift[1]} 보다 ${late}분 늦습니다.`;
  }
  return { stops, endArrival, violation };
}

function toDispatch(d: StoredDispatch, ms: Map<number, MockStoredManifest>): Dispatch {
  const v = vehicleOr404(d.vehicleId);
  const end = locOf(d.processorId);
  const schedule = scheduleOf(v, d.stopIds, end, ms);
  const midnight = new Date(`${d.date}T00:00:00+09:00`).getTime();
  const at = (min: number) => kstIso(midnight + min * 60_000);
  const stops: RouteStop[] = d.stopIds.map((mid, i) => {
    const m = ms.get(mid)!;
    const emitterId = m.emitterId;
    const p = locOf(emitterId);
    const t = schedule.stops[i];
    return {
      seq: i + 1,
      manifestId: mid,
      emitter: mockManifestStore.companyIdName(emitterId),
      lat: p.lat,
      lng: p.lng,
      declaredKg: m.declaredKg,
      eta: at(t.serviceStart),
      arrival: at(t.arrival),
      serviceStart: at(t.serviceStart),
      departure: at(t.departure),
      window: mockManifestStore.pickupOf(m).window,
      waitMinutes: t.serviceStart - t.arrival,
    };
  });
  return {
    id: d.id,
    date: d.date,
    status: d.status,
    version: d.version,
    vehicle: {
      id: v.id,
      plate: v.plate,
      capacityKg: v.capacityKg,
      transporter: mockManifestStore.companyIdName(v.transporterId),
      depot: v.depot,
    },
    assignedKg: totalKg(d.stopIds, ms),
    totalMeters: stops.length === 0 ? 0 : Math.round(routeMeters(v.depot, stops, end)),
    stops,
    processor: { ...mockManifestStore.companyIdName(d.processorId), ...end },
    processorArrival: schedule.endArrival === null ? null : at(schedule.endArrival),
  };
}

function kstIso(ms: number): string {
  const d = new Date(ms + 9 * 3600_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00+09:00`
  );
}

// ───────────── 경로 계산 (목 근사) ─────────────
function orderMeters(depot: LatLng, ids: number[], end: LatLng, ms: Map<number, MockStoredManifest>): number {
  return routeMeters(depot, ids.map((id) => locOf(ms.get(id)!.emitterId)), end);
}

// 끝점(처리시설)이 고정된 열린 경로의 2-opt. ok를 통과하는 순서만 받아들인다.
function twoOpt(
  depot: LatLng,
  ids: number[],
  end: LatLng,
  ms: Map<number, MockStoredManifest>,
  ok: (ids: number[]) => boolean,
): number[] {
  let best = ids.slice();
  let bestLen = orderMeters(depot, best, end, ms);
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < best.length - 1; i++) {
      for (let k = i + 1; k < best.length; k++) {
        const cand = [...best.slice(0, i), ...best.slice(i, k + 1).reverse(), ...best.slice(k + 1)];
        const len = orderMeters(depot, cand, end, ms);
        if (len + 1e-6 < bestLen && ok(cand)) {
          best = cand;
          bestLen = len;
          improved = true;
        }
      }
    }
  }
  return best;
}

// seq가 null이면 시간창을 지키는 위치 중 거리 증가가 가장 적은 곳(cheapest insertion). 없으면 null(§4e).
function cheapestInsert(
  v: StoredVehicle,
  ids: number[],
  newId: number,
  end: LatLng,
  ms: Map<number, MockStoredManifest>,
): number[] | null {
  let best: number[] | null = null;
  let bestLen = Infinity;
  for (let pos = 0; pos <= ids.length; pos++) {
    const cand = [...ids.slice(0, pos), newId, ...ids.slice(pos)];
    const len = orderMeters(v.depot, cand, end, ms);
    if (len < bestLen && scheduleOf(v, cand, end, ms).violation === null) {
      best = cand;
      bestLen = len;
    }
  }
  return best;
}

interface BuiltPlan {
  routes: Array<{ vehicle: StoredVehicle; stopIds: number[] }>;
  savingsOnly: number;
  total: number;
  left: number[]; // 싣지 못한 인계서 id
}

// 큰 차량부터 용량(과 시간창)이 허용하는 만큼 담고 2-opt로 다듬는다. timeWindows=false면 시간을 보지 않는다.
function buildPlan(
  vehicles: StoredVehicle[],
  ids: number[],
  end: LatLng,
  ms: Map<number, MockStoredManifest>,
  timeWindows: boolean,
): BuiltPlan {
  const pool = new Set(ids);
  const plan: BuiltPlan = { routes: [], savingsOnly: 0, total: 0, left: [] };
  for (const v of [...vehicles].sort((a, b) => b.capacityKg - a.capacityKg)) {
    const ok = (route: number[]) => !timeWindows || scheduleOf(v, route, end, ms).violation === null;
    const route: number[] = [];
    let load = 0;
    for (;;) {
      const here = route.length === 0 ? v.depot : locOf(ms.get(route[route.length - 1])!.emitterId);
      let pick: number | null = null;
      let pickCost = Infinity;
      for (const id of pool) {
        const m = ms.get(id)!;
        if (load + m.declaredKg > v.capacityKg) continue;
        const cand = [...route, id];
        // 시간창이 있으면 가까워도 오래 기다려야 하는 곳은 뒤로 미룬다
        const cost = timeWindows
          ? scheduleOf(v, cand, end, ms).stops[route.length].serviceStart
          : meters(here, locOf(m.emitterId));
        if (cost < pickCost && ok(cand)) {
          pick = id;
          pickCost = cost;
        }
      }
      if (pick === null) break;
      route.push(pick);
      pool.delete(pick);
      load += ms.get(pick)!.declaredKg;
    }
    if (route.length === 0) continue;
    const improved = twoOpt(v.depot, route, end, ms, ok);
    plan.savingsOnly += orderMeters(v.depot, route, end, ms);
    plan.total += orderMeters(v.depot, improved, end, ms);
    plan.routes.push({ vehicle: v, stopIds: improved });
  }
  plan.left = [...pool].sort((a, b) => a - b);
  return plan;
}

// §4e: 수거 희망일이 없거나 운행 날짜와 같은 것만 대상
function matchesDate(m: MockStoredManifest, date: string): boolean {
  return m.pickupDate === null || m.pickupDate === date;
}

// ───────────── API 흉내 ─────────────
export const dispatchMock = {
  listVehicles(transporterId?: number): Promise<Vehicle[]> {
    return delay(() => {
      const u = currentUser();
      requireBoardRole(u);
      if (u.role === 'TRANSPORTER_STAFF') {
        if (transporterId !== undefined && transporterId !== u.company?.id)
          fail(403, 'ACCESS_DENIED', '다른 운반 회사의 차량은 볼 수 없습니다.');
        return VEHICLES.filter((v) => v.transporterId === u.company?.id).map(toVehicle);
      }
      return VEHICLES.filter((v) => transporterId === undefined || v.transporterId === transporterId).map(toVehicle);
    });
  },

  listDispatches(params: ListDispatchesParams): Promise<Dispatch[]> {
    return delay(() => {
      const u = currentUser();
      if (params.vehicleId !== undefined && !canUseVehicle(u, vehicleOr404(params.vehicleId)))
        fail(403, 'ACCESS_DENIED', '다른 운반 회사의 배차는 볼 수 없습니다.');
      requireBoardRole(u);
      if (!isDate(params.date)) fail(400, 'INVALID_INPUT', 'date(YYYY-MM-DD)는 필수입니다.');
      const ms = manifestMap();
      return loadDb()
        .dispatches.filter((d) => d.date === params.date)
        .filter((d) => params.vehicleId === undefined || d.vehicleId === params.vehicleId)
        .filter((d) => canUseVehicle(u, vehicleOr404(d.vehicleId)))
        .sort((a, b) => a.vehicleId - b.vehicleId)
        .map((d) => toDispatch(d, ms));
    });
  },

  // §4b-1: REQUESTED이면서 어느 dispatch에도 없는 건. 운반자도 볼 수 있다(당사자 제한 없음).
  listUnassigned(processorId?: number, date?: string): Promise<ManifestSummary[]> {
    return delay(() => {
      const u = currentUser();
      requireBoardRole(u);
      if (date !== undefined && !isDate(date)) fail(400, 'INVALID_INPUT', 'date는 YYYY-MM-DD 형식입니다.');
      const taken = dispatchedIds(loadDb());
      return mockManifestStore
        .load()
        .manifests.filter((m) => m.status === 'REQUESTED' && !taken.has(m.id))
        .filter((m) => processorId === undefined || m.processorId === processorId)
        .filter((m) => date === undefined || matchesDate(m, date))
        .sort((a, b) => a.id - b.id)
        .map(mockManifestStore.toSummary);
    });
  },

  plan(body: PlanRequest): Promise<PlanResponse> {
    return delay(() => {
      const started = performance.now();
      const u = currentUser();
      const vehicles = (body.vehicleIds ?? VEHICLES.map((v) => v.id)).map(vehicleOr404); // 404가 403보다 먼저(§4c-2)
      if (u.role !== 'ADMIN') fail(403, 'ACCESS_DENIED', '자동 배차는 관리자만 실행할 수 있습니다.');
      if (!isDate(body.date)) fail(400, 'INVALID_INPUT', 'date(YYYY-MM-DD)는 필수입니다.');
      if (vehicles.length === 0) fail(400, 'INVALID_INPUT', 'vehicleIds는 비어 있을 수 없습니다.');
      if (!isProcessor(body.processorId)) fail(400, 'INVALID_INPUT', '처리 회사(processorId)를 지정하세요.');

      const db = loadDb();
      const ms = manifestMap();
      // CONFIRMED·DONE이 있는 차량은 건드리지 않고 제외, PLANNED는 지우고 새로 짠다.
      const sameDay = db.dispatches.filter((d) => d.date === body.date);
      const locked = new Set(sameDay.filter((d) => d.status !== 'PLANNED').map((d) => d.vehicleId));
      const targets = vehicles.filter((v) => !locked.has(v.id));
      const replaced = new Set(
        sameDay.filter((d) => d.status === 'PLANNED' && targets.some((v) => v.id === d.vehicleId)).map((d) => d.id),
      );
      const remaining = db.dispatches.filter((d) => !replaced.has(d.id));
      const taken = new Set(remaining.flatMap((d) => d.stopIds));
      const candidates = [...ms.values()].filter(
        (m) =>
          m.status === 'REQUESTED' &&
          m.processorId === body.processorId &&
          !taken.has(m.id) &&
          matchesDate(m, body.date),
      );
      if (candidates.length === 0) fail(409, 'NOTHING_TO_DISPATCH', '자동 배차할 수거 요청이 없습니다.');

      const end = locOf(body.processorId);
      const ids = candidates.map((m) => m.id);
      const timeWindows = body.timeWindows ?? true;
      const plan = buildPlan(targets, ids, end, ms, timeWindows);
      // 시간 제약의 비용: 같은 입력을 시간창 없이 한 번 더 돌린다
      const withoutTw = timeWindows ? buildPlan(targets, ids, end, ms, false) : plan;
      const created: StoredDispatch[] = plan.routes
        .sort((a, b) => a.vehicle.id - b.vehicle.id) // 실제처럼 차량 순
        .map((r) => ({
          id: db.seq++,
          date: body.date,
          status: 'PLANNED',
          version: 0,
          vehicleId: r.vehicle.id,
          processorId: body.processorId,
          stopIds: r.stopIds,
        }));
      db.dispatches = [...remaining, ...created];
      saveDb(db);
      const dispatches = created.map((d) => toDispatch(d, ms));
      return {
        date: body.date,
        dispatches,
        unassigned: plan.left,
        stats: {
          totalMeters: Math.round(plan.total),
          vehicleCount: created.length,
          elapsedMs: Math.max(1, Math.round(performance.now() - started)),
          savingsOnlyMeters: Math.round(plan.savingsOnly),
          vehicleCountWithoutTw: withoutTw.routes.length,
          totalMetersWithoutTw: Math.round(withoutTw.total),
          waitMinutes: dispatches.flatMap((d) => d.stops).reduce((sum, x) => sum + x.waitMinutes, 0),
          unassignedCount: plan.left.length,
          unassignedCountWithoutTw: withoutTw.left.length,
        },
      };
    });
  },

  // §4b-3: 빈 배차 만들기
  createDispatch(body: CreateDispatchRequest): Promise<Dispatch> {
    return delay(() => {
      const u = currentUser();
      const v = vehicleOr404(body.vehicleId);
      if (!canUseVehicle(u, v)) fail(403, 'ACCESS_DENIED', '이 차량의 배차를 만들 권한이 없습니다.');
      if (!isDate(body.date)) fail(400, 'INVALID_INPUT', 'date(YYYY-MM-DD)는 필수입니다.');
      if (!isProcessor(body.processorId)) fail(400, 'INVALID_INPUT', '처리 회사(processorId)를 지정하세요.');
      const db = loadDb();
      if (db.dispatches.some((d) => d.date === body.date && d.vehicleId === v.id))
        fail(409, 'ALREADY_DISPATCHED', `차량 ${v.plate}은(는) ${body.date}에 이미 배차가 있습니다.`);
      const d: StoredDispatch = {
        id: db.seq++,
        date: body.date,
        status: 'PLANNED',
        version: 0,
        vehicleId: v.id,
        processorId: body.processorId,
        stopIds: [],
      };
      db.dispatches.push(d);
      saveDb(db);
      return toDispatch(d, manifestMap());
    });
  },

  // 검사 순서(§4c-2): 404 → 403 → 400 → 409(상태·중복·용량·시간창) → 409 CONCURRENT_MODIFICATION.
  // 404는 경로의 배차 id만이고, 본문의 없는 manifestId는 400이다(§4d-1).
  addStop(id: number, body: AddStopRequest): Promise<Dispatch> {
    return delay(() => {
      const u = currentUser();
      const db = loadDb();
      const d = dispatchOr404(db, id);
      const v = vehicleOr404(d.vehicleId);
      if (!canUseVehicle(u, v)) fail(403, 'ACCESS_DENIED', '이 차량에 배정할 권한이 없습니다.');
      if (!Number.isInteger(body.manifestId)) fail(400, 'INVALID_INPUT', 'manifestId는 필수입니다.');
      if (!Number.isInteger(body.version)) fail(400, 'INVALID_INPUT', 'version을 함께 보내세요.');
      if (body.seq !== null && (!Number.isInteger(body.seq) || body.seq < 1 || body.seq > d.stopIds.length + 1))
        fail(400, 'INVALID_INPUT', `seq는 1~${d.stopIds.length + 1} 또는 null입니다.`);
      const ms = manifestMap();
      const m = ms.get(body.manifestId);
      if (!m) fail(400, 'INVALID_INPUT', `인계서 #${body.manifestId}가 없습니다.`);
      if (m.processorId !== d.processorId)
        fail(400, 'INVALID_INPUT', '이 배차의 처리 회사와 인계서의 처리 회사가 다릅니다.');
      if (!matchesDate(m, d.date))
        fail(400, 'INVALID_INPUT', `인계서의 수거 희망일 ${m.pickupDate} 이 배차 운행일 ${d.date} 과 다릅니다.`); // §4f-7
      if (d.status !== 'PLANNED') fail(409, 'ILLEGAL_TRANSITION', `${d.status} 배차는 수정할 수 없습니다.`);
      if (m.status !== 'REQUESTED') fail(409, 'ILLEGAL_TRANSITION', `${m.status} 인계서는 배차할 수 없습니다.`);
      if (dispatchedIds(db).has(m.id)) fail(409, 'ALREADY_DISPATCHED', `인계서 #${m.id}는 이미 다른 배차에 들어 있습니다.`);
      const kg = totalKg(d.stopIds, ms) + m.declaredKg;
      if (kg > v.capacityKg)
        fail(409, 'CAPACITY_EXCEEDED', `용량 초과: ${kg.toLocaleString()}kg > ${v.capacityKg.toLocaleString()}kg`);
      const end = locOf(d.processorId);
      const next =
        body.seq === null
          ? cheapestInsert(v, d.stopIds, m.id, end, ms)
          : [...d.stopIds.slice(0, body.seq - 1), m.id, ...d.stopIds.slice(body.seq - 1)];
      if (next === null)
        fail(409, 'TIME_WINDOW_VIOLATION', `인계서 ${m.id} 를 시간창 · 근무 시간을 지키며 넣을 자리가 없습니다.`);
      const { violation } = scheduleOf(v, next, end, ms);
      if (violation !== null) fail(409, 'TIME_WINDOW_VIOLATION', violation);
      if (body.version !== d.version) fail(409, 'CONCURRENT_MODIFICATION', '다른 사용자가 먼저 이 배차를 변경했습니다.');
      d.stopIds = next;
      d.version += 1;
      saveDb(db);
      return toDispatch(d, ms);
    });
  },

  removeStop(id: number, manifestId: number, version: number): Promise<Dispatch> {
    return delay(() => {
      const u = currentUser();
      const db = loadDb();
      const d = dispatchOr404(db, id);
      if (!canUseVehicle(u, vehicleOr404(d.vehicleId))) fail(403, 'ACCESS_DENIED', '이 차량을 수정할 권한이 없습니다.');
      if (!Number.isInteger(version)) fail(400, 'INVALID_INPUT', 'version을 함께 보내세요.');
      if (!d.stopIds.includes(manifestId)) fail(400, 'INVALID_INPUT', `인계서 #${manifestId}는 이 배차에 없습니다.`);
      if (d.status !== 'PLANNED') fail(409, 'ILLEGAL_TRANSITION', `${d.status} 배차는 수정할 수 없습니다.`);
      if (version !== d.version) fail(409, 'CONCURRENT_MODIFICATION', '다른 사용자가 먼저 이 배차를 변경했습니다.');
      d.stopIds = d.stopIds.filter((x) => x !== manifestId);
      d.version += 1;
      saveDb(db);
      return toDispatch(d, manifestMap());
    });
  },

  // 확정: 포함된 인계서를 모두 REQUESTED → ASSIGNED (transporterId = 차량의 운반 회사).
  // 하나라도 REQUESTED가 아니면 아무것도 바꾸지 않고 409 (확정 전체 되돌림).
  confirm(id: number, body: ConfirmRequest): Promise<Dispatch> {
    return delay(() => {
      const u = currentUser();
      const db = loadDb();
      const d = dispatchOr404(db, id);
      if (u.role !== 'ADMIN') fail(403, 'ACCESS_DENIED', '배차 확정은 관리자만 할 수 있습니다.');
      if (!Number.isInteger(body.version)) fail(400, 'INVALID_INPUT', 'version을 함께 보내세요.');
      if (d.status !== 'PLANNED') fail(409, 'ILLEGAL_TRANSITION', `${d.status} 배차는 확정할 수 없습니다.`);
      if (d.stopIds.length === 0) fail(409, 'NOTHING_TO_DISPATCH', '정지점이 없는 배차는 확정할 수 없습니다.');
      const mdb = mockManifestStore.load();
      const v = vehicleOr404(d.vehicleId);
      const rows = d.stopIds.map((mid) => mdb.manifests.find((m) => m.id === mid));
      const bad = rows.find((m) => !m || m.status !== 'REQUESTED');
      if (bad !== undefined || rows.some((m) => !m))
        fail(
          409,
          'ILLEGAL_TRANSITION',
          `인계서 #${bad?.id ?? '?'}가 ${bad?.status ?? '없음'} 상태라 확정할 수 없습니다. 확정 전체를 되돌렸습니다.`,
        );
      if (body.version !== d.version) fail(409, 'CONCURRENT_MODIFICATION', '다른 사용자가 먼저 이 배차를 변경했습니다.');
      const admin = MOCK_ACCOUNTS.find((a) => a.user.id === u.id)?.user ?? u;
      rows.forEach((m) => mockManifestStore.assign(m!, v.transporterId, admin, `배차 #${d.id} 확정`));
      mockManifestStore.save(mdb);
      d.status = 'CONFIRMED';
      d.version += 1;
      saveDb(db);
      return toDispatch(d, manifestMap());
    });
  },

  // ── 화면 확인용 도구 (실제 API 아님) ──
  // 다른 사용자가 먼저 바꾼 것처럼 version만 올린다 → 다음 수정·확정이 409 CONCURRENT_MODIFICATION.
  simulateConcurrentEdit(id: number): void {
    const db = loadDb();
    const d = db.dispatches.find((x) => x.id === id);
    if (!d) return;
    d.version += 1;
    saveDb(db);
  },
};

// ───────────── 계근 수신 목(src/weighing/mock)이 쓰는 조회 ─────────────
export const mockDispatchStore = {
  plates: VEHICLES.map((v) => v.plate),
  // 그 차량의 CONFIRMED 배차, 최근 날짜부터. stopIds는 방문 순서. 등록되지 않은 번호판이면 빈 배열
  confirmedOf(plate: string): Array<{ date: string; stopIds: number[] }> {
    const v = VEHICLES.find((x) => x.plate === plate);
    return loadDb()
      .dispatches.filter((d) => d.status === 'CONFIRMED' && d.vehicleId === v?.id)
      .sort((a, b) => b.date.localeCompare(a.date))
      .map(({ date, stopIds }) => ({ date, stopIds }));
  },
  transporterIdOf: (plate: string): number | null => VEHICLES.find((x) => x.plate === plate)?.transporterId ?? null,
  dispatchedIds: (): Set<number> => dispatchedIds(loadDb()),
  // ── 위치추적 목(src/tracking/mock)이 쓰는 것 ──
  vehicles: VEHICLES,
  locationOf: locOf,
  ofDate(date: string): Dispatch[] {
    const ms = manifestMap();
    return loadDb()
      .dispatches.filter((d) => d.date === date)
      .sort((a, b) => a.vehicleId - b.vehicleId)
      .map((d) => toDispatch(d, ms));
  },
  addConfirmed(date: string, vehicleId: number, processorId: number, stopIds: number[]): void {
    const db = loadDb();
    db.dispatches.push({ id: db.seq++, date, status: 'CONFIRMED', version: 1, vehicleId, processorId, stopIds });
    saveDb(db);
  },
};
