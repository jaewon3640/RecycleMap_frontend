// W4 API 계약(w4-api-contract.md) 타입 정의 — 차량 · 자동 배차 · 수동 배정.
// 계약을 바꿔야 하면 이 파일보다 계약 문서를 먼저 고친다.
import type { IdName, TimeWindow } from '../manifest/types';

// ───────────── enum (§1) ─────────────
export type DispatchStatus = 'PLANNED' | 'CONFIRMED' | 'DONE';

export interface LatLng {
  lat: number;
  lng: number;
}

// ───────────── 차량 (§4 GET /api/vehicles) ─────────────
export interface Vehicle {
  id: number;
  transporter: IdName;
  plate: string;
  capacityKg: number;
  depot: LatLng;
  shiftStart: string; // §4e. "HH:mm"
  shiftEnd: string;
}

// ───────────── 배차 (§4 Dispatch) ─────────────
export interface DispatchVehicle {
  id: number;
  plate: string;
  capacityKg: number;
  transporter: IdName;
  depot?: LatLng | null; // §4c-1. 없으면 지도는 GET /api/vehicles 의 depot을 쓴다
}

export interface RouteStop {
  seq: number;
  manifestId: number;
  emitter: IdName;
  lat: number;
  lng: number;
  declaredKg: number;
  eta: string; // ISO-8601 + 오프셋. §4e부터 serviceStart와 같은 값
  // §4e: 도착 → (대기) → 상차 시작 → 출발
  arrival: string;
  serviceStart: string;
  departure: string;
  window: TimeWindow;
  waitMinutes: number;
}

export interface DispatchProcessor extends IdName, LatLng {}

export interface Dispatch {
  id: number;
  date: string; // YYYY-MM-DD (운행 날짜)
  status: DispatchStatus;
  version: number;
  vehicle: DispatchVehicle;
  assignedKg: number;
  totalMeters: number;
  stops: RouteStop[]; // seq 순
  processor: DispatchProcessor; // 마지막 하차지
  processorArrival: string | null; // §4f-4 처리시설 도착 시각(ISO). 정지점이 없는 배차는 null로 본다
}

// ───────────── 자동 배차 (§4 POST /api/dispatches/plan) ─────────────
export interface PlanRequest {
  date: string;
  processorId: number;
  vehicleIds?: number[]; // 생략 시 모든 차량
  timeWindows?: boolean; // §4e. 생략 시 true. false면 1차 방식(시간창 무시, 비교용)
}

export interface PlanStats {
  totalMeters: number;
  vehicleCount: number;
  elapsedMs: number;
  savingsOnlyMeters: number; // 지역 탐색(2-opt·relocate) 전 거리
  // §4e: 같은 입력을 시간창 없이 돌린 결과 → "시간 제약의 비용"
  vehicleCountWithoutTw: number;
  totalMetersWithoutTw: number;
  waitMinutes: number; // 총 대기 시간
  // §4f-5: 싣지 못한 건수. 두 값이 다르면 실은 건수가 달라 거리 비교가 공정하지 않다
  unassignedCount: number;
  unassignedCountWithoutTw: number;
}

export interface PlanResponse {
  date: string;
  dispatches: Dispatch[];
  unassigned: number[]; // 실을 수 없어 남은 인계서 id
  stats: PlanStats;
}

// ───────────── 수동 배정 (§4, §4b-3) ─────────────
export interface AddStopRequest {
  manifestId: number;
  seq: number | null; // null이면 서버가 cheapest insertion으로 끼워 넣음
  version: number;
}

export interface ConfirmRequest {
  version: number;
}

export interface CreateDispatchRequest {
  date: string;
  vehicleId: number;
  processorId: number;
}

export interface ListDispatchesParams {
  date: string; // 필수
  vehicleId?: number;
}

// ───────────── 오류 (§3 추가분) ─────────────
export type DispatchErrorCode =
  | 'DISPATCH_NOT_FOUND'
  | 'VEHICLE_NOT_FOUND'
  | 'CAPACITY_EXCEEDED'
  | 'ALREADY_DISPATCHED'
  | 'NOTHING_TO_DISPATCH'
  | 'TIME_WINDOW_VIOLATION'; // §4e
