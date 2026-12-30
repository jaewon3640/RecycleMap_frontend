import type { CompanyRole, HistoryEntry, ManifestStatus, TimeWindow, UserRole } from './types';

export const STATUS_LABEL: Record<ManifestStatus, string> = {
  REQUESTED: '수거 요청',
  ASSIGNED: '배차 완료',
  IN_TRANSIT: '운반 중',
  RECEIVED: '입고(계근 완료)',
  PROCESSED: '처리 완료',
  CANCELLED: '취소',
  REJECTED: '반려',
};

export const STATUS_STYLE: Record<ManifestStatus, string> = {
  REQUESTED: 'bg-sky-50 text-sky-700 border-sky-200',
  ASSIGNED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  IN_TRANSIT: 'bg-amber-50 text-amber-700 border-amber-200',
  RECEIVED: 'bg-teal-50 text-teal-700 border-teal-200',
  PROCESSED: 'bg-green-50 text-green-700 border-green-200',
  CANCELLED: 'bg-gray-100 text-gray-500 border-gray-200',
  REJECTED: 'bg-red-50 text-red-700 border-red-200',
};

// 지도(캔버스)에는 Tailwind 클래스를 쓸 수 없어 STATUS_STYLE의 글자색(700, 취소는 500)을 값으로 둔다
export const STATUS_COLOR: Record<ManifestStatus, string> = {
  REQUESTED: '#0369a1',
  ASSIGNED: '#4338ca',
  IN_TRANSIT: '#b45309',
  RECEIVED: '#0f766e',
  PROCESSED: '#15803d',
  CANCELLED: '#6b7280',
  REJECTED: '#b91c1c',
};

// 전이 버튼 문구 (목적 상태 기준)
export const TRANSITION_LABEL: Partial<Record<ManifestStatus, string>> = {
  ASSIGNED: '운반자 배정',
  IN_TRANSIT: '인수 (운반 시작)',
  PROCESSED: '처리 완료',
  REJECTED: '반려',
  CANCELLED: '요청 취소',
};

export const USER_ROLE_LABEL: Record<UserRole, string> = {
  EMITTER_STAFF: '배출자',
  TRANSPORTER_STAFF: '운반자',
  PROCESSOR_STAFF: '처리자',
  ADMIN: '관리자',
};

export const COMPANY_ROLE_LABEL: Record<CompanyRole, string> = {
  EMITTER: '배출',
  TRANSPORTER: '운반',
  PROCESSOR: '처리',
};

// 상태를 바꾸지 않는 경고 행 (mqtt-api-contract.md §5b-6). memo 문구로 판단하지 않는다.
export function isWarning(h: HistoryEntry): boolean {
  return h.kind === 'WARNING';
}

export function formatKg(kg: number | null | undefined): string {
  if (kg === null || kg === undefined) return '-';
  return `${kg.toLocaleString('ko-KR', { maximumFractionDigits: 1 })} kg`;
}

// 전체에서 차지하는 비율 (예: 64.3%)
export function formatShare(part: number, total: number): string {
  return `${((part / total) * 100).toFixed(1)}%`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// W4 §4e 수거 희망일·시간창
export function formatPickupDate(date: string | null | undefined): string {
  return date ? date.replaceAll('-', '. ') + '.' : '날짜 무관';
}

export function formatWindow(w: TimeWindow | null | undefined): string {
  return w ? `${w.open.slice(0, 5)}~${w.close.slice(0, 5)}` : '-';
}

// 계약 형식(ISO-8601 + 오프셋, 예: 2026-12-25T10:00:00+09:00)으로 변환
export function toOffsetIso(date: Date): string {
  const pad = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, '0');
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(offsetMin / 60)}:${pad(offsetMin % 60)}`
  );
}

// <input type="datetime-local"> 값 (YYYY-MM-DDTHH:mm)
export function toDateTimeLocalValue(date: Date): string {
  return toOffsetIso(date).slice(0, 16);
}
