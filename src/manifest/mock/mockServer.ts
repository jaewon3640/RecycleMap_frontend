// 전자인계서 API 목(mock) 서버.
// VITE_USE_MOCK=true 일 때만 manifestApi.ts가 이 모듈을 쓴다.
// 계약(w3-api-contract.md, 세부 규칙 4b)의 전이 규칙·권한·검사 순서·오류 응답을 흉내 내서 화면 흐름을 확인하는 용도다.
import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import type {
  Company,
  CompanyRole,
  CreateManifestRequest,
  HistoryEntry,
  IdName,
  ListManifestsParams,
  LoginResponse,
  ManifestDetail,
  ManifestErrorCode,
  ManifestPage,
  ManifestStatus,
  ManifestSummary,
  ManifestUser,
  TimeWindow,
  TransitionRequest,
  WasteType,
  Weighing,
  WeighingRequest,
} from '../types';
import { MANIFEST_STATUSES } from '../types';
import { loadManifestUser } from '../session';
import { toOffsetIso } from '../labels';

// ───────────── 시드 데이터 (계약 §6: 회사 역할별 2곳, 역할별 계정 1개 + 관리자) ─────────────
const COMPANIES: Company[] = [
  { id: 10, name: 'OO제조', role: 'EMITTER', district: '수원시 장안구' },
  { id: 11, name: '△△화학', role: 'EMITTER', district: '화성시' },
  { id: 20, name: 'OO운수', role: 'TRANSPORTER', district: '수원시 권선구' },
  { id: 21, name: '△△물류', role: 'TRANSPORTER', district: '오산시' },
  { id: 30, name: 'OO자원', role: 'PROCESSOR', district: '용인시 처인구' },
  { id: 31, name: '△△환경', role: 'PROCESSOR', district: '평택시' },
  // W4 배차 확인용 배출 회사 (수거 지점이 여러 곳 있어야 경로가 의미 있다)
  { id: 12, name: '가람정밀', role: 'EMITTER', district: '수원시 영통구' },
  { id: 13, name: '나래식품', role: 'EMITTER', district: '수원시 팔달구' },
  { id: 14, name: '다온전자', role: 'EMITTER', district: '수원시 영통구' },
  { id: 15, name: '라온포장', role: 'EMITTER', district: '수원시 권선구' },
  { id: 16, name: '마루가구', role: 'EMITTER', district: '수원시 장안구' },
  { id: 17, name: '바다수산', role: 'EMITTER', district: '화성시' },
  { id: 18, name: '사랑인쇄', role: 'EMITTER', district: '수원시 팔달구' },
  { id: 19, name: '아름섬유', role: 'EMITTER', district: '오산시' },
  { id: 22, name: '자연농산', role: 'EMITTER', district: '용인시 기흥구' },
  { id: 23, name: '차오름금속', role: 'EMITTER', district: '화성시' },
  { id: 24, name: '카라화장품', role: 'EMITTER', district: '수원시 영통구' },
  { id: 25, name: '타래제지', role: 'EMITTER', district: '용인시 기흥구' },
  { id: 26, name: '파랑물산', role: 'EMITTER', district: '수원시 권선구' },
  { id: 27, name: '하늘기계', role: 'EMITTER', district: '오산시' },
];

const WASTE_TYPES: WasteType[] = [
  { id: 1, code: '51-01', name: '폐합성수지' },
  { id: 2, code: '51-02', name: '폐합성고무' },
  { id: 3, code: '51-03', name: '폐목재' },
  { id: 4, code: '51-04', name: '폐금속류' },
  { id: 5, code: '51-05', name: '폐지' },
];

// W4 §4e: 배출 회사 기본 시간창·상차 시간 (기본 09:00~18:00, 15분)
const DEFAULT_PICKUP = { open: '09:00', close: '18:00', serviceMinutes: 15 };
const COMPANY_PICKUP: Record<number, typeof DEFAULT_PICKUP> = {
  15: { open: '10:00', close: '16:00', serviceMinutes: 20 }, // 라온포장: 기본값이 다른 회사
};

export interface MockAccount {
  email: string;
  user: ManifestUser;
}

function companyRef(id: number) {
  const c = COMPANIES.find((x) => x.id === id)!;
  return { id: c.id, name: c.name, role: c.role };
}

export const MOCK_ACCOUNTS: MockAccount[] = [
  {
    email: 'emitter@demo.com',
    user: { id: 1, name: '홍길동', role: 'EMITTER_STAFF', company: companyRef(10) },
  },
  {
    email: 'transporter@demo.com',
    user: { id: 2, name: '김운반', role: 'TRANSPORTER_STAFF', company: companyRef(20) },
  },
  {
    email: 'processor@demo.com',
    user: { id: 3, name: '이처리', role: 'PROCESSOR_STAFF', company: companyRef(30) },
  },
  { email: 'admin@demo.com', user: { id: 4, name: '박관리', role: 'ADMIN', company: null } },
];

// 다른 회사(△△화학) 소속 인계서 — 배출자(OO제조)가 열면 403을 확인할 수 있다.
export const MOCK_FOREIGN_MANIFEST_ID = 101;
// 존재하지 않는 인계서 — 404 MANIFEST_NOT_FOUND 확인용.
export const MOCK_MISSING_MANIFEST_ID = 99999;

// ───────────── 저장소 (sessionStorage에 보관해 새로고침에도 유지) ─────────────
interface StoredManifest {
  id: number;
  status: ManifestStatus;
  wasteTypeId: number;
  emitterId: number;
  transporterId: number | null;
  processorId: number;
  declaredKg: number;
  memo: string | null;
  // W4 §4e. null이면 날짜 무관 / 회사 기본값
  pickupDate: string | null;
  windowOpen: string | null;
  windowClose: string | null;
  serviceMinutes: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  weighing: Weighing | null;
  history: HistoryEntry[];
}

interface MockDb {
  seq: number;
  manifests: StoredManifest[];
}

