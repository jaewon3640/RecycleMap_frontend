import { getApiError } from '../api';
import { describeError, type ErrorView } from '../manifest/components/ErrorNotice';
import type { ClaimStatus, DiscrepancyMethod, DiscrepancyRunStatus, DiscrepancyStatus } from './types';

// SPC 판정은 확정된 오류가 아니라 확인할 신호다(§4c-6). FIXED만 "초과"라고 단정한다
export const METHOD_LABEL: Record<DiscrepancyMethod, string> = {
  FIXED: '허용오차 초과',
  SPC_RULE1: '확인할 신호 · 관리한계 이탈',
  SPC_RULE2: '확인할 신호 · 연속 쏠림',
};

export const METHOD_HINT: Record<DiscrepancyMethod, string> = {
  FIXED: '계근 무게가 신고량과 허용오차(기본 ±10%)보다 많이 다릅니다.',
  SPC_RULE1: '이 배출사의 평소 오차 범위(관리한계)를 벗어났습니다. 오류로 확정된 것은 아닙니다.',
  SPC_RULE2: '오차가 평균의 같은 쪽으로 8건 이상 이어졌습니다. 오류로 확정된 것은 아닙니다.',
};

// Rule 1 빨강, Rule 2 주황은 관리도와 같은 뜻이다
export const METHOD_STYLE: Record<DiscrepancyMethod, string> = {
  FIXED: 'bg-slate-100 text-slate-700 border-slate-200',
  SPC_RULE1: 'bg-red-50 text-red-700 border-red-200',
  SPC_RULE2: 'bg-orange-50 text-orange-800 border-orange-200',
};

export const DISCREPANCY_STATUS_LABEL: Record<DiscrepancyStatus, string> = {
  OPEN: '미처리',
  CLAIMED: '클레임 중',
  RESOLVED: '해결',
  DISMISSED: '종결',
};

export const DISCREPANCY_STATUS_STYLE: Record<DiscrepancyStatus, string> = {
  OPEN: 'bg-amber-50 text-amber-800 border-amber-200',
  CLAIMED: 'bg-sky-50 text-sky-700 border-sky-200',
  RESOLVED: 'bg-green-50 text-green-700 border-green-200',
  DISMISSED: 'bg-gray-100 text-gray-600 border-gray-200',
};

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  OPEN: '검토 중',
  ACCEPTED: '수락',
  REJECTED: '거절',
};

export const CLAIM_STATUS_STYLE: Record<ClaimStatus, string> = {
  OPEN: 'bg-amber-50 text-amber-800 border-amber-200',
  ACCEPTED: 'bg-green-50 text-green-700 border-green-200',
  REJECTED: 'bg-red-50 text-red-700 border-red-200',
};

export const RUN_STATUS_LABEL: Record<DiscrepancyRunStatus, string> = {
  RUNNING: '실행 중',
  COMPLETED: '완료',
  FAILED: '실패',
};

export const MAX_TEXT = 500; // reason, memo
export const MAX_CLAIMED_KG = 999_999_999.999; // §4c-7
export const BASELINE_N = 20; // 관리한계를 정하는 데 필요한 건수(§1)

export const RULE1_COLOR = '#c81e1e';
export const RULE2_COLOR = '#f08c00';
export const POINT_COLOR = '#257de0';

// 오차율은 비율(0.1234)로 온다. 부호를 항상 붙인다
export function formatRate(rate: number, digits = 2): string {
  const text = `${Math.abs(rate * 100).toFixed(digits)}%`;
  if (Number(Math.abs(rate * 100).toFixed(digits)) === 0) return text;
  return `${rate > 0 ? '+' : '−'}${text}`;
}

// 주장 무게는 소수 3자리까지라 formatKg(1자리)로는 잘린다
export function formatKg3(kg: number): string {
  return `${kg.toLocaleString('ko-KR', { maximumFractionDigits: 3 })} kg`;
}

// 0 초과, 상한 이하, 소수 3자리까지. 맞지 않으면 null
export function parseClaimedKg(text: string): number | null {
  const t = text.trim();
  if (!/^\d+(\.\d{1,3})?$/.test(t)) return null;
  const kg = Number(t);
  return kg > 0 && kg <= MAX_CLAIMED_KG ? kg : null;
}

