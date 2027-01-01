import { getApiError } from '../api';
import { describeError, type ErrorView } from '../manifest/components/ErrorNotice';
import type { LineState, LineType, LotAvailability, LotErrorCode, LotStatus, TraceKind } from './types';

export const LINE_TYPE_LABEL: Record<LineType, string> = { SORTING: '선별', SHREDDING: '파쇄', COMPACTING: '압축' };

export const LINE_STATE_LABEL: Record<LineState, string> = { RUNNING: '가동', IDLE: '대기', DOWN: '고장' };
export const LINE_STATE_STYLE: Record<LineState, string> = {
  RUNNING: 'bg-green-50 text-green-700 border-green-200',
  IDLE: 'bg-amber-50 text-amber-800 border-amber-200',
  DOWN: 'bg-red-50 text-red-700 border-red-200',
};
export const NO_STATE_STYLE = 'bg-gray-100 text-gray-600 border-gray-200';

export const LOT_STATUS_LABEL: Record<LotStatus, string> = { OPEN: '작업 중', CLOSED: '마감' };
export const LOT_STATUS_STYLE: Record<LotStatus, string> = {
  OPEN: 'bg-sky-50 text-sky-700 border-sky-200',
  CLOSED: 'bg-gray-100 text-gray-600 border-gray-200',
};

export const TRACE_KIND_LABEL: Record<TraceKind, string> = { OUTPUT: '산출물', LOT: '로트', MANIFEST: '인계서' };
export const TRACE_KIND_STYLE: Record<TraceKind, string> = {
  OUTPUT: 'bg-violet-50 text-violet-700 border-violet-200',
  LOT: 'bg-slate-100 text-slate-700 border-slate-200',
  MANIFEST: 'bg-teal-50 text-teal-700 border-teal-200',
};

export const MAX_PRODUCT_TYPE = 50;
export const MAX_LINE_NAME = 50;

// ───────────── kg와 비율 ─────────────
// 계약의 kg는 소수 둘째 자리라 formatKg(1자리)로는 잘린다
export function formatKg2(kg: number): string {
  return `${kg.toLocaleString('ko-KR', { maximumFractionDigits: 2 })} kg`;
}

// 비율은 소수 4자리로 오므로 둘째 자리까지 보여 주면 잘리지 않는다
export function formatPercent(rate: number | null, digits = 2): string {
  return rate === null ? '-' : `${(rate * 100).toFixed(digits)}%`;
}

// 손실률 경고 기준. 15%, 12.5%처럼 필요한 자리까지만 쓴다
export const formatRateLimit = (rate: number): string => `${Number((rate * 100).toFixed(2))}%`;

// 0 초과, 소수 2자리까지. 맞지 않으면 null
export function parseKg(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(t)) return null;
  const kg = Number(t);
  return kg > 0 ? kg : null;
}

// 0.1 + 0.2처럼 어긋나지 않도록 0.01kg 단위 정수로 더한다
export const toCents = (kg: number): number => Math.round(kg * 100);
export const sumKg = (rows: Array<{ kg: number }>): number => rows.reduce((s, r) => s + toCents(r.kg), 0) / 100;
export const subtractKg = (a: number, b: number): number => (toCents(a) - toCents(b)) / 100;

export interface LossPreview {
  lossKg: number; // 산출이 더 많으면 음수
  lossRate: number | null; // 투입이 없으면 null
  exceeded: boolean;
  warning: boolean;
}

// 마감 때 서버가 하는 계산(규칙 4)과 같다. 반올림한 손실률을 로트 응답의 lossWarningRate와 비교한다
export function previewLoss(inputKg: number, outputKg: number, warningRate: number): LossPreview {
  const input = toCents(inputKg);
  const loss = input - toCents(outputKg);
  const lossRate = input > 0 ? Math.round((loss * 10_000) / input) / 10_000 : null;
  return { lossKg: loss / 100, lossRate, exceeded: loss < 0, warning: lossRate !== null && lossRate > warningRate };
}

// 처리 완료를 막는 이유(규칙 3). 막지 않으면 null
export function lotBlockReason(a: LotAvailability): string | null {
  if (!a.lotRequired || toCents(a.closedInputKg) >= toCents(a.weighedKg)) return null;
  const parts: string[] = [];
  if (a.remainingKg > 0) parts.push(`${formatKg2(a.remainingKg)}을 아직 로트에 투입하지 않았습니다`);
  const open = subtractKg(a.inputKg, a.closedInputKg);
  if (open > 0) parts.push(`${formatKg2(open)}이 들어간 로트를 아직 마감하지 않았습니다`);
  return `계근한 ${formatKg2(a.weighedKg)} 전부가 마감된 로트에 들어가야 처리 완료로 바꿀 수 있습니다. ${parts.join('. ')}.`;
}

// 반려를 막는 이유(§3d-2). 작업 중 로트에서는 뺄 수 있지만 마감된 로트에 들어간 양은 되돌릴 수 없다
export function rejectBlockReason(a: LotAvailability): string | null {
  if (a.inputKg <= 0) return null;
  if (a.closedInputKg > 0)
    return `마감된 로트에 ${formatKg2(a.closedInputKg)}이 들어가 있어 반려할 수 없습니다. 마감된 로트의 투입은 뺄 수 없습니다.`;
  return `작업 중인 로트에 ${formatKg2(a.inputKg)}이 투입되어 있어 반려할 수 없습니다. 반려하려면 라인·로트 작업에서 투입을 먼저 빼세요.`;
}