const STORAGE_KEY = 'mockManifestDb.v7'; // v7: 계근 대사용 과거 이력(#5~40)과 이상치
const LATENCY_MS = 250;

// 계근기 시스템 사용자 (mqtt-api-contract.md §1-2, 로그인 불가)
export const MOCK_SCALE_USER: IdName = { id: 90, name: 'system-scale' };

function actorOf(userId: number): IdName {
  if (userId === MOCK_SCALE_USER.id) return MOCK_SCALE_USER;
  const acc = MOCK_ACCOUNTS.find((a) => a.user.id === userId);
  return acc ? { id: acc.user.id, name: acc.user.name } : { id: userId, name: `사용자${userId}` };
}

function minutesAgo(min: number): string {
  return toOffsetIso(new Date(Date.now() - min * 60_000));
}

// back일 전(KST) hour시부터 지금까지 몇 분인지. 배차 날짜와 계근 날짜를 맞출 때 쓴다.
function minutesSinceKst(back: number, hour: number): number {
  const KST = 9 * 3_600_000;
  const midnight = Math.floor((Date.now() + KST) / 86_400_000) * 86_400_000 - KST;
  return (Date.now() - (midnight - back * 86_400_000 + hour * 3_600_000)) / 60_000;
}

function dayFromToday(offset: number): string {
  return toOffsetIso(new Date(Date.now() + offset * 86_400_000)).slice(0, 10);
}

interface SeedPickup {
  day?: number; // 오늘 기준 수거 희망일(0=오늘)
  window?: [string, string];
  service?: number;
}

