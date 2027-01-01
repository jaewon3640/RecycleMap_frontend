// W7 API 계약(w7-api-contract.md §2·§3b·§3c) 타입 정의 — 위치추적 · 관제.
// 계약을 바꿔야 하면 이 파일보다 계약 문서를 먼저 고친다.
import type { DispatchStatus, LatLng } from '../dispatch/types';
import type { IdName, ManifestStatus } from '../manifest/types';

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

// 좌표가 등록되지 않은 곳은 lat·lng가 null이다(§3d)
export interface Place {
  lat: number | null;
  lng: number | null;
}

// 경로 선은 depot → stops → processor (§3c-1)
export interface ControlDispatch {
  dispatchId: number;
  vehicleId: number;
  plate: string;
  status: DispatchStatus;
  depot: Place;
  stops: ControlStop[];
  processor: (IdName & Place) | null; // 회사를 찾지 못하면 null
}

// 위치추적이 꺼졌을 때 배차 API로 만든 경로. 그 응답에는 인계서 상태가 없다(§3b-8, §3c-3)
export type PlannedDispatch = Omit<ControlDispatch, 'stops'> & {
  stops: Array<Omit<ControlStop, 'manifestStatus'> & { manifestStatus: null }>;
};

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