// ───────────── 오류 안내 (§5) ─────────────
const ERROR_VIEW: Record<Exclude<LotErrorCode, 'ACCESS_DENIED' | 'INVALID_INPUT'>, Omit<ErrorView, 'tone'>> = {
  LINE_NOT_FOUND: {
    title: '라인을 찾을 수 없습니다',
    message: '없는 라인입니다. 라인 목록을 다시 불러오세요.',
    needsReload: true,
  },
  LOT_NOT_FOUND: {
    title: '로트를 찾을 수 없습니다',
    message: '없는 로트입니다. 로트 목록을 다시 불러오세요.',
    needsReload: true,
  },
  OUTPUT_NOT_FOUND: {
    title: '산출물을 찾을 수 없습니다',
    message: '없는 산출물이거나 다른 곳에서 먼저 지웠습니다. 번호를 확인하세요.',
    needsReload: true,
  },
  RESOURCE_NOT_FOUND: {
    title: '찾을 수 없습니다',
    message: '없는 처리시설이거나 다른 곳에서 먼저 지운 투입입니다. 다시 불러와 확인하세요.',
    needsReload: true,
  },
  DUPLICATE_LINE_NAME: {
    title: '같은 이름의 라인이 있습니다',
    message: '이 처리시설에 이미 있는 이름입니다. 다른 이름을 쓰세요.',
    needsReload: false,
  },
  LINE_INACTIVE: {
    title: '사용을 멈춘 라인입니다',
    message: '이 라인에서는 로트를 시작할 수 없습니다. 라인을 다시 사용하도록 바꾼 뒤 시작하세요.',
    needsReload: true,
  },
  INPUT_EXCEEDS_AVAILABLE: {
    title: '남은 양보다 많이 투입할 수 없습니다',
    message: '다른 로트에서 먼저 투입해 남은 양이 줄었을 수 있습니다. 다시 불러와 남은 양을 확인하세요.',
    needsReload: true,
  },
  MANIFEST_NOT_ELIGIBLE: {
    title: '투입할 수 없는 인계서입니다',
    message: '이 처리시설에 입고(계근 완료)되었고 아직 처리 완료 전인 인계서만 투입할 수 있습니다.',
    needsReload: true,
  },
  MASS_BALANCE_VIOLATION: {
    title: '산출이 투입보다 많습니다',
    message: '산출 합계는 투입 합계를 넘을 수 없습니다. 빠진 투입이 있는지, 산출 무게가 맞는지 확인하세요.',
    needsReload: true,
  },
  LOT_CLOSED: {
    title: '이미 마감된 로트입니다',
    message: '마감된 로트의 투입과 산출은 바꿀 수 없습니다. 다시 불러와 마감 결과를 확인하세요.',
    needsReload: true,
  },
  LOT_ALREADY_OPEN: {
    title: '이 라인에는 작업 중인 로트가 있습니다',
    message: '한 라인에서는 로트를 하나씩만 작업할 수 있습니다. 앞선 로트를 마감한 뒤 시작하세요.',
    needsReload: true,
  },
  LOT_INPUT_INCOMPLETE: {
    title: '로트 투입이 끝나지 않았습니다',
    message: '계근한 무게 전부가 마감된 로트에 들어가야 처리 완료로 바꿀 수 있습니다.',
    needsReload: true,
  },
  CONCURRENT_MODIFICATION: {
    title: '다른 사용자가 먼저 변경했습니다',
    message: '같은 로트나 인계서를 다른 곳에서 동시에 바꿨습니다. 다시 불러와 확인한 뒤 시도하세요.',
    needsReload: true,
  },
};

export function describeLotError(err: unknown): ErrorView {
  const { status, code, message } = getApiError(err);
  const view = code ? ERROR_VIEW[code as keyof typeof ERROR_VIEW] : undefined;
  if (view) return { tone: status === 404 ? 'error' : 'warn', ...view };
  // MANIFEST_NOT_FOUND와 INVALID_INPUT, 403은 인계서 화면과 문구가 같다
  const base = describeError(err);
  if (status === null || status >= 500) {
    return {
      ...base,
      message: status === null ? '네트워크 상태를 확인하세요. 저장하던 중이었다면 다시 불러와 반영됐는지 확인하세요.' : (message ?? base.message),
      needsReload: true,
    };
  }
  return base;
}

// 라인 수정 전용. 라인을 멈추려 할 때의 LOT_ALREADY_OPEN은 로트를 시작할 때와 할 일이 다르다(§3c-3)
export function describeLineError(err: unknown): ErrorView {
  const view = describeLotError(err);
  if (getApiError(err).code !== 'LOT_ALREADY_OPEN') return view;
  return { ...view, message: '작업 중인 로트가 있는 라인은 멈출 수 없습니다. 로트를 마감한 뒤 다시 시도하세요.' };
}

// 인계서 상세의 반려 전용. 로트에 투입한 인계서도 ILLEGAL_TRANSITION으로 막힌다(§3d-2).
// 여기서는 어느 로트에 들어갔는지 몰라 두 경우를 함께 안내한다
const REJECT_BLOCK_REASON =
  '로트에 투입한 인계서는 반려할 수 없습니다. 작업 중인 로트라면 투입을 먼저 빼세요. 마감된 로트에 들어간 양은 뺄 수 없습니다.';

export function describeRejectError(err: unknown): ErrorView {
  if (getApiError(err).code !== 'ILLEGAL_TRANSITION') return describeError(err);
  return {
    tone: 'warn',
    title: '반려할 수 없는 인계서입니다',
    message: `상태가 바뀌었거나 로트에 투입된 인계서입니다. ${REJECT_BLOCK_REASON}`,
    needsReload: true,
  };
}