// ───────────── 오류 안내 (§5, §4b-1) ─────────────
export function describeDiscrepancyError(err: unknown): ErrorView {
  const { status, code, message } = getApiError(err);
  switch (code) {
    case 'DISCREPANCY_RUNNING':
      return {
        tone: 'warn',
        title: '이 기간의 계근 대사가 이미 실행 중입니다',
        message: '다른 곳에서 먼저 실행했습니다. 잠시 뒤 다시 불러와 결과를 확인하세요.',
        needsReload: true,
      };
    case 'CLAIM_EXISTS':
      return {
        tone: 'warn',
        title: '이 인계서에는 이미 처리 중인 클레임이 있습니다',
        message: '클레임은 인계서마다 하나씩만 낼 수 있습니다. 내 클레임에서 앞선 클레임의 결과를 확인하세요.',
        needsReload: true,
      };
    case 'INVALID_CLAIM_STATUS':
      return {
        tone: 'warn',
        title: '이미 처리된 클레임입니다',
        message: '다른 관리자가 먼저 수락하거나 거절했습니다. 목록을 다시 불러오세요.',
        needsReload: true,
      };
    case 'INVALID_DISCREPANCY_STATUS':
      return {
        tone: 'warn',
        title: '미처리 상태가 아닌 불일치입니다',
        message: '그사이에 클레임이 접수되었거나 이미 끝난 건입니다. 목록을 다시 불러오세요.',
        needsReload: true,
      };
    case 'NOT_SETTLED':
      return {
        tone: 'warn',
        title: '아직 정산하지 않은 인계서입니다',
        message:
          '조정할 정산 원장이 없어 수락할 수 없습니다. 정산 메뉴에서 이 인계서를 처리한 달의 정산을 먼저 실행한 뒤 다시 수락하세요.',
        needsReload: true,
      };
    case 'CONCURRENT_MODIFICATION':
      return {
        tone: 'warn',
        title: '다른 사용자가 먼저 변경했습니다',
        message: '같은 건을 다른 곳에서 동시에 처리했습니다. 목록을 다시 불러와 상태를 확인하세요.',
        needsReload: true,
      };
  }
  // describeError의 404 문구는 인계서용이다
  if (status === 404) {
    return {
      tone: 'error',
      title: '찾을 수 없습니다',
      message: message ?? '없는 항목입니다. 목록을 다시 불러오세요.',
      needsReload: true,
    };
  }
  return describeError(err);
}

// 클레임의 expectedSettlementPeriod로 만드는 안내(§4c-9). 처리 전이면 null이다
export function settleFirst(expectedPeriod: string | null): string {
  return expectedPeriod ? `${expectedPeriod} 정산 후 수락 가능` : '처리 완료 후 정산하면 수락 가능';
}

function isUnknownResult(status: number | null): boolean {
  return status === null || status >= 500;
}

// 대사 실행 전용. 묶음마다 저장하므로 실패해도 일부가 남고, 다시 실행하면 빠진 것만 더한다
export function describeRunError(err: unknown): ErrorView {
  const { status } = getApiError(err);
  if (isUnknownResult(status)) {
    return {
      tone: 'error',
      title: status === null ? '대사 결과를 받지 못했습니다' : '대사가 끝까지 되지 않았습니다',
      message: '일부 불일치는 이미 저장됐을 수 있습니다. 다시 실행하면 빠진 것만 추가하고, 있던 불일치는 그대로 둡니다.',
      needsReload: status === null,
    };
  }
  return describeDiscrepancyError(err);
}

// 클레임 접수·수락·거절·종결 전용. 응답을 못 받았으면 이미 처리됐을 수 있다.
// 다시 보내도 서버가 상태로 막아 주므로 두 번 처리되지는 않는다.
// 수락 폼은 expectedPeriod(클레임의 expectedSettlementPeriod)를 준다. NOT_SETTLED 안내에 쓴다.
export function describeSubmitError(err: unknown, expectedPeriod?: string | null): ErrorView {
  const { status, code } = getApiError(err);
  if (code === 'NOT_SETTLED' && expectedPeriod !== undefined) {
    return {
      tone: 'warn',
      title: '아직 정산하지 않은 인계서입니다',
      message: settleFirst(expectedPeriod),
      needsReload: true,
    };
  }
  if (isUnknownResult(status)) {
    return {
      tone: 'error',
      title: '처리 결과를 받지 못했습니다',
      message: '이미 처리됐을 수도 있습니다. 목록을 다시 불러와 상태를 확인하세요. 다시 보내도 두 번 처리되지 않습니다.',
      needsReload: true,
    };
  }
  return describeDiscrepancyError(err);
}
