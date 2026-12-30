// W6 API 계약(w6-api-contract.md) 타입 정의. §4c, §4b가 앞 절보다 우선한다.
// 계약을 바꿔야 하면 이 파일보다 계약 문서를 먼저 고친다.
// 계약의 GENERATOR는 이 저장소의 EMITTER_STAFF(배출 회사 직원)다.

// ───────────── 공통 ─────────────
export interface Page<T> {
  items: T[];
  page: number; // 0부터
  size: number;
  totalElements: number;
  totalPages: number;
}

// ───────────── 불일치 (§1, §4b-5) ─────────────
export type DiscrepancyMethod = 'FIXED' | 'SPC_RULE1' | 'SPC_RULE2';
export type DiscrepancyStatus = 'OPEN' | 'CLAIMED' | 'RESOLVED' | 'DISMISSED';

export interface Discrepancy {
  id: number;
  manifestId: number;
  generatorId: number;
  generatorName: string;
  period: string; // YYYY-MM, 계근한 달(KST)
  declaredKg: number;
  netKg: number;
  errorRate: number; // (netKg − declaredKg) / declaredKg, 소수 4자리
  method: DiscrepancyMethod;
  status: DiscrepancyStatus;
  detectedAt: string;
  runId: number;
  dismissMemo: string | null;
}

export interface ListDiscrepanciesParams {
  period?: string;
  generatorId?: number; // ADMIN만 의미가 있다
  method?: DiscrepancyMethod;
  status?: DiscrepancyStatus;
  page?: number;
  size?: number;
}

// ───────────── 대사 잡 (§3) ─────────────
export type DiscrepancyRunStatus = 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface DiscrepancyRunResult {
  runId: number;
  period: string;
  status: DiscrepancyRunStatus;
  manifestCount: number;
  discrepancyCount: number;
  rerun: boolean;
}

// 실행 기록(§4c-4). 실행 응답과 달리 번호 이름이 runId가 아니라 id다
export interface DiscrepancyRun {
  id: number;
  period: string;
  status: DiscrepancyRunStatus;
  tolerance: number;
  baselineN: number;
  manifestCount: number;
  discrepancyCount: number;
  startedAt: string;
  finishedAt: string | null;
}

// ───────────── SPC (§4) ─────────────
export interface SpcBaseline {
  n: number;
  centerLine: number;
  sigma: number;
  ucl: number;
  lcl: number;
}

export interface SpcPoint {
  manifestId: number;
  measuredAt: string;
  errorRate: number;
  rule1: boolean;
  rule2: boolean;
  inBaseline: boolean;
}

export interface SpcChartData {
  generatorId: number;
  baseline: SpcBaseline | null; // 기준 건수가 모자라면 null
  points: SpcPoint[];
}

export interface SpcSummaryRow {
  generatorId: number;
  name: string;
  points: number; // 그 달 대상 건수
  // 대사가 저장한 불일치 행 수(모든 상태). 대사 전이면 0이다(§4c-1)
  rule1Count: number;
  rule2Count: number;
  fixedCount: number;
  baselineReady: boolean;
  baselineCount: number; // 지금까지(모든 달)의 대상 건수
}

// ───────────── 클레임 (§4, §4b-5) ─────────────
export type ClaimStatus = 'OPEN' | 'ACCEPTED' | 'REJECTED';

export interface Claim {
  id: number;
  discrepancyId: number;
  manifestId: number;
  generatorId: number;
  generatorName: string;
  declaredKg: number;
  netKg: number;
  errorRate: number;
  method: DiscrepancyMethod;
  claimedKg: number;
  reason: string;
  status: ClaimStatus;
  expectedAdjustAmount: number | null; // 서버가 계산. 정산 전이면 null
  settlementPeriod: string | null; // 그 인계서를 청구한 정산 기간(YYYY-MM). 정산 전이면 null
  expectedSettlementPeriod: string | null; // 처리를 끝낸 달(§4c-9). 처리 전이면 null, 정산이 끝났으면 settlementPeriod와 같다
  decidedBy: number | null; // 사용자 id
  decidedAt: string | null;
  decisionMemo: string | null;
  adjustLedgerId: number | null; // 조정액이 0이면 수락해도 null
  createdBy: number;
  createdAt: string;
  version: number;
}

export interface CreateClaimRequest {
  discrepancyId: number;
  claimedKg: number;
  reason: string;
}

export interface ListClaimsParams {
  status?: ClaimStatus;
  page?: number;
  size?: number;
}

// ───────────── 오류 (§5, §4b-1) ─────────────
export type DiscrepancyErrorCode =
  | 'DISCREPANCY_RUNNING'
  | 'CLAIM_EXISTS'
  | 'INVALID_CLAIM_STATUS'
  | 'INVALID_DISCREPANCY_STATUS'
  | 'NOT_SETTLED'
  | 'DISCREPANCY_NOT_FOUND'
  | 'CLAIM_NOT_FOUND'
  | 'RESOURCE_NOT_FOUND';
