// 위치추적·관제 API 목(mock) 서버. VITE_USE_MOCK=true 일 때만 trackingApi.ts가 쓴다.
// 오늘 배차와 인계서 상태는 이 목의 저장소에만 둔다. 배차 보드·인계서·계근 목은 읽기만 하고 쓰지 않으므로
// 관제 화면을 열어도 그 화면들은 그대로다. 오늘이 아닌 날짜는 배차 목의 배차를 그대로 보여 준다.
//   차량 5·7·8: 움직임 / 6: 45초 전에 신호가 끊김(stale) / 9: 배차 없이 차고에 서 있음
// 위치는 실제 시각으로 계산한다(정지점 사이 직선, 일정한 속도).
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { mockDispatchStore } from '../../dispatch/mock/dispatchMock';
import type { Dispatch, LatLng } from '../../dispatch/types';
import { toOffsetIso } from '../../manifest/labels';
import { MOCK_TRACKING_STORAGE_KEY, mockManifestStore } from '../../manifest/mock/mockServer';
import { loadManifestUser } from '../../manifest/session';
import type { ManifestErrorCode, ManifestUser } from '../../manifest/types';
import { shiftDate, todayKst } from '../labels';
import type {
  ControlDispatch,
  ControlResponse,
  PlannedDispatch,
  TrackingErrorCode,
  TrackPoint,
  TrackResponse,
  VehiclePosition,
} from '../types';

const LATENCY_MS = 250;
const STALE_SECONDS = 30;
const RETENTION_DAYS = 7;
const REPORT_MS = 5000;
const STALE_VEHICLE = 6;
const STALE_AGE_MS = 45_000;

// ───────────── 시드: 오늘 배차 [차량, 처리 회사, 배출 회사(방문 순서), 이미 수거한 수] ─────────────
const TODAY: Array<[number, number, number[], number]> = [
  [5, 30, [15, 13, 10, 16], 2],
  [6, 30, [18, 12, 24], 1],
  [7, 30, [26, 14, 22], 1],
  [8, 31, [19, 27], 2],
];
// 배차·인계서 목의 번호(900대, 100대부터)와 겹치지 않는 번호
const FIRST_DISPATCH_ID = 7001;
const FIRST_MANIFEST_ID = 70001;
const SPEED_KMH: Record<number, number> = { 5: 42, 6: 35, 7: 48, 8: 55, 9: 0 };

interface Run {
  vehicleId: number;
  path: LatLng[]; // 차고 → 정지점 → 처리시설
  stops: Array<{ manifestId: number; at: number }>; // at: 출발점부터 m
  start: number; // t0에 와 있던 거리(m)
}

interface TrackingDb {
  disabled: boolean;
  day: string;
  t0: number;
  dispatches: ControlDispatch[]; // 오늘 배차
  runs: Run[];
}

function loadDb(): TrackingDb {
  const raw = sessionStorage.getItem(MOCK_TRACKING_STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as TrackingDb;
    } catch {
      /* 손상되면 새로 */
    }
  }
  return { disabled: false, day: '', t0: 0, dispatches: [], runs: [] };
}

function saveDb(db: TrackingDb): void {
  sessionStorage.setItem(MOCK_TRACKING_STORAGE_KEY, JSON.stringify(db));
}

