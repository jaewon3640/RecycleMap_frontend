// W8 계약(w8-lot-contract.md) 타입 정의. §3d, §3c, §3b, §3 순서로 우선한다.
// 계약을 바꿔야 하면 이 파일보다 계약 문서를 먼저 고친다.

// ───────────── 라인 (§1, §3b-1) ─────────────
export type LineType = 'SORTING' | 'SHREDDING' | 'COMPACTING';
export type LineState = 'RUNNING' | 'IDLE' | 'DOWN';

export interface ProcessLine {
  id: number;
  name: string;
  type: LineType;
  ratedKgPerHour: number;
  active: boolean;
  currentState: LineState | null; // 이벤트가 없으면 null
  openLotId: number | null;
}

export interface LineRequest {
  name: string;
  type: LineType;
  ratedKgPerHour: number;
}

// type은 만든 뒤에 바꿀 수 없다
export type LinePatch = Partial<Omit<LineRequest, 'type'> & { active: boolean }>;

// ───────────── 로트 (§3, §3b-2) ─────────────
export type LotStatus = 'OPEN' | 'CLOSED';

export interface LotSummary {
  id: number;
  lineId: number;
  lineName: string;
  status: LotStatus;
  startedAt: string;
  endedAt: string | null;
  inputKg: number;
  outputKg: number;
  lossKg: number | null; // 마감 전 null
  lossRate: number | null; // 소수 4자리 비율
  lossWarning: boolean;
  lossWarningRate: number; // 서버 설정값(§3d-3). 이보다 크면 경고
}

// manifestId와 sourceOutputId 중 하나만 값이 있다
export interface LotInput {
  id: number;
  manifestId: number | null;
  sourceOutputId: number | null;
  label: string;
  kg: number;
}

export interface LotOutput {
  id: number;
  productType: string;
  kg: number;
  residue: boolean;
  parentOutputId: number | null; // 마감 때 정하는 대표 원료(§3c-10). 작업 중에는 null
  remainingKg: number; // kg − 재투입 합
}

export interface LotDetail extends LotSummary {
  inputs: LotInput[];
  outputs: LotOutput[];
}

export interface StartedLot {
  id: number;
  status: LotStatus;
  startedAt: string;
}

export interface ListLotsParams {
  lineId?: number;
  status?: LotStatus;
  page?: number;
  size?: number;
}

export type LotInputRequest = { manifestId: number; kg: number } | { sourceOutputId: number; kg: number };

export interface LotOutputRequest {
  productType: string;
  kg: number;
  residue: boolean;
}

// 처리시설의 산출물 목록 (§3b-3)
export interface OutputItem {
  id: number;
  lotId: number;
  lineName: string;
  productType: string;
  kg: number;
  remainingKg: number;
  residue: boolean;
  createdAt: string;
}

export interface ListOutputsParams {
  available?: boolean; // true면 남은 양이 있는 것만
  residue?: boolean; // 잔재물만(true) 또는 잔재물 제외(false). 없으면 전부(§3d-1)
  page?: number;
  size?: number;
}

// 인계서의 로트 투입 현황 (§3b-4)
export interface LotAvailability {
  weighedKg: number;
  inputKg: number; // OPEN + CLOSED
  closedInputKg: number; // CLOSED만
  remainingKg: number;
  lotRequired: boolean; // 도착 처리시설에 활성 라인이 있으면 true
}

// 투입할 수 있는 인계서: RECEIVED이고 남은 양이 있는 것 (§3c-19)
export interface InputManifest {
  manifestId: number;
  emitterName: string;
  wasteTypeName: string;
  weighedKg: number;
  inputKg: number;
  remainingKg: number;
}

// ───────────── 추적 (§3b-5) ─────────────
export type TraceKind = 'OUTPUT' | 'LOT' | 'MANIFEST';

// kg: OUTPUT = 산출, LOT = 투입 합, MANIFEST = 그 로트에 투입된 양(정방향 루트만 계근 순중량)
export interface TraceNode {
  kind: TraceKind;
  id: number;
  label: string;
  kg: number;
  repeated?: boolean; // 앞에서 이미 펼친 로트(§3c-11). children이 없다
}

export interface TraceTree {
  node: TraceNode;
  children: TraceTree[];
}

export interface TraceEmitter {
  companyId: number;
  name: string;
  kg: number; // 트리에 나온 인계서 투입 kg의 단순 합
}

export interface TraceResponse extends TraceTree {
  emitters?: TraceEmitter[]; // 역방향만
  depth: number; // 로트 단계 수
  hiddenCount: number;
  truncated: boolean;
}

// ───────────── 가동률 (§3, §4) ─────────────
export interface OeeDay {
  day: string; // YYYY-MM-DD
  availability: number;
  performance: number | null; // 가동 0분이면 null, 1을 넘을 수 있다
  lossRate: number | null; // 그날 마감한 로트가 없으면 null
  runningMin: number;
  plannedMin: number;
  processedKg: number;
}

export interface OeeRunResult {
  day: string;
  lineCount: number;
  status: string;
}

// ───────────── 오류 (§5, §3c-1·3) ─────────────
export type LotErrorCode =
  | 'LINE_NOT_FOUND'
  | 'LOT_NOT_FOUND'
  | 'OUTPUT_NOT_FOUND'
  | 'ACCESS_DENIED'
  | 'INPUT_EXCEEDS_AVAILABLE'
  | 'MANIFEST_NOT_ELIGIBLE'
  | 'MASS_BALANCE_VIOLATION'
  | 'INVALID_INPUT'
  | 'RESOURCE_NOT_FOUND'
  | 'DUPLICATE_LINE_NAME'
  | 'LINE_INACTIVE'
  | 'LOT_CLOSED'
  | 'LOT_ALREADY_OPEN'
  | 'LOT_INPUT_INCOMPLETE'
  | 'CONCURRENT_MODIFICATION';