// 시드: 상태별 인계서를 고루 만든다. path는 거쳐 온 상태 순서.
function seed(): MockDb {
  const manifests: StoredManifest[] = [];
  let id = MOCK_FOREIGN_MANIFEST_ID;

  const make = (
    emitterId: number,
    processorId: number,
    wasteTypeId: number,
    declaredKg: number,
    path: ManifestStatus[],
    opts: {
      transporterId?: number;
      memo?: string;
      rejectMemo?: string;
      gross?: number;
      tare?: number;
      pickup?: SeedPickup;
      startMin?: number; // 몇 분 전에 요청됐나. 없으면 순번으로 정한다
      scaleId?: number; // 있으면 계근기(MQTT)가 입고시킨 건
      shareKg?: number; // 있으면 트럭 순중량(gross - tare) 중 이 인계서 몫(비례 배분)
      lateMessageId?: string; // 있으면 입고 뒤 늦게 온 계근 경고 행을 붙인다
    } = {},
  ) => {
    const startMin = opts.startMin ?? 60 * 24 * 3 - manifests.length * 120;
    const actorFor = (to: ManifestStatus): number => {
      switch (to) {
        case 'REQUESTED':
          return emitterId === 10 ? 1 : 99;
        case 'ASSIGNED':
          return 4;
        case 'IN_TRANSIT':
          return opts.transporterId === 20 ? 2 : 98;
        case 'CANCELLED':
          return emitterId === 10 ? 1 : 4;
        case 'RECEIVED':
          if (opts.scaleId !== undefined) return MOCK_SCALE_USER.id;
          return processorId === 30 ? 3 : 97;
        default:
          return processorId === 30 ? 3 : 97;
      }
    };
    const history: HistoryEntry[] = path.map((to, i) => ({
      kind: 'TRANSITION',
      from: i === 0 ? null : path[i - 1],
      to,
      actor: actorOf(actorFor(to)),
      at: minutesAgo(startMin - i * 30),
      memo:
        to === 'REJECTED'
          ? opts.rejectMemo ?? '이물질 혼입'
          : to === 'RECEIVED' && opts.scaleId !== undefined
            ? mqttMemo(opts.scaleId)
            : null,
    }));
    const status = path[path.length - 1];
    const weighed = path.includes('RECEIVED');
    const gross = opts.gross ?? 15200;
    const tare = opts.tare ?? 14000;
    const receivedAt = history.find((h) => h.to === 'RECEIVED')?.at;
    const updatedAt = history[history.length - 1].at;
    if (opts.lateMessageId)
      history.push(lateEntry(status, opts.lateMessageId, minutesAgo(startMin - path.length * 30)));
    manifests.push({
      id: id++,
      status,
      wasteTypeId,
      emitterId,
      transporterId: opts.transporterId ?? null,
      processorId,
      declaredKg,
      memo: opts.memo ?? null,
      pickupDate: opts.pickup?.day === undefined ? null : dayFromToday(opts.pickup.day),
      windowOpen: opts.pickup?.window?.[0] ?? null,
      windowClose: opts.pickup?.window?.[1] ?? null,
      serviceMinutes: opts.pickup?.service ?? null,
      version: path.length - 1,
      createdAt: history[0].at,
      updatedAt,
      weighing:
        weighed && receivedAt
          ? {
              grossKg: gross,
              tareKg: tare,
              netKg: opts.shareKg ?? round1(gross - tare),
              weighedAt: receivedAt,
              source: opts.scaleId === undefined ? 'MANUAL' : 'MQTT',
              scaleId: opts.scaleId ?? null,
              allocation: opts.shareKg === undefined ? 'SINGLE' : 'PROPORTIONAL',
              truckNetKg: round1(gross - tare),
            }
          : null,
      history,
    });
  };

  const P = ['REQUESTED', 'ASSIGNED', 'IN_TRANSIT', 'RECEIVED', 'PROCESSED'] as ManifestStatus[];
  // 101: 다른 회사(△△화학 → △△환경) 인계서
  make(11, 31, 2, 800, P.slice(0, 3), { transporterId: 21 });
  make(10, 30, 1, 1200, P.slice(0, 5), { transporterId: 20, memo: '2층 하역장' });
  make(10, 30, 3, 950, P.slice(0, 4), { transporterId: 20, gross: 14950, tare: 14000 });
  make(10, 30, 1, 1200, ['REQUESTED', 'ASSIGNED', 'IN_TRANSIT', 'RECEIVED', 'REJECTED'], {
    transporterId: 20,
    gross: 15100,
    tare: 14000,
  });
  make(10, 31, 5, 400, ['REQUESTED', 'CANCELLED']);
  make(10, 30, 4, 2100, P.slice(0, 3), { transporterId: 20, memo: '지게차 필요' });
  make(10, 30, 1, 1500, P.slice(0, 3), { transporterId: 20 });
  make(10, 30, 2, 700, P.slice(0, 2), { transporterId: 20 });
  make(10, 31, 3, 1800, P.slice(0, 2), { transporterId: 21 });
  make(10, 30, 5, 600, P.slice(0, 1), { memo: '정문 경비실 연락' });
  make(10, 31, 1, 1300, P.slice(0, 1));
  make(11, 30, 4, 900, P.slice(0, 1));
  make(10, 30, 1, 1100, P.slice(0, 1));
  // W4 배차 확인용 수거 요청: 처리 회사 OO자원(30) 18건, △△환경(31) 3건.
  // OO자원 건의 합이 차량 용량 합(26,000kg)을 조금 넘어 자동 배차에서 미배정이 생긴다.
  // 시간창(§4e): 이른 창·늦은 창을 섞어 대기와 순서 변화가 생기게 한다. 25(타래제지)는 내일만 수거할 수 있다.
  const W4: Array<[number, number, number, SeedPickup?]> = [
    [12, 1, 1400, { window: ['09:00', '11:00'] }],
    [13, 5, 900, { window: ['13:00', '15:00'] }],
    [14, 4, 2200],
    [15, 1, 1600],
    [16, 3, 1300, { window: ['09:00', '10:00'] }],
    [17, 2, 1800],
    [18, 5, 700, { window: ['14:00', '16:00'], service: 10 }],
    [19, 1, 1500, { window: ['09:00', '12:00'] }],
    [22, 3, 2000, { window: ['10:00', '12:00'], service: 30 }],
    [23, 4, 2400, { window: ['13:00', '17:00'] }],
    [24, 1, 800, { day: 0 }],
    [25, 5, 1700, { day: 1 }],
    [26, 2, 1100, { window: ['15:00', '17:30'] }],
    [27, 1, 1900],
    [12, 3, 600, { day: 0, window: ['09:30', '11:30'] }],
    [14, 1, 1200],
    [17, 4, 1500],
    [23, 1, 1000],
  ];
  W4.forEach(([emitterId, wasteTypeId, kg, pickup]) =>
    make(emitterId, 30, wasteTypeId, kg, P.slice(0, 1), { pickup }),
  );
  make(13, 31, 1, 1200, P.slice(0, 1));
  make(19, 31, 3, 900, P.slice(0, 1));
  make(27, 31, 5, 1400, P.slice(0, 1));
  // 계근 연동(MQTT) 확인용 #135~#141. 차량에 실린 모습은 배차 목의 시드(CONFIRMED 배차)에 있다.
  // 135·136: 한 배차의 운반 중 2건(→ 비례 배분)
  make(12, 30, 1, 1400, P.slice(0, 3), { transporterId: 20, startMin: 300 });
  make(14, 30, 4, 2200, P.slice(0, 3), { transporterId: 20, startMin: 280 });
  // 137·138: 어제 14시에 트럭 한 대를 한 번 달아 나눈 2건. 14시 30분에 늦은 계근이 와서 둘 다 경고가 있다
  const truck = { transporterId: 21, startMin: minutesSinceKst(1, 12.5), gross: 16830, tare: 14000, scaleId: 7 };
  const [share137, share138] = allocateNet(truck.gross - truck.tare, [1800, 1000]);
  make(17, 30, 2, 1800, P.slice(0, 4), { ...truck, shareKg: share137, lateMessageId: MOCK_LATE_MESSAGE_ID });
  make(23, 30, 1, 1000, P.slice(0, 4), { ...truck, shareKg: share138, lateMessageId: MOCK_LATE_MESSAGE_ID });
  // 139·140: 배차 없이 직접 배정된 △△물류의 운반 중 2건(→ MULTIPLE_CANDIDATES)
  make(11, 30, 4, 1300, P.slice(0, 3), { transporterId: 21, startMin: 240 });
  make(19, 30, 1, 1100, P.slice(0, 3), { transporterId: 21, startMin: 220 });
  // 141: 그제 계근기가 한 건만 달아 입고시킨 건
  make(15, 30, 1, 1600, P.slice(0, 4), {
    transporterId: 20,
    startMin: minutesSinceKst(2, 12.5),
    gross: 15580,
    tare: 14000,
    scaleId: 8,
  });

  return { seq: id, manifests: [...seedProcessed(), ...manifests] };
}

