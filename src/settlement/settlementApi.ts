// 정산 API 모듈. W3·W4와 같이 VITE_USE_MOCK 하나로 목과 실제 호출을 바꾼다.
//   VITE_USE_MOCK=true → src/settlement/mock/settlementMock.ts
//   그 외              → 실제 백엔드 (src/api.ts 인스턴스, 401 인터셉터 그대로)
import api from '../api';
import { USE_MOCK } from '../manifest/manifestApi';
import { settlementMock } from './mock/settlementMock';
import type {
  AdjustmentRequest,
  BalanceHistoryParams,
  BalanceHistoryPoint,
  CompanyBalance,
  CreateUnitPriceRequest,
  LedgerPage,
  ListLedgerParams,
  MoneyRequest,
  MoneyResponse,
  ReconcileResult,
  RunResult,
  SettlementRun,
  SettlementSummary,
  UnitPrice,
} from './types';

// ───────────── 단가 ─────────────
export async function listUnitPrices(): Promise<UnitPrice[]> {
  if (USE_MOCK) return settlementMock.listUnitPrices();
  const { data } = await api.get<UnitPrice[]>('/api/unit-prices');
  return data ?? [];
}

export async function createUnitPrice(body: CreateUnitPriceRequest): Promise<UnitPrice> {
  if (USE_MOCK) return settlementMock.createUnitPrice(body);
  const { data } = await api.post<UnitPrice>('/api/unit-prices', body);
  return data;
}

// ───────────── 월 정산 잡 ─────────────
export async function runSettlement(period: string): Promise<RunResult> {
  if (USE_MOCK) return settlementMock.run(period);
  const { data } = await api.post<RunResult>(`/api/settlements/${period}/run`);
  return data;
}

export async function listRuns(): Promise<SettlementRun[]> {
  if (USE_MOCK) return settlementMock.listRuns();
  const { data } = await api.get<SettlementRun[]>('/api/settlements/runs');
  return data ?? [];
}

// ───────────── 원장 · 잔액 · 요약 ─────────────
export async function listLedger(params: ListLedgerParams): Promise<LedgerPage> {
  if (USE_MOCK) return settlementMock.listLedger(params);
  const { data } = await api.get<LedgerPage>('/api/settlements/ledger', {
    params: {
      companyId: params.companyId,
      period: params.period || undefined,
      type: params.type || undefined,
      cursor: params.cursor || undefined,
      size: params.size,
    },
  });
  return { items: data.items ?? [], nextCursor: data.nextCursor ?? null };
}

export async function listBalances(companyId?: number): Promise<CompanyBalance[]> {
  if (USE_MOCK) return settlementMock.listBalances(companyId);
  const { data } = await api.get<CompanyBalance[]>('/api/settlements/balances', { params: { companyId } });
  return data ?? [];
}

export async function listBalanceHistory(params: BalanceHistoryParams): Promise<BalanceHistoryPoint[]> {
  if (USE_MOCK) return settlementMock.balanceHistory(params);
  const { data } = await api.get<BalanceHistoryPoint[]>('/api/settlements/balances/history', { params });
  return data ?? [];
}

export async function getSummary(period: string): Promise<SettlementSummary> {
  if (USE_MOCK) return settlementMock.summary(period);
  const { data } = await api.get<SettlementSummary>(`/api/settlements/${period}/summary`);
  return data;
}

// ───────────── 지급 · 입금 · 조정 (멱등 키는 호출하는 화면이 정한다: idempotency.ts) ─────────────
const withKey = (key: string) => ({ headers: { 'Idempotency-Key': key } });

export async function sendPayments(period: string, body: MoneyRequest, key: string): Promise<MoneyResponse> {
  if (USE_MOCK) return settlementMock.payments(period, body, key);
  const { data } = await api.post<MoneyResponse>(`/api/settlements/${period}/payments`, body, withKey(key));
  return data;
}

export async function sendReceipts(period: string, body: MoneyRequest, key: string): Promise<MoneyResponse> {
  if (USE_MOCK) return settlementMock.receipts(period, body, key);
  const { data } = await api.post<MoneyResponse>(`/api/settlements/${period}/receipts`, body, withKey(key));
  return data;
}

// 201 본문은 지급과 같다 (§2b)
export async function sendAdjustment(body: AdjustmentRequest, key: string): Promise<MoneyResponse> {
  if (USE_MOCK) return settlementMock.adjust(body, key);
  const { data } = await api.post<MoneyResponse>('/api/settlements/adjustments', body, withKey(key));
  return data;
}

// ───────────── 대사 ─────────────
export async function reconcile(): Promise<ReconcileResult> {
  if (USE_MOCK) return settlementMock.reconcile();
  const { data } = await api.post<ReconcileResult>('/api/settlements/reconcile');
  return data;
}
