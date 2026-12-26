import { formatDateTime } from '../../manifest/labels';
import type { PendingReading } from '../types';
import { STATUS_LABEL } from '../labels';

export function RawMessage({ pending }: { pending: PendingReading }) {
  return (
    <div>
      <p className="text-sm font-medium text-gray-700 mb-1">받은 원문</p>
      <pre className="font-sans text-xs bg-white border border-gray-200 rounded-lg p-3 whitespace-pre-wrap break-all">
        {pending.rawPayload}
      </pre>
      <p className="text-xs text-gray-500 mt-1 break-all">
        계근 시각 {formatDateTime(pending.measuredAt)} · messageId {pending.messageId}
      </p>
    </div>
  );
}

interface PendingClosedProps {
  pending: PendingReading;
  onOpenManifest: (id: number) => void;
}

// 이미 매칭했거나 폐기한 보류 행: 처리 결과만 보여 준다
export function PendingClosed({ pending, onOpenManifest }: PendingClosedProps) {
  const { resolvedManifestId } = pending;
  return (
    <div className="bg-gray-50 rounded-2xl p-4 mb-3 space-y-4 text-sm text-gray-700">
      <p>
        <b>{STATUS_LABEL[pending.status]}</b> · {formatDateTime(pending.resolvedAt)}
        {pending.resolvedBy !== null && ` · 사용자 #${pending.resolvedBy}`}
      </p>
      {pending.status === 'DISCARDED' && <p>폐기 사유: {pending.memo ?? '기록 없음'}</p>}
      {resolvedManifestId !== null && (
        <div>
          <button onClick={() => onOpenManifest(resolvedManifestId)} className="underline">
            인계서 #{resolvedManifestId} 보기
          </button>
          {/* 응답에는 인계서 번호가 하나뿐이라 여러 건이었는지 알 수 없다 */}
          <p className="text-xs text-gray-500 mt-1">여러 건에 나눠 매칭했다면 전체 내역은 계근 수신 현황에서 볼 수 있습니다.</p>
        </div>
      )}
      <RawMessage pending={pending} />
    </div>
  );
}