// W5 정산 확인용: 지난 4개월과 이번 달에 처리 완료된 인계서(#41~). 원장·월별 추이를 만들 재료다.
// 값은 순번으로만 정해서 다시 시드해도 같다. 이번 달 건은 1일과 지금 사이에 고르게 둔다.
// W6 SPC 확인용: 그 앞 5개월(#5~40)은 OO제조와 △△화학의 기준 구간을 채운다. 기준은 처음 20건이다.
function seedProcessed(): StoredManifest[] {
  const EMITTERS = [10, 11, 10, 12, 14, 10, 17, 23];
  const KG = [1200, 2400, 900, 1800, 3100, 1500, 2700];
  const KST = 9 * 3_600_000;
  const now = Date.now();
  const kstNow = new Date(now + KST);
  const monthStart = (back: number) => Date.UTC(kstNow.getUTCFullYear(), kstNow.getUTCMonth() - back, 1) - KST;
  const rows: StoredManifest[] = [];
  const add = (
    id: number,
    s: { emitterId: number; transporterId: number; processorId: number; wasteTypeId: number; declaredKg: number; netKg: number; processedAt: number },
  ) => {
    const path: ManifestStatus[] = ['REQUESTED', 'ASSIGNED', 'IN_TRANSIT', 'RECEIVED', 'PROCESSED'];
    const byProcessor = s.processorId === 30 ? 3 : 97;
    const actors = [s.emitterId === 10 ? 1 : 99, 4, s.transporterId === 20 ? 2 : 98, byProcessor, byProcessor];
    const history: HistoryEntry[] = path.map((to, k) => ({
      kind: 'TRANSITION',
      from: k === 0 ? null : path[k - 1],
      to,
      actor: actorOf(actors[k]),
      at: toOffsetIso(new Date(s.processedAt - (path.length - 1 - k) * 3 * 3_600_000)),
      memo: null,
    }));
    rows.push({
      id,
      status: 'PROCESSED',
      wasteTypeId: s.wasteTypeId,
      emitterId: s.emitterId,
      transporterId: s.transporterId,
      processorId: s.processorId,
      declaredKg: s.declaredKg,
      memo: null,
      pickupDate: null,
      windowOpen: null,
      windowClose: null,
      serviceMinutes: null,
      version: 4,
      createdAt: history[0].at,
      updatedAt: history[4].at,
      weighing: {
        grossKg: round1(14000 + s.netKg),
        tareKg: 14000,
        netKg: s.netKg,
        weighedAt: history[3].at,
        source: 'MANUAL',
        scaleId: null,
        allocation: 'SINGLE',
        truckNetKg: s.netKg,
      },
      history,
    });
  };

  // 앞 5개월: 두 회사가 번갈아 가며 평소 오차(±5%)로 신고한다
  const NOISE = [0.034, -0.032, 0.043, -0.011, -0.049, 0.031, 0.005, -0.038, 0.05, -0.02, 0.014];
  for (let i = 0; i < 36; i++) {
    const back = 9 - Math.floor(i / 8);
    const from = monthStart(back);
    const declaredKg = KG[i % KG.length];
    add(5 + i, {
      emitterId: i % 2 === 0 ? 10 : 11,
      transporterId: i % 3 === 2 ? 21 : 20,
      processorId: i % 4 === 3 ? 31 : 30,
      wasteTypeId: (i % 4) + 1,
      declaredKg,
      netKg: round1(declaredKg * (1 + NOISE[i % NOISE.length])),
      processedAt: from + ((monthStart(back - 1) - from) * ((i % 8) + 1)) / 9,
    });
  }

  // W6 이상치. 순번 n → 신고량 대비 계근 비율
  const OUTLIER: Record<number, number> = {
    19: 1.12, // 가람정밀: 기준 건수가 모자라 허용오차로만 잡힌다
    35: 0.86, // 가람정밀
    41: 1.34, // △△화학: 관리한계 이탈(위)
    49: 0.78, // △△화학: 관리한계 이탈(아래), 이번 달
    37: 1.105, // OO제조: 연속 쏠림이면서 허용오차도 넘는 건
  };
  // OO제조는 석 달 전부터 신고량을 약 8% 적게 적는다 → 허용오차 10%로는 안 잡히고 연속 쏠림으로 잡힌다
  const biasedRatio = (n: number) => 1.075 + (n % 4) * 0.004;

  let n = 0;
  for (let back = 4; back >= 0; back--) {
    const from = monthStart(back);
    const until = back === 0 ? now : monthStart(back - 1);
    const count = back === 0 ? 7 : 10 + ((back * 2) % 3);
    for (let i = 0; i < count; i++, n++) {
      const emitterId = EMITTERS[n % EMITTERS.length];
      const transporterId = n % 3 === 2 ? 21 : 20;
      const processorId = n % 4 === 3 ? 31 : 30;
      const declaredKg = KG[n % KG.length];
      const usual = emitterId === 10 && back <= 3 ? biasedRatio(n) : 0.93 + (n % 5) * 0.03;
      const netKg = round1(declaredKg * (OUTLIER[n] ?? usual) + (n % 7) * 0.3);
      const processedAt = from + ((until - from) * (i + 1)) / (count + 1);
      add(41 + n, {
        emitterId,
        transporterId,
        processorId,
        // 폐지(5)는 이번 달에만 넣는다 → 정산 목에서 처리 단가가 없어 skipped로 나온다
        wasteTypeId: back === 0 && i === 3 ? 5 : (n % 4) + 1,
        declaredKg,
        netKg,
        processedAt,
      });
    }
  }
  return rows;
}

function loadDb(): MockDb {
  const raw = sessionStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      return JSON.parse(raw) as MockDb;
    } catch {
      /* 손상되면 새로 시드 */
    }
  }
  const db = seed();
  saveDb(db);
  return db;
}

function saveDb(db: MockDb): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

// 배차 목(src/dispatch/mock)도 같은 초기화 버튼으로 지운다. 인계서 상태와 배차가 어긋나지 않게 함께 지운다.
export const MOCK_DISPATCH_STORAGE_KEY = 'mockDispatchDb.v4';
// 계근 대사·클레임 목(src/discrepancy/mock)의 저장소. 불일치가 인계서의 계근에서 나오므로 함께 지운다.
export const MOCK_DISCREPANCY_STORAGE_KEY = 'mockDiscrepancyDb.v1';
// 정산 목(src/settlement/mock)의 저장소. 원장이 인계서에서 나오므로 함께 지운다.
export const MOCK_SETTLEMENT_STORAGE_KEY = 'mockSettlementDb.v2';
// 계근 수신 목(src/weighing/mock)의 저장소. 수신 피드가 인계서의 계근을 가리키므로 함께 지운다.
export const MOCK_WEIGHING_STORAGE_KEY = 'mockWeighingDb.v5'; // v5: 중복 행의 manifestIds는 빈 배열

// 위치추적 목(src/tracking/mock)의 저장소. 오늘 운행이 배차·인계서에서 나오므로 함께 지운다.
export const MOCK_TRACKING_STORAGE_KEY = 'mockTrackingDb.v1';

