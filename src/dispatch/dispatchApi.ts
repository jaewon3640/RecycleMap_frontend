// 배차 API 모듈. W3 manifestApi.ts와 같이 VITE_USE_MOCK 하나로 목과 실제 호출을 바꾼다.
//   VITE_USE_MOCK=true → src/dispatch/mock/dispatchMock.ts
//   그 외              → 실제 백엔드 (src/api.ts 인스턴스, 401 인터셉터 그대로)
import api from '../api';
import { USE_MOCK } from '../manifest/manifestApi';
import type { ManifestSummary } from '../manifest/types';
import { dispatchMock } from './mock/dispatchMock';
import type {
  AddStopRequest,
  ConfirmRequest,
  CreateDispatchRequest,
  Dispatch,
  ListDispatchesParams,
  PlanRequest,
  PlanResponse,
  Vehicle,
} from './types';

export async function listVehicles(transporterId?: number): Promise<Vehicle[]> {
  if (USE_MOCK) return dispatchMock.listVehicles(transporterId);
  const { data } = await api.get<Vehicle[]>('/api/vehicles', { params: { transporterId } });
  return data ?? [];
}

export async function listDispatches(params: ListDispatchesParams): Promise<Dispatch[]> {
  if (USE_MOCK) return dispatchMock.listDispatches(params);
  const { data } = await api.get<Dispatch[]>('/api/dispatches', {
    params: { date: params.date, vehicleId: params.vehicleId },
  });
  return data ?? [];
}

// §4b-1: REQUESTED이면서 어느 dispatch에도 없는 인계서. 날짜 인자 없음.
export async function listUnassigned(processorId?: number): Promise<ManifestSummary[]> {
  if (USE_MOCK) return dispatchMock.listUnassigned(processorId);
  const { data } = await api.get<ManifestSummary[]>('/api/dispatches/unassigned', { params: { processorId } });
  return data ?? [];
}

export async function planDispatches(body: PlanRequest): Promise<PlanResponse> {
  if (USE_MOCK) return dispatchMock.plan(body);
  const { data } = await api.post<PlanResponse>('/api/dispatches/plan', body);
  return data;
}

// §4b-3: 빈 배차 만들기
export async function createDispatch(body: CreateDispatchRequest): Promise<Dispatch> {
  if (USE_MOCK) return dispatchMock.createDispatch(body);
  const { data } = await api.post<Dispatch>('/api/dispatches', body);
  return data;
}

export async function addStop(dispatchId: number, body: AddStopRequest): Promise<Dispatch> {
  if (USE_MOCK) return dispatchMock.addStop(dispatchId, body);
  const { data } = await api.post<Dispatch>(`/api/dispatches/${dispatchId}/stops`, body);
  return data;
}

export async function removeStop(dispatchId: number, manifestId: number, version: number): Promise<Dispatch> {
  if (USE_MOCK) return dispatchMock.removeStop(dispatchId, manifestId, version);
  const { data } = await api.delete<Dispatch>(`/api/dispatches/${dispatchId}/stops/${manifestId}`, {
    params: { version },
  });
  return data;
}

export async function confirmDispatch(dispatchId: number, body: ConfirmRequest): Promise<Dispatch> {
  if (USE_MOCK) return dispatchMock.confirm(dispatchId, body);
  const { data } = await api.post<Dispatch>(`/api/dispatches/${dispatchId}/confirm`, body);
  return data;
}
