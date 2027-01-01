import { AlertCircle, Lock, RefreshCw } from 'lucide-react';
import { getApiError, getForbiddenMessage, isForbidden } from '../../api';

// 계약 §3 오류를 화면 안 안내로 바꾼다. 401은 src/api.ts 인터셉터가 처리하므로 여기 오지 않는다.
export interface ErrorView {
  tone: 'warn' | 'error' | 'forbidden';
  title: string;
  message: string;
  needsReload: boolean; // 최신 상세를 다시 불러와야 하는 경우
}

export function describeError(err: unknown): ErrorView {
  const { status, code, message } = getApiError(err);

  if (isForbidden(err)) {
    return {
      tone: 'forbidden',
      title: '권한이 없습니다',
      message: getForbiddenMessage(err),
      needsReload: false,
    };
  }
  if (code === 'CONCURRENT_MODIFICATION') {
    return {
      tone: 'warn',
      title: '다른 사용자가 먼저 변경했습니다',
      message: '이 인계서가 방금 다른 곳에서 바뀌었습니다. 최신 상세를 다시 불러온 뒤 다시 시도하세요.',
      needsReload: true,
    };
  }
  if (code === 'ILLEGAL_TRANSITION') {
    return {
      tone: 'warn',
      title: '지금 상태에서는 할 수 없는 작업입니다',
      message: message ?? '인계서 상태가 바뀌었을 수 있습니다. 최신 상세를 다시 불러오세요.',
      needsReload: true,
    };
  }
  if (code === 'ALREADY_WEIGHED') {
    return {
      tone: 'warn',
      title: '이미 계근된 인계서입니다',
      message: message ?? '최신 상세를 다시 불러와 계근 결과를 확인하세요.',
      needsReload: true,
    };
  }
  if (code === 'ALREADY_DISPATCHED') {
    // W4 §4d-2: 계획 배차에 든 인계서를 직접 배정하려 할 때
    return {
      tone: 'warn',
      title: '이미 배차에 들어 있는 인계서입니다',
      message: '배차 보드에서 그 배차를 확정하거나, 정지점을 뺀 뒤 다시 배정하세요.',
      needsReload: false,
    };
  }
  if (code === 'LOT_INPUT_INCOMPLETE') {
    return {
      tone: 'warn',
      title: '로트 투입이 끝나지 않았습니다',
      message: '계근한 무게 전부가 마감된 로트에 들어가야 처리 완료로 바꿀 수 있습니다. 아래 로트 투입 현황을 확인하세요.',
      needsReload: true,
    };
  }
  if (status === 400 || code === 'INVALID_INPUT') {
    return {
      tone: 'error',
      title: '입력값을 확인하세요',
      message: message ?? '필수값이 빠졌거나 값이 올바르지 않습니다.',
      needsReload: false,
    };
  }
  if (status === 404 || code === 'MANIFEST_NOT_FOUND') {
    return {
      tone: 'error',
      title: '인계서를 찾을 수 없습니다',
      message: message ?? '삭제되었거나 없는 인계서입니다.',
      needsReload: false,
    };
  }
  if (status === null) {
    return {
      tone: 'error',
      title: '서버와 연결할 수 없습니다',
      message: '네트워크 상태를 확인한 뒤 다시 시도하세요.',
      needsReload: false,
    };
  }
  return {
    tone: 'error',
    title: '요청을 처리하지 못했습니다',
    message: message ?? `오류가 발생했습니다. (HTTP ${status})`,
    needsReload: false,
  };
}

const TONE_STYLE: Record<ErrorView['tone'], string> = {
  warn: 'bg-amber-50 border-amber-200 text-amber-800',
  error: 'bg-red-50 border-red-200 text-red-700',
  forbidden: 'bg-slate-50 border-slate-200 text-slate-700',
};

interface ErrorNoticeProps {
  error: unknown;
  onReload?: () => void;
  className?: string;
  describe?: (err: unknown) => ErrorView; // 화면별 문구(예: 배차 보드). 기본은 인계서 문구
  reloadLabel?: string;
}

export function ErrorNotice({
  error,
  onReload,
  className = '',
  describe = describeError,
  reloadLabel = '최신 상세 다시 불러오기',
}: ErrorNoticeProps) {
  if (!error) return null;
  const view = describe(error);
  const Icon = view.tone === 'forbidden' ? Lock : AlertCircle;
  return (
    <div role="alert" className={`border-2 rounded-xl p-4 flex items-start gap-3 ${TONE_STYLE[view.tone]} ${className}`}>
      <Icon className="w-5 h-5 flex-shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="font-bold text-sm">{view.title}</p>
        <p className="text-sm mt-0.5 break-keep">{view.message}</p>
        {view.needsReload && onReload && (
          <button
            type="button"
            onClick={onReload}
            className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-current rounded-lg text-sm font-semibold hover:bg-white/70"
          >
            <RefreshCw className="w-4 h-4" />
            {reloadLabel}
          </button>
        )}
      </div>
    </div>
  );
}
