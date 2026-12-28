import { getApiError } from '../api';
import { describeError, type ErrorView } from '../manifest/components/ErrorNotice';
import type { FeedAllocation, FeedResult, PendingReason, PendingStatus } from './types';

// 몫의 합 = 인계서에 기록된 트럭 순중량. 수동 매칭에서 무게를 고치면 피드의 netKg(받은 값)와 다르다
export function sumAllocatedKg(allocations: FeedAllocation[]): number {
  return Math.round(allocations.reduce((sum, a) => sum + a.netKg, 0) * 10) / 10;
}

export const RESULT_LABEL: Record<FeedResult, string> = {
  MATCHED: '매칭됨',
  PENDING: '보류',
  DUPLICATE_IGNORED: '중복 무시',
  LATE_IGNORED: '늦은 계근 무시',
};

export const RESULT_STYLE: Record<FeedResult, string> = {
  MATCHED: 'bg-teal-50 text-teal-700 border-teal-200',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  DUPLICATE_IGNORED: 'bg-gray-100 text-gray-600 border-gray-200',
  LATE_IGNORED: 'bg-orange-50 text-orange-700 border-orange-200',
};

export const STATUS_LABEL: Record<PendingStatus, string> = {
  PENDING: '처리 대기',
  RESOLVED: '매칭 완료',
  DISCARDED: '폐기',
};

export const STATUS_STYLE: Record<PendingStatus, string> = {
  PENDING: 'bg-white text-amber-800 border-amber-200',
  RESOLVED: 'bg-teal-50 text-teal-700 border-teal-200',
  DISCARDED: 'bg-gray-100 text-gray-600 border-gray-200',
};

export const REASON_LABEL: Record<PendingReason, string> = {
  UNKNOWN_SCALE: '모르는 계근기',
  NO_CANDIDATE: '맞는 인계서 없음',
  MULTIPLE_CANDIDATES: '맞는 인계서 여러 건',
  INVALID_PAYLOAD: '값 오류',
};

export const REASON_HINT: Record<PendingReason, string> = {
  UNKNOWN_SCALE: '이 처리 회사에 등록되지 않은 계근기이거나, 원문의 계근기 번호가 보낸 계근기와 다릅니다.',
  NO_CANDIDATE: '계근한 날 이 차량의 확정 배차에서 운반 중인 인계서를 찾지 못했습니다.',
  MULTIPLE_CANDIDATES: '배차 없이 이 차량과 엮인 운반 중 인계서가 여러 건이라 하나를 정하지 못했습니다.',
  INVALID_PAYLOAD: '무게나 필수값이 잘못되었습니다. 원문을 보고 무게를 직접 입력하세요.',
};

// 보류 큐의 매칭·폐기 오류. 나머지는 인계서 화면과 같은 문구를 쓴다.
export function describeWeighingError(err: unknown): ErrorView {
  const { status, code, message } = getApiError(err);
  switch (code) {
    case 'ALREADY_RESOLVED':
      return {
        tone: 'warn',
        title: '이미 처리된 보류 건입니다',
        message: '다른 사용자가 먼저 매칭하거나 폐기했습니다. 보류 큐를 다시 불러오세요.',
        needsReload: true,
      };
    case 'ALREADY_WEIGHED':
      return {
        tone: 'warn',
        title: '이미 계근된 인계서입니다',
        message: '고른 인계서가 그사이에 계근되었습니다. 다시 불러온 뒤 다른 인계서를 고르거나 이 건을 폐기하세요.',
        needsReload: true,
      };
    case 'ILLEGAL_TRANSITION':
      return {
        tone: 'warn',
        title: '이 인계서에는 매칭할 수 없습니다',
        message: '운반 중이 아니거나 처리 회사가 다른 인계서가 있습니다. 다시 불러온 뒤 후보에서 고르세요.',
        needsReload: true,
      };
    case 'INVALID_INPUT': {
      // 서버 문구에는 필드 이름이 그대로 나온다. 입력 칸의 이름으로 바꿔 보여 준다
      const view = describeError(err);
      const message = view.message
        .replace(/grossKg 는/g, '총중량은')
        .replace(/tareKg 는/g, '공차중량은')
        .replace(/grossKg ?/g, '총중량');
      return { ...view, message };
    }
  }
  if (code === 'PENDING_READING_NOT_FOUND' || status === 404) {
    return {
      tone: 'error',
      title: '보류 건을 찾을 수 없습니다',
      message: message ?? '없는 보류 건입니다. 보류 큐를 다시 불러오세요.',
      needsReload: true,
    };
  }
  return describeError(err);
}
