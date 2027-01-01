// 위치추적·관제 API 모듈. 다른 모듈과 같이 VITE_USE_MOCK 하나로 목과 실제 호출을 바꾼다.
//   VITE_USE_MOCK=true → src/tracking/mock/trackingMock.ts
//   그 외              → 실제 백엔드 (src/api.ts 인스턴스, 401 인터셉터 그대로)
// signal은 화면을 떠나거나 날짜를 바꿀 때 진행 중인 요청을 끊는 데 쓴다. 목은 무시한다.
import api from '../api';
import { listDispatches } from '../dispatch/dispatchApi';
import { USE_MOCK } from '../manifest/manifestApi';
import { trackingMock } from './mock/trackingMock';
import type { ControlResponse, PlannedDispatch, TrackResponse, VehiclePosition } from './types';

export async function listPositions(signal?: AbortSignal): Promise<VehiclePosition[]> {
  if (USE_MOCK) return trackingMock.positions();
  const { data } = await api.get<VehiclePosition[]>('/api/tracking/positions', { signal });
  return data ?? [];
}

export async function getControl(date: string, signal?: AbortSignal): Promise<ControlResponse> {
  if (USE_MOCK) return trackingMock.control(date);
  const { data } = await api.get<ControlResponse>('/api/tracking/control', { params: { date }, signal });
  return data;
}

// 위치추적이 꺼졌을 때(503 TRACKING_DISABLED) control 대신 쓴다. 위치추적 API가 아니라 배차 API다
export async function listPlannedRoutes(date: string): Promise<PlannedDispatch[]> {
  if (USE_MOCK) return trackingMock.plannedRoutes(date);
  return (await listDispatches({ date })).map((d) => ({
    dispatchId: d.id,
    vehicleId: d.vehicle.id,
    plate: d.vehicle.plate,
    status: d.status,
    depot: d.vehicle.depot ?? { lat: null, lng: null },
    stops: d.stops.map(({ seq, manifestId, lat, lng, eta }) => ({ seq, manifestId, lat, lng, eta, manifestStatus: null })),
    processor: d.processor,
  }));
}

export async function getTrack(vehicleId: number, date: string, signal?: AbortSignal): Promise<TrackResponse> {
  if (USE_MOCK) return trackingMock.track(vehicleId, date);
  const { data } = await api.get<TrackResponse>(`/api/tracking/vehicles/${vehicleId}/track`, { params: { date }, signal });
  return data;
}
