// W5 API 계약(w5-api-contract.md) 타입 정의.
// 계약을 바꿔야 하면 이 파일보다 계약 문서를 먼저 고친다.
import type { CompanyRef, CompanyRole, WasteType } from '../manifest/types';

// ───────────── 원장 (§0) ─────────────
// 금액은 원 단위 정수이고 부호가 붙는다. + = 회사가 플랫폼에 낼 돈, − = 플랫폼이 회사에 줄 돈
export type LedgerType = 'CHARGE' | 'PAYABLE' | 'PAYMENT' | 'RECEIPT' | 'ADJUST';
export const LEDGER_TYPES: LedgerType[] = ['CHARGE', 'PAYABLE', 'PAYMENT', 'RECEIPT', 'ADJUST'];

export interface LedgerEntry {
  id: number;
  company: CompanyRef;
  type: LedgerType;
  amount: number;
  manifestId: number | null;
  period: string; // YYYY-MM
  memo: string | null;
  createdAt: string;
}

export interface LedgerPage {
  items: LedgerEntry[];
  nextCursor: string | null;
}

export interface ListLedgerParams {
  companyId?: number; // ADMIN만 의미가 있다. 다른 역할은 서버가 무시하고 자기 회사만 준다
  period?: string;
  type?: LedgerType;
  cursor?: string | null;
  size?: number;
}

// ───────────── 단가 (§2) ─────────────
export interface UnitPrice {
  id: number;
  wasteType: WasteType;
  partyRole: CompanyRole;
  pricePerTon: number;
  validFrom: string; // YYYY-MM-DD
}

export interface CreateUnitPriceRequest {
  wasteTypeId: number;
  partyRole: CompanyRole;
  pricePerTon: number;
  validFrom: string;
}

// ───────────── 월 정산 잡 (§2) ─────────────
export type RunStatus = 'RUNNING' | 'DONE' | 'FAILED';

export interface RunResult {
  period: string;
  status: RunStatus;
  manifestCount: number;
  ledgerCount: number;
  skipped: Array<{ manifestId: number; reason: string }>;
  rerun: boolean;
  elapsedMs: number;
}

export interface SettlementRun {
  period: string;
  status: RunStatus;
  manifestCount: number;
  startedAt: string;
  finishedAt: string | null;
}

// ───────────── 잔액 · 요약 (§2) ─────────────
export type BalanceSource = 'LEDGER' | 'SNAPSHOT';

export interface CompanyBalance {
  company: CompanyRef;
  balance: number;
  source: BalanceSource;
  asOf: string;
}

// 월별 추이 (§2b, §2c). from·to는 YYYY-MM이고 둘 다 포함한다. 둘 다 생략하면 최근 12개월
export interface BalanceHistoryParams {
  companyId?: number; // ADMIN만 의미가 있다. 다른 역할은 서버가 자기 회사로 정한다
  from?: string;
  to?: string;
}

export interface BalanceHistoryPoint {
  period: string;
  closingBalance: number;
}

export interface SummaryRow {
  company: CompanyRef;
  netKg: number;
  charge: number;
  payable: number;
  paid: number;
  received: number;
  adjust: number;
  balance: number; // 그 달 원장의 합(그 달 순변동)
  closingBalance: number; // 그 달 말까지의 누적 잔액 (§2b)
}

export interface SettlementSummary {
  period: string;
  rows: SummaryRow[];
  totals: { charge: number; payable: number; platformMargin: number };
}

// ───────────── 지급 · 입금 · 조정 (§2, Idempotency-Key 필수) ─────────────
export interface MoneyItem {
  companyId: number;
  amount: number; // 양의 정수
  memo: string | null;
}

export interface MoneyRequest {
  items: MoneyItem[];
}

export interface AdjustmentRequest {
  companyId: number;
  amount: number; // 부호 포함, 0 불가
  period: string;
  memo: string;
}

export interface MoneyResponse {
  ledgerIds: number[];
  replayed: boolean;
}

// ───────────── 대사 (§2) ─────────────
export interface ReconcileResult {
  checked: number;
  mismatches: Array<{ companyId: number; ledgerSum: number; snapshot: number; fixed: boolean }>;
}

// ───────────── 오류 (§3) ─────────────
export type SettlementErrorCode =
  | 'SETTLEMENT_RUNNING'
  | 'DUPLICATE_PRICE'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'OVERPAYMENT';
