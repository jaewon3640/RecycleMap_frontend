// 계근 대사·SPC·클레임 API 모듈. 다른 모듈과 같이 VITE_USE_MOCK 하나로 목과 실제 호출을 바꾼다.
//   VITE_USE_MOCK=true → src/discrepancy/mock/discrepancyMock.ts
//   그 외              → 실제 백엔드 (src/api.ts 인스턴스, 401 인터셉터 그대로)
import api from '../api';
import { USE_MOCK } from '../manifest/manifestApi';
import { discrepancyMock } from './mock/discrepancyMock';
import type {
  Claim,
  CreateClaimRequest,
  Discrepancy,
  DiscrepancyRun,
  DiscrepancyRunResult,
  ListClaimsParams,
  ListDiscrepanciesParams,
  Page,
  SpcChartData,
  SpcSummaryRow,
} from './types';

// ───────────── 대사 잡 ─────────────
export async function runDiscrepancy(period: string): Promise<DiscrepancyRunResult> {
  if (USE_MOCK) return discrepancyMock.run(period);
  const { data } = await api.post<DiscrepancyRunResult>('/api/discrepancies/runs', null, { params: { period } });
  return data;
}

// 최신 먼저. period가 없으면 모든 달
export async function listDiscrepancyRuns(period?: string): Promise<DiscrepancyRun[]> {
  if (USE_MOCK) return discrepancyMock.listRuns(period);
  const { data } = await api.get<DiscrepancyRun[]>('/api/discrepancies/runs', { params: { period } });
  return data ?? [];
}

// ───────────── 불일치 ─────────────
export async function listDiscrepancies(params: ListDiscrepanciesParams): Promise<Page<Discrepancy>> {
  if (USE_MOCK) return discrepancyMock.listDiscrepancies(params);
  const { data } = await api.get<Page<Discrepancy>>('/api/discrepancies', { params });
  return data;
}

export async function getDiscrepancy(id: number): Promise<Discrepancy> {
  if (USE_MOCK) return discrepancyMock.getDiscrepancy(id);
  const { data } = await api.get<Discrepancy>(`/api/discrepancies/${id}`);
  return data;
}

export async function dismissDiscrepancy(id: number, memo: string): Promise<void> {
  if (USE_MOCK) return discrepancyMock.dismiss(id, memo);
  await api.post(`/api/discrepancies/${id}/dismiss`, { memo });
}

// ───────────── SPC ─────────────
export async function getSpcSummary(period: string): Promise<SpcSummaryRow[]> {
  if (USE_MOCK) return discrepancyMock.spcSummary(period);
  const { data } = await api.get<SpcSummaryRow[]>('/api/spc/summary', { params: { period } });
  return data ?? [];
}

export async function getSpcChart(generatorId: number, from: string, to: string): Promise<SpcChartData> {
  if (USE_MOCK) return discrepancyMock.spcChart(generatorId, from, to);
  const { data } = await api.get<SpcChartData>(`/api/spc/generators/${generatorId}/chart`, { params: { from, to } });
  return data;
}

// ───────────── 클레임 ─────────────
export async function createClaim(body: CreateClaimRequest): Promise<Claim> {
  if (USE_MOCK) return discrepancyMock.createClaim(body);
  const { data } = await api.post<Claim>('/api/claims', body);
  return data;
}

export async function listClaims(params: ListClaimsParams): Promise<Page<Claim>> {
  if (USE_MOCK) return discrepancyMock.listClaims(params);
  const { data } = await api.get<Page<Claim>>('/api/claims', { params });
  return data;
}

// 조정 원장의 멱등 키는 서버가 "claim-{id}"로 정한다. 화면은 키를 보내지 않는다
export async function acceptClaim(id: number, memo?: string): Promise<Claim> {
  if (USE_MOCK) return discrepancyMock.accept(id, memo);
  const { data } = await api.post<Claim>(`/api/claims/${id}/accept`, memo ? { memo } : {});
  return data;
}

export async function rejectClaim(id: number, memo: string): Promise<Claim> {
  if (USE_MOCK) return discrepancyMock.reject(id, memo);
  const { data } = await api.post<Claim>(`/api/claims/${id}/reject`, { memo });
  return data;
}
