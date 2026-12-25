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

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user?: ManifestUser;
  // 기존(시민용) 응답 필드 — 계약 확장 전 백엔드 호환
  nickname?: string;
  role?: string;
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

export interface ManifestSummary {
  id: number;
  status: ManifestStatus;
  wasteType: WasteType;
  emitter: IdName;
  transporter: IdName | null; // 배정 전 null
  processor: IdName;
  declaredKg: number;
  netKg: number | null; // 계근 전 null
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
}

export interface HistoryEntry {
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
  canWeigh?: boolean;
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
  weighedAt: string;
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
export type ManifestErrorCode =
  | 'INVALID_INPUT'
  | 'ACCESS_DENIED'
  | 'MANIFEST_NOT_FOUND'
  | 'ILLEGAL_TRANSITION'
  | 'CONCURRENT_MODIFICATION'
  | 'ALREADY_WEIGHED';