function fail(
  status: number,
  code: TrackingErrorCode | Extract<ManifestErrorCode, 'ACCESS_DENIED' | 'INVALID_INPUT'> | 'UNAUTHORIZED',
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

// ───────────── 거리·방향·직선 보간 ─────────────
const rad = (deg: number) => (deg * Math.PI) / 180;

function meters(a: LatLng, b: LatLng): number {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

function bearing(a: LatLng, b: LatLng): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// path의 각 점까지 거리(m)
function cumulative(path: LatLng[]): number[] {
  const at = [0];
  for (let i = 1; i < path.length; i++) at.push(at[i - 1] + meters(path[i - 1], path[i]));
  return at;
}

function along(path: LatLng[], at: number[], m: number): LatLng & { heading: number } {
  let i = 1;
  while (i < path.length - 1 && at[i] < m) i++;
  const [a, b] = [path[i - 1], path[i]];
  const t = Math.min(1, Math.max(0, (m - at[i - 1]) / (at[i] - at[i - 1] || 1)));
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t, heading: bearing(a, b) };
}

const pathOf = (d: Dispatch, depot: LatLng): LatLng[] =>
  [depot, ...d.stops, d.processor].map(({ lat, lng }) => ({ lat, lng }));

const vehicleOf = (id: number) => mockDispatchStore.vehicles.find((v) => v.id === id)!;

// 출발 시각부터 stepMs마다 한 점
function trackAlong(path: LatLng[], kmh: number, departMs: number, untilMs: number, fromMs: number): TrackPoint[] {
  const at = cumulative(path);
  const mps = kmh / 3.6;
  const end = Math.min(untilMs, departMs + (at[at.length - 1] / mps) * 1000);
  const points: TrackPoint[] = [];
  for (let t = Math.max(departMs, fromMs); t <= end; t += REPORT_MS) {
    const { lat, lng } = along(path, at, ((t - departMs) / 1000) * mps);
    points.push({ recordedAt: toOffsetIso(new Date(t)), lat, lng, speedKmh: kmh });
  }
  return points;
}

// ───────────── 오늘 운행 ─────────────
function ensureToday(db: TrackingDb): void {
  const today = todayKst();
  if (db.day === today) return;
  db.day = today;
  db.t0 = Date.now();
  db.dispatches = [];
  db.runs = [];
  let manifestId = FIRST_MANIFEST_ID;
  TODAY.forEach(([vehicleId, processorId, emitterIds, picked], k) => {
    const v = vehicleOf(vehicleId);
    const points = emitterIds.map(mockDispatchStore.locationOf);
    const end = mockDispatchStore.locationOf(processorId);
    const path = [v.depot, ...points, end];
    const at = cumulative(path);
    // 계획 도착: 09:00 출발, 도로계수 1.3, 평균 30km/h, 상차 15분(배차 목과 같은 가정)
    const eta = (i: number) => kstMs(today, 9) + Math.round((at[i + 1] * 1.3) / (30_000 / 60) + i * 15) * 60_000;
    const stops = points.map((p, i) => ({
      seq: i + 1,
      manifestId: manifestId++,
      ...p,
      eta: toOffsetIso(new Date(eta(i))),
      manifestStatus: i < picked ? ('IN_TRANSIT' as const) : ('ASSIGNED' as const),
    }));
    db.dispatches.push({
      dispatchId: FIRST_DISPATCH_ID + k,
      vehicleId,
      plate: v.plate,
      status: 'CONFIRMED',
      depot: v.depot,
      stops,
      processor: { ...mockManifestStore.companyIdName(processorId), ...end },
    });
    db.runs.push({
      vehicleId,
      path,
      stops: stops.map((s, i) => ({ manifestId: s.manifestId, at: at[i + 1] })),
      start: at[picked] + (at[picked + 1] - at[picked]) * 0.3,
    });
  });
  saveDb(db);
}

const lastReportMs = (db: TrackingDb, vehicleId: number): number =>
  vehicleId === STALE_VEHICLE ? db.t0 - STALE_AGE_MS : Math.floor((Date.now() - 1000) / 1000) * 1000;

const metersAt = (db: TrackingDb, run: Run, t: number): number =>
  run.start + ((t - db.t0) / 1000) * (SPEED_KMH[run.vehicleId] / 3.6);

// 정지점을 지나면 그 인계서를 "운반 중"으로 바꾼다 → control의 정지점 색과 다음 정지점이 따라 바뀐다
function pickUpPassed(db: TrackingDb): void {
  const passed = new Set(
    db.runs.flatMap((run) => {
      const m = metersAt(db, run, lastReportMs(db, run.vehicleId));
      return run.stops.filter((s) => s.at <= m).map((s) => s.manifestId);
    }),
  );
  const arrived = db.dispatches.flatMap((d) => d.stops).filter((s) => s.manifestStatus === 'ASSIGNED' && passed.has(s.manifestId));
  if (arrived.length === 0) return;
  arrived.forEach((s) => (s.manifestStatus = 'IN_TRANSIT'));
  saveDb(db);
}

// 그날 배차. 오늘은 이 목의 것, 다른 날은 배차 목의 것
function dispatchesOf(db: TrackingDb, user: ManifestUser, date: string): ControlDispatch[] {
  const mine = (d: { vehicleId: number }) => canSee(user, vehicleOf(d.vehicleId).transporterId);
  if (date === todayKst()) return db.dispatches.filter(mine);
  const status = new Map(mockManifestStore.load().manifests.map((m) => [m.id, m.status]));
  return mockDispatchStore
    .ofDate(date)
    .map((d) => ({
      dispatchId: d.id,
      vehicleId: d.vehicle.id,
      plate: d.vehicle.plate,
      status: d.status,
      depot: vehicleOf(d.vehicle.id).depot,
      stops: d.stops.map(({ seq, manifestId, lat, lng, eta }) => ({
        seq,
        manifestId,
        lat,
        lng,
        eta,
        manifestStatus: status.get(manifestId)!,
      })),
      processor: d.processor,
    }))
    .filter(mine);
}

// 검사 순서(§3b-8): 401 → 503 → 그 밖
function enter(): { db: TrackingDb; user: ManifestUser } {
  const user = loadManifestUser();
  if (!user) fail(401, 'UNAUTHORIZED', '로그인이 필요합니다.');
  const db = loadDb();
  ensureToday(db);
  if (db.disabled) fail(503, 'TRACKING_DISABLED', '위치추적이 꺼져 있습니다.');
  pickUpPassed(db);
  return { db, user };
}

function requireRole(user: ManifestUser): void {
  if (user.role !== 'ADMIN' && user.role !== 'TRANSPORTER_STAFF')
    fail(403, 'ACCESS_DENIED', '위치추적은 관리자와 운반자만 볼 수 있습니다.');
}

const canSee = (user: ManifestUser, transporterId: number): boolean =>
  user.role === 'ADMIN' || user.company?.id === transporterId;

const visibleVehicles = (user: ManifestUser) => mockDispatchStore.vehicles.filter((v) => canSee(user, v.transporterId));

function requireDate(date: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))
    fail(400, 'INVALID_INPUT', 'date는 YYYY-MM-DD 형식입니다.');
}

