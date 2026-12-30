// W7 API 계약(w7-api-contract.md §2·§3b) 타입 정의 — 위치추적 · 관제.
// 계약을 바꿔야 하면 이 파일보다 계약 문서를 먼저 고친다.
import type { DispatchStatus, LatLng } from '../dispatch/types';
import type { ManifestStatus } from '../manifest/types';

// GET /api/tracking/positions. 위치가 있는 차량만 온다(§3b-7)
export interface VehiclePosition extends LatLng {
  vehicleId: number;
  plate: string;
  transporterId: number;
  speedKmh: number | null;
  heading: number | null; // 북쪽 0도, 시계 방향
  recordedAt: string;
  dispatchId: number | null; // 그날 CONFIRMED 배차가 없으면 null
  stale: boolean;
}

// GET /api/tracking/control
export interface ControlStop extends LatLng {
  seq: number;
  manifestId: number;
  eta: string;
  manifestStatus: ManifestStatus;
}

export interface ControlDispatch {
  dispatchId: number;
  vehicleId: number;
  plate: string;
  status: DispatchStatus;
  stops: ControlStop[];
}

export interface ControlResponse {
  date: string;
  dispatches: ControlDispatch[];
}

// GET /api/tracking/vehicles/{id}/track
export interface TrackPoint extends LatLng {
  recordedAt: string;
  speedKmh: number | null;
}

export interface TrackSummary {
  pointCount: number;
  distanceKm: number;
  firstAt: string;
  lastAt: string;
  maxSpeedKmh: number | null;
}

export interface TrackResponse {
  vehicleId: number;
  date: string;
  source: 'RAW' | 'SUMMARY';
  points: TrackPoint[];
  summary: TrackSummary | null; // RAW면 항상 null(§3b-3)
}

export type TrackingErrorCode = 'TRACKING_DISABLED' | 'TRACKING_UNAVAILABLE' | 'VEHICLE_NOT_FOUND';
