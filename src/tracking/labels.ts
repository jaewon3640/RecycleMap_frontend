import { getApiError } from '../api';
import { describeError, type ErrorView } from '../manifest/components/ErrorNotice';
import type { ManifestStatus } from '../manifest/types';

export const POLL_MS = 5000;

// 오늘 날짜(한국 시간) YYYY-MM-DD. 서버의 "오늘"이 KST라서 브라우저 시간대를 쓰지 않는다
export function todayKst(now = Date.now()): string {
  return new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
}

export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
}

// 모든 단위를 내림한다. 59.9초는 "59초 전"이다(§3d-4)
export function formatAgo(recordedAt: string, now: number): string {
  const sec = Math.max(0, Math.floor((now - Date.parse(recordedAt)) / 1000));
  if (sec < 60) return `${sec}초 전`;
  if (sec < 3600) return `${Math.floor(sec / 60)}분 전`;
  if (sec < 86_400) return `${Math.floor(sec / 3600)}시간 전`;
  return `${Math.floor(sec / 86_400)}일 전`;
}

export function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString('ko-KR', { hourCycle: 'h23', timeZone: 'Asia/Seoul' });
}

export function formatSpeed(kmh: number | null): string {
  return kmh === null ? '-' : `${Math.round(kmh)} km/h`;
}

// 아직 수거하지 않은 정지점. 이 중 seq가 가장 작은 곳이 다음 정지점이다
export function needsPickup(status: ManifestStatus): boolean {
  return status === 'REQUESTED' || status === 'ASSIGNED';
}

export function isTrackingDisabled(err: unknown): boolean {
  return getApiError(err).code === 'TRACKING_DISABLED';
}

export function describeTrackingError(err: unknown): ErrorView {
  const { status, code, message } = getApiError(err);
  if (code === 'TRACKING_DISABLED') {
    return {
      tone: 'warn',
      title: '위치추적 꺼짐',
      message: '서버에서 위치추적을 꺼 두어 차량 위치와 궤적을 볼 수 없습니다.',
      needsReload: true,
    };
  }
  if (status === 404) {
    return { tone: 'error', title: '차량을 찾을 수 없습니다', message: message ?? '없는 차량입니다.', needsReload: false };
  }
  return { ...describeError(err), needsReload: status === null || status >= 500 };
}
