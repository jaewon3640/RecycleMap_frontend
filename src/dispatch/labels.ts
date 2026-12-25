import { getApiError } from '../api';
import { describeError, type ErrorView } from '../manifest/components/ErrorNotice';
import type { DispatchStatus, RouteStop } from './types';

export const DISPATCH_STATUS_LABEL: Record<DispatchStatus, string> = {
  PLANNED: '계획',
  CONFIRMED: '확정',
  DONE: '완료',
};

export const DISPATCH_STATUS_STYLE: Record<DispatchStatus, string> = {
  PLANNED: 'bg-sky-50 text-sky-700 border-sky-200',
  CONFIRMED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  DONE: 'bg-green-50 text-green-700 border-green-200',
};

// 차량별 경로 색 (지도·열 머리에서 같은 색). vehicle.id 기준으로 고정.
const ROUTE_COLORS = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#9333ea', '#0891b2', '#db2777', '#4b5563'];

export function routeColor(vehicleId: number, vehicleIds: number[]): string {
  const i = vehicleIds.indexOf(vehicleId);
  return ROUTE_COLORS[(i >= 0 ? i : vehicleId) % ROUTE_COLORS.length];
}

export function formatKm(meters: number | null | undefined): string {
  if (meters === null || meters === undefined) return '-';
  return `${(meters / 1000).toLocaleString('ko-KR', { maximumFractionDigits: 1 })} km`;
}

// "HH:mm" → 자정부터 분
export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

// 응답 시각(ISO) → 운행일 자정(한국 시간)부터 분. 타임라인 가로 위치에 쓴다.
export function minuteOfRun(iso: string, date: string): number {
  return (new Date(iso).getTime() - new Date(`${date}T00:00:00+09:00`).getTime()) / 60_000;
}

// 시간창 마감보다 늦게 도착한 분. 시간창을 끄고 짠 배차에서만 0보다 클 수 있다.
export function lateMinutes(stop: RouteStop, date: string): number {
  return Math.max(0, Math.round(minuteOfRun(stop.arrival, date) - toMinutes(stop.window.close)));
}

// 처리시설 도착이 차량 근무 종료를 넘긴 분. 이것도 시간창을 끄고 짠 배차에서만 0보다 클 수 있다.
export function processorLateMinutes(arrival: string, date: string, shiftEnd: string): number {
  return Math.max(0, Math.round(minuteOfRun(arrival, date) - toMinutes(shiftEnd)));
}

export function formatMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h === 0) return `${m}분`;
  return m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}

// 시간창이 한국 시각("HH:mm")이므로 도착·출발도 브라우저 시간대와 상관없이 한국 시각으로 보여 준다
export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Seoul',
  });
}

// 오늘 날짜(로컬) YYYY-MM-DD
export function todayString(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 계약 W4 §3 오류를 배차 보드 문구로. 해당 없는 것은 W3 describeError로 넘긴다.
// 409는 대부분 "보고 있는 보드가 낡았을 수 있다"는 뜻이라 다시 불러오기를 붙인다.
// 용량 초과와 시간창 위반은 다시 불러와도 같은 결과라 붙이지 않는다.
export function describeDispatchError(err: unknown): ErrorView {
  const { status, code, message } = getApiError(err);
  switch (code) {
    case 'CONCURRENT_MODIFICATION':
      return {
        tone: 'warn',
        title: '다른 사용자가 먼저 변경했습니다',
        message: '이 배차가 방금 다른 곳에서 바뀌었습니다. 보드를 다시 불러온 뒤 다시 시도하세요.',
        needsReload: true,
      };
    case 'CAPACITY_EXCEEDED':
      return {
        tone: 'warn',
        title: '차량 용량을 넘습니다',
        message: message ?? '이 인계서를 넣으면 차량 용량을 넘습니다. 다른 차량을 고르거나 정지점을 빼세요.',
        needsReload: false,
      };
    case 'TIME_WINDOW_VIOLATION':
      // §4e: 어느 정지점이 몇 분 늦는지는 서버 메시지에 있다 → 그대로 보여 준다
      return {
        tone: 'warn',
        title: '시간창을 지킬 수 없습니다',
        message: message ?? '이 인계서를 넣으면 수거 가능 시간이나 차량 근무 시간을 어깁니다.',
        needsReload: false,
      };
    case 'ALREADY_DISPATCHED':
      return {
        tone: 'warn',
        title: '이미 배차된 건입니다',
        message: message ?? '다른 배차에 이미 들어 있습니다. 보드를 다시 불러와 확인하세요.',
        needsReload: true,
      };
    case 'ILLEGAL_TRANSITION':
      return {
        tone: 'warn',
        title: '지금 상태에서는 할 수 없는 작업입니다',
        message: message ?? '확정된 배차는 수정할 수 없습니다. 보드를 다시 불러오세요.',
        needsReload: true,
      };
    case 'NOTHING_TO_DISPATCH':
      return {
        tone: 'warn',
        title: '배차할 수거 요청이 없습니다',
        message: message ?? '이 처리 회사로 가는 미배정 수거 요청이 없습니다.',
        needsReload: false,
      };
    case 'DISPATCH_NOT_FOUND':
    case 'VEHICLE_NOT_FOUND':
      return {
        tone: 'error',
        title: code === 'DISPATCH_NOT_FOUND' ? '배차를 찾을 수 없습니다' : '차량을 찾을 수 없습니다',
        message: message ?? '삭제되었거나 없는 항목입니다.',
        needsReload: true,
      };
  }
  if (status === 404) {
    return { tone: 'error', title: '찾을 수 없습니다', message: message ?? '없는 항목입니다.', needsReload: true };
  }
  // 낡은 보드에서 이미 빠진 정지점을 빼면 409보다 400이 먼저 온다(§4c-2) → 400에도 다시 불러오기를 붙인다.
  if (status === 400 || code === 'INVALID_INPUT') return { ...describeError(err), needsReload: true };
  return describeError(err);
}

// 확정에서 온 NOTHING_TO_DISPATCH(§4c-4)는 "정지점이 없는 배차"라는 뜻이다.
// 화면은 빈 배차의 확정 버튼을 막으므로, 여기 오면 다른 사람이 먼저 정지점을 모두 뺀 것이다 → 다시 불러오기.
export function describeConfirmError(err: unknown): ErrorView {
  if (getApiError(err).code !== 'NOTHING_TO_DISPATCH') return describeDispatchError(err);
  return {
    tone: 'warn',
    title: '정지점이 없는 배차는 확정할 수 없습니다',
    message: '다른 곳에서 정지점이 모두 빠졌을 수 있습니다. 보드를 다시 불러와 미배정 건을 넣은 뒤 확정하세요.',
    needsReload: true,
  };
}