// PLANNED 배차에서 이 인계서가 든 것을 찾는다(§4d-2). 배차 목이 이 파일을 import하므로 저장소를 직접 읽는다.
interface StoredPlan {
  status: string;
  version: number;
  stopIds: number[];
}
function findPlanned(manifestId: number) {
  const raw = sessionStorage.getItem(MOCK_DISPATCH_STORAGE_KEY);
  if (!raw) return null;
  const db = JSON.parse(raw) as { dispatches: StoredPlan[] };
  const plan = db.dispatches.find((d) => d.status === 'PLANNED' && d.stopIds.includes(manifestId));
  return plan ? { db, plan } : null;
}

export function resetMockDb(): void {
  sessionStorage.removeItem(STORAGE_KEY);
  sessionStorage.removeItem(MOCK_DISPATCH_STORAGE_KEY);
  sessionStorage.removeItem(MOCK_DISCREPANCY_STORAGE_KEY);
  sessionStorage.removeItem(MOCK_SETTLEMENT_STORAGE_KEY);
  sessionStorage.removeItem(MOCK_WEIGHING_STORAGE_KEY);
  sessionStorage.removeItem(MOCK_TRACKING_STORAGE_KEY);
}

// ───────────── 오류 흉내 (axios 오류 형태로 던져 화면의 오류 처리 경로를 그대로 탄다) ─────────────
function fail(status: number, code: ManifestErrorCode | 'UNAUTHORIZED', message: string): never {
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

function mqttMemo(scaleId: number): string {
  return `MQTT 계근 scale #${scaleId}`;
}

// 시드의 늦은 계근 메시지. 수신 현황 목이 같은 값으로 LATE_IGNORED 행을 만든다.
export const MOCK_LATE_MESSAGE_ID = 'c1d5a0de-0000-4000-8000-000000000137';

// 트럭 순중량을 신고량 비율로 나눈다 (mqtt-api-contract.md §5b-2). declared는 정지점 순서이고,
// 반올림 나머지는 마지막에 더한다. 합이 정확히 맞도록 0.1kg 단위 정수로 계산한다.
export function allocateNet(truckNetKg: number, declared: number[]): number[] {
  const total = Math.round(truckNetKg * 10);
  const sum = declared.reduce((s, kg) => s + kg, 0);
  const split = (round: (x: number) => number) => {
    const shares = declared.map((kg) => round((total * kg) / sum));
    shares[shares.length - 1] += total - shares.reduce((s, x) => s + x, 0);
    return shares;
  };
  const shares = split(Math.round);
  // 아주 가벼우면 앞의 반올림이 전체를 넘어 마지막이 음수가 된다. 그때만 버림으로 나눈다 (백엔드 Allocation과 같음)
  return (shares[shares.length - 1] >= 0 ? shares : split(Math.floor)).map((x) => x / 10);
}

// 늦게 온 계근: 상태는 그대로 두고 경고 행만 남긴다 (mqtt-api-contract.md §1-4)
function lateEntry(status: ManifestStatus, messageId: string, at: string): HistoryEntry {
  return {
    kind: 'WARNING',
    from: status,
    to: status,
    actor: MOCK_SCALE_USER,
    at,
    memo: `늦게 온 계근 무시: messageId ${messageId}`,
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function currentUser(): ManifestUser {
  const u = loadManifestUser();
  if (!u) fail(401, 'UNAUTHORIZED', '로그인이 필요합니다.');
  return u;
}

function isParty(u: ManifestUser, m: StoredManifest): boolean {
  if (u.role === 'ADMIN') return true;
  const cid = u.company?.id;
  return cid !== undefined && (m.emitterId === cid || m.transporterId === cid || m.processorId === cid);
}

function findOr404(db: MockDb, id: number): StoredManifest {
  const m = db.manifests.find((x) => x.id === id);
  if (!m) fail(404, 'MANIFEST_NOT_FOUND', `인계서 #${id}를 찾을 수 없습니다.`);
  return m;
}

function companyIdName(id: number): IdName {
  const c = COMPANIES.find((x) => x.id === id);
  return c ? { id: c.id, name: c.name } : { id, name: `회사${id}` };
}

// 상태 그래프 (계약 §2). RECEIVED는 /weighing으로만 간다.
const NEXT: Record<ManifestStatus, ManifestStatus[]> = {
  REQUESTED: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['IN_TRANSIT', 'CANCELLED'],
  IN_TRANSIT: ['RECEIVED'],
  RECEIVED: ['PROCESSED', 'REJECTED'],
  PROCESSED: [],
  CANCELLED: [],
  REJECTED: [],
};

// 전이별 허용 역할 + 회사 조건
function roleAllows(u: ManifestUser, m: StoredManifest, to: ManifestStatus): boolean {
  const cid = u.company?.id;
  switch (to) {
    case 'ASSIGNED':
      return u.role === 'ADMIN';
    case 'IN_TRANSIT':
      return u.role === 'TRANSPORTER_STAFF' && cid === m.transporterId;
    case 'RECEIVED':
    case 'PROCESSED':
    case 'REJECTED':
      return u.role === 'PROCESSOR_STAFF' && cid === m.processorId;
    case 'CANCELLED':
      return u.role === 'ADMIN' || (u.role === 'EMITTER_STAFF' && cid === m.emitterId);
    default:
      return false;
  }
}

// W4 §4e: 회사 기본값까지 적용한 실제 시간창·상차 시간
function effectivePickup(emitterId: number, m: Pick<StoredManifest, 'windowOpen' | 'windowClose' | 'serviceMinutes'>) {
  const base = COMPANY_PICKUP[emitterId] ?? DEFAULT_PICKUP;
  const window: TimeWindow = { open: m.windowOpen ?? base.open, close: m.windowClose ?? base.close };
  return { window, serviceMinutes: m.serviceMinutes ?? base.serviceMinutes };
}

function toSummary(m: StoredManifest): ManifestSummary {
  return {
    id: m.id,
    status: m.status,
    wasteType: WASTE_TYPES.find((w) => w.id === m.wasteTypeId)!,
    emitter: companyIdName(m.emitterId),
    transporter: m.transporterId === null ? null : companyIdName(m.transporterId),
    processor: companyIdName(m.processorId),
    declaredKg: m.declaredKg,
    netKg: m.weighing?.netKg ?? null,
    pickupDate: m.pickupDate,
    ...effectivePickup(m.emitterId, m),
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };
}

function toDetail(m: StoredManifest, u: ManifestUser): ManifestDetail {
  const allowedTransitions = NEXT[m.status].filter((to) => to !== 'RECEIVED' && roleAllows(u, m, to));
  const canWeigh = m.status === 'IN_TRANSIT' && !m.weighing && roleAllows(u, m, 'RECEIVED');
  return {
    ...toSummary(m),
    version: m.version,
    memo: m.memo,
    weighing: m.weighing,
    history: m.history,
    allowedTransitions,
    canWeigh, // 실제 백엔드는 false도 항상 보낸다
  };
}

function applyTransition(m: StoredManifest, to: ManifestStatus, actor: IdName, memo: string | null) {
  const at = toOffsetIso(new Date());
  m.history.push({ kind: 'TRANSITION', from: m.status, to, actor: { id: actor.id, name: actor.name }, at, memo });
  m.status = to;
  m.version += 1;
  m.updatedAt = at;
}

// ───────────── API 흉내 ─────────────
export const mockServer = {
  login(email: string): Promise<LoginResponse> | null {
    const acc = MOCK_ACCOUNTS.find((a) => a.email === email.trim().toLowerCase());
    if (!acc) return null; // 데모 계정이 아니면 실제 백엔드로 보낸다
    // 계약 4b: 기존 필드(nickname, 최상위 role)는 그대로 두고 user를 추가한다.
    return delay(() => ({
      accessToken: `mock-access-${acc.user.id}`,
      refreshToken: `mock-refresh-${acc.user.id}`,
      nickname: acc.user.name,
      role: acc.user.role,
      user: acc.user,
    }));
  },

  listManifests(params: ListManifestsParams): Promise<ManifestPage> {
    return delay(() => {
      const u = currentUser();
      // 실제 백엔드처럼 범위 밖 size는 잘라 쓰지 않고 400으로 돌려준다.
      const size = params.size ?? 20;
      if (!Number.isInteger(size) || size < 1 || size > 100) fail(400, 'INVALID_INPUT', 'size 는 1 이상 100 이하입니다.');
      const after = params.cursor ? Number(atob(params.cursor)) : Infinity;
      const rows = loadDb()
        .manifests.filter((m) => isParty(u, m))
        .filter((m) => !params.status || m.status === params.status)
        .sort((a, b) => b.id - a.id)
        .filter((m) => m.id < after);
      const page = rows.slice(0, size);
      const nextCursor = rows.length > size ? btoa(String(page[page.length - 1].id)) : null;
      return { items: page.map(toSummary), nextCursor };
    });
  },

  getManifest(id: number): Promise<ManifestDetail> {
    return delay(() => {
      const u = currentUser();
      const m = findOr404(loadDb(), id);
      if (!isParty(u, m)) fail(403, 'ACCESS_DENIED', '이 인계서의 당사자가 아닙니다.');
      return toDetail(m, u);
    });
  },

  createManifest(body: CreateManifestRequest): Promise<ManifestDetail> {
    return delay(() => {
      const u = currentUser();
      if (u.role !== 'EMITTER_STAFF' || !u.company) fail(403, 'ACCESS_DENIED', '배출자만 수거를 요청할 수 있습니다.');
      if (!WASTE_TYPES.some((w) => w.id === body.wasteTypeId)) fail(400, 'INVALID_INPUT', '폐기물 종류를 선택하세요.');
      if (!(body.declaredKg > 0)) fail(400, 'INVALID_INPUT', '신고 무게는 0보다 커야 합니다.');
      if (!COMPANIES.some((c) => c.id === body.processorId && c.role === 'PROCESSOR'))
        fail(400, 'INVALID_INPUT', '처리 회사를 선택하세요.');
      // W4 §4e 선택 필드. 한쪽 시각만 오면 나머지는 회사 기본값으로 채운 뒤 비교한다.
      const pickup = {
        pickupDate: body.pickupDate ?? null,
        windowOpen: body.windowOpen ?? null,
        windowClose: body.windowClose ?? null,
        serviceMinutes: body.serviceMinutes ?? null,
      };
      // 실제 백엔드는 날짜·시각 형식 오류를 본문을 읽는 단계에서 거른다
      if (
        (pickup.pickupDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(pickup.pickupDate)) ||
        [pickup.windowOpen, pickup.windowClose].some((t) => t !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))
      )
        fail(400, 'MALFORMED_REQUEST', '요청 본문을 읽을 수 없습니다.');
      const service = pickup.serviceMinutes;
      if (service !== null && !(Number.isInteger(service) && service >= 1 && service <= 1440))
        fail(400, 'INVALID_INPUT', 'serviceMinutes 는 1 이상 1440 이하의 정수입니다.');
      const { window } = effectivePickup(u.company.id, pickup);
      if (window.open >= window.close)
        fail(400, 'INVALID_INPUT', `시간창 ${window.open} ~ ${window.close} 은(는) 시작이 끝보다 빨라야 합니다 (빈 쪽은 회사 기본값).`);
      const db = loadDb();
      const at = toOffsetIso(new Date());
      const m: StoredManifest = {
        id: db.seq++,
        status: 'REQUESTED',
        wasteTypeId: body.wasteTypeId,
        emitterId: u.company.id,
        transporterId: null,
        processorId: body.processorId,
        declaredKg: round1(body.declaredKg),
        memo: body.memo,
        ...pickup,
        version: 0,
        createdAt: at,
        updatedAt: at,
        weighing: null,
        history: [{ kind: 'TRANSITION', from: null, to: 'REQUESTED', actor: { id: u.id, name: u.name }, at, memo: null }],
      };
      db.manifests.push(m);
      saveDb(db);
      return toDetail(m, u);
    });
  },

  transition(id: number, body: TransitionRequest): Promise<ManifestDetail> {
    return delay(() => {
      const u = currentUser();
      // 실제 백엔드처럼 없는 enum 값은 본문을 읽는 단계에서 400 MALFORMED_REQUEST (404·403보다 먼저)
      const hasTo = body.to !== null && body.to !== undefined;
      if (hasTo && !MANIFEST_STATUSES.includes(body.to)) fail(400, 'MALFORMED_REQUEST', '요청 본문을 읽을 수 없습니다.');
      const db = loadDb();
      const m = findOr404(db, id);
      // 계약 4b 검사 순서: 401 → 404 → 403(당사자·역할) → 400(필수값) → 409 ILLEGAL_TRANSITION → 409 CONCURRENT_MODIFICATION
      if (!isParty(u, m)) fail(403, 'ACCESS_DENIED', '이 인계서의 당사자가 아닙니다.');
      // to가 없으면 역할을 판단할 수 없으므로 400에서 걸러진다.
      if (hasTo && !roleAllows(u, m, body.to)) fail(403, 'ACCESS_DENIED', '이 전이를 할 권한이 없습니다.');
      if (!hasTo) fail(400, 'INVALID_INPUT', 'to 는 필수입니다.');
      if (!Number.isInteger(body.version)) fail(400, 'INVALID_INPUT', 'version을 함께 보내세요.');
      // memo는 REJECTED만 필수 (CANCELLED는 선택)
      if (body.to === 'REJECTED' && !body.memo?.trim()) fail(400, 'INVALID_INPUT', '반려 사유(memo)를 입력하세요.');
      if (body.to === 'ASSIGNED' && !COMPANIES.some((c) => c.id === body.transporterId && c.role === 'TRANSPORTER'))
        fail(400, 'INVALID_INPUT', '운반 회사(transporterId)를 지정하세요.');
      if (body.to === 'RECEIVED' || !NEXT[m.status].includes(body.to))
        fail(409, 'ILLEGAL_TRANSITION', `${m.status}에서 ${body.to}(으)로 바꿀 수 없습니다.`);
      // W4 §4d-2: 계획(PLANNED) 배차에 든 인계서는 직접 배정할 수 없다. 취소는 된다(아래에서 정지점을 뺀다).
      const planned = findPlanned(m.id);
      if (body.to === 'ASSIGNED' && planned)
        fail(409, 'ALREADY_DISPATCHED', `인계서 #${m.id}는 이미 배차에 들어 있습니다.`);
      if (body.version !== m.version)
        fail(409, 'CONCURRENT_MODIFICATION', '다른 사용자가 먼저 이 인계서를 변경했습니다.');
      if (body.to === 'ASSIGNED') m.transporterId = body.transporterId;
      applyTransition(m, body.to, u, body.memo?.trim() || null);
      saveDb(db);
      if (body.to === 'CANCELLED' && planned) {
        // assignedKg·totalMeters·seq는 배차 목이 stopIds에서 계산하므로 정지점과 version만 바꾼다
        planned.plan.stopIds = planned.plan.stopIds.filter((x) => x !== m.id);
        planned.plan.version += 1;
        sessionStorage.setItem(MOCK_DISPATCH_STORAGE_KEY, JSON.stringify(planned.db));
      }
      return toDetail(m, u);
    });
  },

  weigh(id: number, body: WeighingRequest): Promise<ManifestDetail> {
    return delay(() => {
      const u = currentUser();
      const db = loadDb();
      const m = findOr404(db, id);
      if (!isParty(u, m)) fail(403, 'ACCESS_DENIED', '이 인계서의 당사자가 아닙니다.');
      if (!roleAllows(u, m, 'RECEIVED')) fail(403, 'ACCESS_DENIED', '지정된 처리 회사만 계근할 수 있습니다.');
      // 400: 필수값(gross, tare, version). weighedAt은 선택이며 없으면 서버 현재 시각, 미래면 400.
      const { grossKg, tareKg } = body;
      if (!Number.isFinite(grossKg) || !Number.isFinite(tareKg))
        fail(400, 'INVALID_INPUT', '총중량과 공차중량을 입력하세요.');
      if (!Number.isInteger(body.version)) fail(400, 'INVALID_INPUT', 'version을 함께 보내세요.');
      if (grossKg < 0 || tareKg < 0) fail(400, 'INVALID_INPUT', '무게는 음수일 수 없습니다.');
      if (tareKg > grossKg) fail(400, 'INVALID_INPUT', '공차중량(tare)이 총중량(gross)보다 클 수 없습니다.');
      const now = new Date();
      let weighedAt = toOffsetIso(now);
      if (body.weighedAt) {
        const t = new Date(body.weighedAt);
        if (Number.isNaN(t.getTime())) fail(400, 'INVALID_INPUT', '계근 시각 형식이 올바르지 않습니다.');
        if (t.getTime() > now.getTime()) fail(400, 'INVALID_INPUT', '계근 시각은 미래일 수 없습니다.');
        weighedAt = body.weighedAt;
      }
      // 409: 이미 계근됐으면 ILLEGAL_TRANSITION 대신 ALREADY_WEIGHED
      if (m.weighing) fail(409, 'ALREADY_WEIGHED', '이미 계근된 인계서입니다.');
      if (m.status !== 'IN_TRANSIT') fail(409, 'ILLEGAL_TRANSITION', `${m.status} 상태에서는 계근할 수 없습니다.`);
      if (body.version !== m.version)
        fail(409, 'CONCURRENT_MODIFICATION', '다른 사용자가 먼저 이 인계서를 변경했습니다.');
      m.weighing = {
        grossKg: round1(grossKg),
        tareKg: round1(tareKg),
        netKg: round1(grossKg - tareKg),
        weighedAt,
        source: 'MANUAL',
        scaleId: null,
        allocation: 'SINGLE',
        truckNetKg: round1(grossKg - tareKg),
      };
      applyTransition(m, 'RECEIVED', u, null);
      saveDb(db);
      return toDetail(m, u);
    });
  },

  listWasteTypes(): Promise<WasteType[]> {
    return delay(() => WASTE_TYPES);
  },

  // role이 없으면 서버처럼 전체를 이름순으로 준다
  listCompanies(role?: CompanyRole): Promise<Company[]> {
    return delay(() =>
      role ? COMPANIES.filter((c) => c.role === role) : [...COMPANIES].sort((a, b) => a.name.localeCompare(b.name, 'ko')),
    );
  },

  // ── 화면 확인용 도구 (실제 API 아님) ──
  // 다른 사용자가 먼저 바꾼 것처럼 version만 올린다 → 다음 전이·계근이 409 CONCURRENT_MODIFICATION.
  simulateConcurrentEdit(id: number): void {
    const db = loadDb();
    const m = db.manifests.find((x) => x.id === id);
    if (!m) return;
    m.version += 1;
    saveDb(db);
  },

  // 다른 처리자가 먼저 계근한 것처럼 만든다 → 이 화면의 계근이 409 ALREADY_WEIGHED.
  simulateWeighedElsewhere(id: number): void {
    const db = loadDb();
    const m = db.manifests.find((x) => x.id === id);
    if (!m || m.weighing || m.status !== 'IN_TRANSIT') return;
    const processorUser = MOCK_ACCOUNTS.find((a) => a.user.role === 'PROCESSOR_STAFF')!.user;
    m.weighing = {
      grossKg: 15000,
      tareKg: 14000,
      netKg: 1000,
      weighedAt: toOffsetIso(new Date()),
      source: 'MANUAL',
      scaleId: null,
      allocation: 'SINGLE',
      truckNetKg: 1000,
    };
    applyTransition(m, 'RECEIVED', processorUser, null);
    saveDb(db);
  },
};

// ───────────── 배차 목(src/dispatch/mock)이 쓰는 저장소 접근 ─────────────
// 배차 확정 시 인계서를 REQUESTED → ASSIGNED로 바꿔야 하므로 같은 저장소를 공유한다(실제의 manifestPort 역할).
export const mockManifestStore = {
  load: loadDb,
  save: saveDb,
  companies: COMPANIES,
  wasteTypes: WASTE_TYPES,
  companyIdName,
  toSummary,
  pickupOf: (m: StoredManifest) => effectivePickup(m.emitterId, m),
  // 확정용 전이. 상태·버전 검사는 호출하는 쪽(배차 목)이 먼저 한다.
  assign(m: StoredManifest, transporterId: number, actor: ManifestUser, memo: string) {
    m.transporterId = transporterId;
    applyTransition(m, 'ASSIGNED', actor, memo);
  },
  toDetail,
  // 계근기 계근 기록 + RECEIVED 전이. 자동 매칭과 보류 큐의 수동 매칭이 같이 쓴다. 상태 검사는 호출하는 쪽이 한다.
  // shareKg를 주면 비례 배분: gross·tare는 트럭 값 그대로 두고 netKg만 나눈 몫으로 적는다.
  receiveByScale(
    m: StoredManifest,
    w: { grossKg: number; tareKg: number; weighedAt: string; scaleId: number | null; shareKg?: number },
    actor: IdName,
    memo?: string,
  ) {
    const truckNetKg = round1(w.grossKg - w.tareKg);
    m.weighing = {
      grossKg: round1(w.grossKg),
      tareKg: round1(w.tareKg),
      netKg: w.shareKg ?? truckNetKg,
      weighedAt: w.weighedAt,
      source: 'MQTT',
      scaleId: w.scaleId,
      allocation: w.shareKg === undefined ? 'SINGLE' : 'PROPORTIONAL',
      truckNetKg,
    };
    applyTransition(m, 'RECEIVED', actor, memo ?? mqttMemo(w.scaleId ?? 0));
  },
  // 위치추적 목의 오늘 운행용. 배차 완료(일부는 운반 중) 인계서를 만들고 id를 준 순서대로 돌려준다.
  addCarried(rows: Array<{ emitterId: number; processorId: number; transporterId: number; pickedUp: boolean }>): number[] {
    const db = loadDb();
    const created = rows.map((r, i): StoredManifest => {
      const path: ManifestStatus[] = ['REQUESTED', 'ASSIGNED', ...(r.pickedUp ? (['IN_TRANSIT'] as const) : [])];
      const actors = [r.emitterId === 10 ? 1 : 99, 4, r.transporterId === 20 ? 2 : 98];
      const history: HistoryEntry[] = path.map((to, k) => ({
        kind: 'TRANSITION',
        from: k === 0 ? null : path[k - 1],
        to,
        actor: actorOf(actors[k]),
        at: minutesAgo((3 - k) * 30),
        memo: null,
      }));
      return {
        id: db.seq++,
        status: path[path.length - 1],
        wasteTypeId: (i % WASTE_TYPES.length) + 1,
        emitterId: r.emitterId,
        transporterId: r.transporterId,
        processorId: r.processorId,
        declaredKg: 500 + i * 100,
        memo: null,
        pickupDate: null,
        windowOpen: null,
        windowClose: null,
        serviceMinutes: null,
        version: path.length - 1,
        createdAt: history[0].at,
        updatedAt: history[history.length - 1].at,
        weighing: null,
        history,
      };
    });
    db.manifests.push(...created);
    saveDb(db);
    return created.map((m) => m.id);
  },
  // 배차 완료인 건만 운반 중으로 바꾼다(차량이 정지점을 지났을 때)
  pickUp(ids: number[]) {
    const db = loadDb();
    const targets = db.manifests.filter((m) => m.status === 'ASSIGNED' && ids.includes(m.id));
    if (targets.length === 0) return;
    targets.forEach((m) => applyTransition(m, 'IN_TRANSIT', actorOf(m.transporterId === 20 ? 2 : 98), null));
    saveDb(db);
  },
  addLateWarning(m: StoredManifest, messageId: string) {
    m.history.push(lateEntry(m.status, messageId, toOffsetIso(new Date())));
  },
};
export type MockStoredManifest = StoredManifest;