// 원본을 지우고 요약만 남은 날. 보존 기간(오늘~7일 전 RAW, §3b-10) 바로 다음 날 하나만 둔다
export const mockSummaryDate = (): string => shiftDate(todayKst(), -(RETENTION_DAYS + 1));

const kstMs = (date: string, hour: number): number => Date.parse(`${date}T00:00:00+09:00`) + hour * 3_600_000;

// ───────────── API 흉내 ─────────────
export const trackingMock = {
  positions(): Promise<VehiclePosition[]> {
    return delay(() => {
      const { db, user } = enter();
      requireRole(user);
      return visibleVehicles(user).flatMap((v): VehiclePosition[] => {
        const run = db.runs.find((r) => r.vehicleId === v.id);
        // 배차 없는 차량은 9번만 차고에서 위치를 보낸다. 나머지는 위치가 없어 목록에서 빠진다(§3b-7)
        if (!run && v.id !== 9) return [];
        const t = lastReportMs(db, v.id);
        const base = { vehicleId: v.id, plate: v.plate, transporterId: v.transporterId };
        const recorded = {
          recordedAt: toOffsetIso(new Date(t)),
          dispatchId: db.dispatches.find((d) => d.vehicleId === v.id)?.dispatchId ?? null,
          stale: Date.now() - t > STALE_SECONDS * 1000,
        };
        if (!run) return [{ ...base, ...v.depot, speedKmh: 0, heading: null, ...recorded }];
        const at = cumulative(run.path);
        const m = metersAt(db, run, t);
        const arrived = m >= at[at.length - 1];
        return [{ ...base, ...along(run.path, at, m), speedKmh: arrived ? 0 : SPEED_KMH[v.id], ...recorded }];
      });
    });
  },

  control(date: string): Promise<ControlResponse> {
    return delay(() => {
      const { db, user } = enter();
      requireRole(user);
      requireDate(date);
      return { date, dispatches: dispatchesOf(db, user, date) };
    });
  },

  // 꺼졌을 때의 GET /api/dispatches?date=. 위치추적 API가 아니라서 503을 내지 않고, 인계서 상태도 없다
  plannedRoutes(date: string): Promise<PlannedDispatch[]> {
    return delay(() => {
      const user = loadManifestUser();
      if (!user) fail(401, 'UNAUTHORIZED', '로그인이 필요합니다.');
      requireRole(user);
      const db = loadDb();
      ensureToday(db);
      return dispatchesOf(db, user, date).map((d) => ({
        ...d,
        stops: d.stops.map((s) => ({ ...s, manifestStatus: null })),
      }));
    });
  },

  track(vehicleId: number, date: string): Promise<TrackResponse> {
    return delay(() => {
      const { db, user } = enter();
      const v = mockDispatchStore.vehicles.find((x) => x.id === vehicleId);
      if (!v) fail(404, 'VEHICLE_NOT_FOUND', `차량 #${vehicleId}를 찾을 수 없습니다.`);
      requireRole(user);
      if (!canSee(user, v.transporterId)) fail(403, 'ACCESS_DENIED', '다른 운반 회사의 차량입니다.');
      requireDate(date);
      const today = todayKst();
      if (date > today) fail(400, 'INVALID_INPUT', '미래 날짜의 궤적은 볼 수 없습니다.');

      const raw = (points: TrackPoint[]): TrackResponse => ({ vehicleId, date, source: 'RAW', points, summary: null });
      if (date === today) {
        const run = db.runs.find((r) => r.vehicleId === vehicleId);
        if (!run) return raw([]);
        const kmh = SPEED_KMH[vehicleId];
        const departed = db.t0 - (run.start / (kmh / 3.6)) * 1000;
        return raw(trackAlong(run.path, kmh, departed, lastReportMs(db, vehicleId), kstMs(today, 0)));
      }
      const departed = kstMs(date, 9);
      if (date === mockSummaryDate()) {
        const [, processorId, emitterIds] = TODAY.find(([id]) => id === vehicleId) ?? [9, 30, [27, 23, 17], 0];
        const stops = [...emitterIds].reverse().concat(processorId).map(mockDispatchStore.locationOf);
        const points = trackAlong([v.depot, ...stops], 40, departed, Infinity, 0);
        const distance = points.slice(1).reduce((sum, p, i) => sum + meters(points[i], p), 0);
        const last = points[points.length - 1];
        return {
          vehicleId,
          date,
          source: 'SUMMARY',
          points: points.filter((p, i) => i % 6 === 0 || p === last), // 30초마다 1점
          summary: {
            pointCount: points.length,
            distanceKm: Math.round(distance) / 1000,
            firstAt: points[0].recordedAt,
            lastAt: last.recordedAt,
            maxSpeedKmh: 40,
          },
        };
      }
      if (date < mockSummaryDate()) return raw([]);
      const d = mockDispatchStore.ofDate(date).find((x) => x.vehicle.id === vehicleId && x.status !== 'PLANNED');
      return raw(d ? trackAlong(pathOf(d, v.depot), 40, departed, Infinity, 0) : []);
    });
  },

  // ── 화면 확인용 도구 (실제 API 아님) ──
  ownsManifest: (id: number): boolean => id >= FIRST_MANIFEST_ID,
  isDisabled: (): boolean => loadDb().disabled,
  setDisabled(disabled: boolean): void {
    saveDb({ ...loadDb(), disabled });
  },
};
