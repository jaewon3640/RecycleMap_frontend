// W3 API 계약(w3-api-contract.md) 타입 정의.
// 계약을 바꿔야 하면 이 파일보다 계약 문서를 먼저 고친다.

// ───────────── enum (§1) ─────────────
export type CompanyRole = 'EMITTER' | 'TRANSPORTER' | 'PROCESSOR';
export type UserRole = 'EMITTER_STAFF' | 'TRANSPORTER_STAFF' | 'PROCESSOR_STAFF' | 'ADMIN';
export type ManifestStatus =
  | 'REQUESTED'
  | 'ASSIGNED'
  | 'IN_TRANSIT'
  | 'RECEIVED'
  | 'PROCESSED'
  | 'CANCELLED'
  | 'REJECTED';
export type WeighingSource = 'MQTT' | 'MANUAL';
// mqtt-api-contract.md §5b-2. PROPORTIONAL: 트럭을 한 번 달아 신고량 비율로 나눈 건
export type WeighingAllocation = 'SINGLE' | 'PROPORTIONAL';
export type CompanySource = 'PUBLIC' | 'SYNTH';

export const MANIFEST_STATUSES: ManifestStatus[] = [
  'REQUESTED',
  'ASSIGNED',
  'IN_TRANSIT',
  'RECEIVED',
  'PROCESSED',
  'CANCELLED',
  'REJECTED',
];

export const USER_ROLES: UserRole[] = ['EMITTER_STAFF', 'TRANSPORTER_STAFF', 'PROCESSOR_STAFF', 'ADMIN'];

// ───────────── 로그인 응답 확장 (§4) ─────────────
export interface CompanyRef {
  id: number;
  name: string;
  role: CompanyRole;
}

export interface ManifestUser {
  id: number;
  name: string;
  role: UserRole;
  company: CompanyRef | null; // ADMIN은 null일 수 있음
}

// 계약 4b: 기존 필드(nickname, 최상위 role)는 그대로 두고 user를 추가한다.
// 시민 계정은 user가 없거나 user.company가 null일 수 있다. user.role은 ROLE_ 접두사 없이 온다.
export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  nickname?: string;
  role?: string;
  user?: ManifestUser | null;
}

// ───────────── 인계서 (§4) ─────────────
export interface IdName {
  id: number;
  name: string;
}

export interface WasteType {
  id: number;
  code: string;
  name: string;
}

// W4 §4e: 수거 가능 시간 "HH:mm"
export interface TimeWindow {
  open: string;
  close: string;
}

export interface ManifestSummary {
  id: number;
  status: ManifestStatus;
  wasteType: WasteType;
  emitter: IdName;
  transporter: IdName | null; // 배정 전 null
  processor: IdName;
  declaredKg: number;
  netKg: number | null; // 계근 전 null
  pickupDate: string | null; // W4 §4e. YYYY-MM-DD, null이면 날짜 무관
  window: TimeWindow; // 회사 기본값까지 적용한 실제 값
  serviceMinutes: number; // 상차 시간(분), 회사 기본값 적용 후
  createdAt: string;
  updatedAt: string;
}

export interface Weighing {
  grossKg: number;
  tareKg: number;
  netKg: number;
  weighedAt: string;
  source: WeighingSource;
  scaleId: number | null;
  allocation: WeighingAllocation;
  truckNetKg: number | null; // 나누기 전 트럭 전체 순중량
}

export interface HistoryEntry {
  kind: 'TRANSITION' | 'WARNING'; // mqtt-api-contract.md §5b-6. WARNING은 상태 변화 없음(from = to)
  from: ManifestStatus | null;
  to: ManifestStatus;
  actor: IdName;
  at: string;
  memo: string | null;
}

export interface ManifestDetail extends ManifestSummary {
  version: number;
  memo: string | null;
  weighing: Weighing | null;
  history: HistoryEntry[];
  allowedTransitions: ManifestStatus[]; // RECEIVED는 들어가지 않음
  canWeigh?: boolean; // 실제 백엔드는 항상 true/false로 보낸다. 계약상 선택이라 optional 유지
}

export interface ManifestPage {
  items: ManifestSummary[];
  nextCursor: string | null;
}

// ───────────── 요청 본문 ─────────────
export interface CreateManifestRequest {
  wasteTypeId: number;
  declaredKg: number;
  processorId: number;
  memo: string | null;
  // W4 §4e 선택 필드. 빼면 날짜 무관 / 배출 회사 기본값
  pickupDate?: string;
  windowOpen?: string; // "HH:mm"
  windowClose?: string;
  serviceMinutes?: number;
}

export interface TransitionRequest {
  to: ManifestStatus;
  memo: string | null;
  transporterId: number | null;
  version: number;
}

export interface WeighingRequest {
  grossKg: number;
  tareKg: number;
  weighedAt?: string; // 선택. 없으면 서버 현재 시각, 미래 시각이면 400 (계약 4b)
  version: number;
}

export interface ListManifestsParams {
  status?: ManifestStatus;
  cursor?: string | null;
  size?: number;
}

// ───────────── 보조 조회 ─────────────
export interface Company {
  id: number;
  name: string;
  role: CompanyRole;
  district: string;
}

// ───────────── 오류 (§3) ─────────────
// MALFORMED_REQUEST: JSON 형식 오류·없는 enum 값(예: to="FOO"). 본문을 읽기 전에 나므로 404·403보다 먼저 온다.
// 화면은 400 전체를 같은 안내로 보여 준다(ErrorNotice).
export type ManifestErrorCode =
  | 'INVALID_INPUT'
  | 'MALFORMED_REQUEST'
  | 'ACCESS_DENIED'
  | 'MANIFEST_NOT_FOUND'
  | 'ILLEGAL_TRANSITION'
  | 'CONCURRENT_MODIFICATION'
  | 'ALREADY_WEIGHED'
  | 'ALREADY_DISPATCHED' // W4 §4d-2: 계획 배차에 든 인계서를 직접 ASSIGNED로
  | 'LOT_INPUT_INCOMPLETE'; // W8 §3c-5: 로트 투입이 끝나지 않은 인계서를 PROCESSED로
