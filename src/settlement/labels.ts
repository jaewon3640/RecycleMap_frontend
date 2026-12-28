import { getApiError } from '../api';
import { describeError, type ErrorView } from '../manifest/components/ErrorNotice';
import type { BalanceSource, LedgerType, RunStatus } from './types';

export const LEDGER_TYPE_LABEL: Record<LedgerType, string> = {
  CHARGE: '청구',
  PAYABLE: '지급 예정',
  PAYMENT: '지급',
  RECEIPT: '입금',
  ADJUST: '조정',
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  RUNNING: '실행 중',
  DONE: '완료',
  FAILED: '실패',
};

export const SOURCE_LABEL: Record<BalanceSource, string> = {
  LEDGER: '원장 합계',
  SNAPSHOT: '스냅샷',
};

// 서버의 입력 상한. 넘으면 400 INVALID_INPUT
export const MAX_WON = 9_999_999_999_999;
export const MAX_MEMO = 500;

export const SKIP_REASON_LABEL: Record<string, string> = { NO_UNIT_PRICE: '적용할 단가 없음' };

// 부호 색: + (회사가 낼 돈) 파랑, − (회사에 줄 돈) 주황. 그래프와 글자에 같은 뜻으로 쓴다.
export const PLUS_COLOR = '#257de0';
export const MINUS_COLOR = '#f47230';

export function signClass(amount: number): string {
  if (amount > 0) return 'text-blue-700';
  if (amount < 0) return 'text-orange-700';
  return 'text-gray-500';
}

// 색만으로 구분하지 않도록 부호를 항상 붙인다
export function formatSigned(amount: number): string {
  const text = Math.abs(amount).toLocaleString('ko-KR');
  if (amount === 0) return '0원';
  return `${amount > 0 ? '+' : '−'}${text}원`;
}

export function formatWon(amount: number): string {
  return `${amount.toLocaleString('ko-KR')}원`;
}

// 그래프 축: 만 원 단위로 줄여 쓴다
export function formatAxisWon(amount: number): string {
  if (amount === 0) return '0';
  return `${(amount / 10_000).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}만`;
}

export function balanceMeaning(balance: number): string {
  if (balance > 0) return '회사가 낼 돈';
  if (balance < 0) return '회사에 줄 돈';
  return '정산 완료';
}

// ───────────── 기간 (KST 기준 YYYY-MM) ─────────────
export function kstDate(at: Date | string = new Date()): string {
  return new Date(new Date(at).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

export function currentPeriod(): string {
  return kstDate().slice(0, 7);
}

export function shiftPeriod(period: string, months: number): string {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 7);
}

// 이번 달부터 지난 12개월. 미래 달은 계약상 400이라 고를 수 없게 한다.
export function recentPeriods(count = 12): string[] {
  const now = currentPeriod();
  return Array.from({ length: count }, (_, i) => shiftPeriod(now, -i));
}

export function formatPeriod(period: string): string {
  const [y, m] = period.split('-');
  return `${y}년 ${Number(m)}월`;
}

// ───────────── 오류 안내 (§3) ─────────────
export function describeSettlementError(err: unknown): ErrorView {
  const { status, code, message } = getApiError(err);
  switch (code) {
    case 'SETTLEMENT_RUNNING':
      return {
        tone: 'warn',
        title: '이 기간의 정산이 이미 실행 중입니다',
        message: '다른 곳에서 먼저 실행했습니다. 잠시 뒤 다시 불러와 결과를 확인하세요.',
        needsReload: true,
      };
    case 'DUPLICATE_PRICE':
      return {
        tone: 'warn',
        title: '같은 단가가 이미 있습니다',
        message: message ?? '같은 종류·역할·적용 시작일의 단가가 있습니다. 적용 시작일을 바꾸세요.',
        needsReload: false,
      };
    case 'OVERPAYMENT':
      return {
        tone: 'warn',
        title: '잔액보다 많은 금액입니다',
        // 서버 메시지는 회사를 번호로만 알려 준다. 회사별 남은 금액은 폼의 각 줄에 있다
        message: '다른 곳에서 먼저 처리해 잔액이 줄었을 수도 있습니다. 회사 옆에 표시된 금액을 확인하고 고쳐 주세요.',
        needsReload: false,
      };
  }
  // describeError의 404 문구는 인계서용이다
  if (status === 404) {
    return { tone: 'error', title: '찾을 수 없습니다', message: message ?? '없는 항목입니다.', needsReload: false };
  }
  return describeError(err);
}

// 정산 실행 전용. 잡은 묶음마다 저장하므로 실패해도 일부는 원장에 남고, 다시 실행하면 나머지만 정산한다
export function describeRunError(err: unknown): ErrorView {
  const { status } = getApiError(err);
  if (status === null || status >= 500) {
    return {
      tone: 'error',
      title: status === null ? '정산 결과를 받지 못했습니다' : '정산이 끝까지 되지 않았습니다',
      message: '일부 인계서는 이미 정산됐을 수 있습니다. 다시 실행하면 정산되지 않은 인계서만 처리합니다.',
      needsReload: status === null,
    };
  }
  return describeSettlementError(err);
}

// 지급·입금·조정 폼 전용: 처리됐는지 모르는 실패와 키 재사용은 다음에 할 일이 다르다
export function describeMoneyError(err: unknown): ErrorView {
  const { status, code } = getApiError(err);
  if (code === 'IDEMPOTENCY_KEY_REUSED') {
    return {
      tone: 'warn',
      title: '앞서 보낸 요청이 이미 처리되었습니다',
      message:
        '내용을 바꿔 다시 보냈지만, 처음 보낸 내용이 이미 반영되어 막았습니다. 원장에서 확인한 뒤 더 보낼 것이 있으면 새 요청으로 시작하세요.',
      needsReload: true,
    };
  }
  if (status === null || status >= 500) {
    return {
      tone: 'error',
      title: '처리 결과를 받지 못했습니다',
      message:
        '이미 처리됐을 수도 있습니다. 이 화면에서 같은 내용으로 다시 보내면 두 번 처리되지 않습니다.',
      needsReload: false,
    };
  }
  return describeSettlementError(err);
}
