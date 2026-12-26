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
  const { resolvedManifestIds } = pending;
  return (
    <div className="bg-gray-50 rounded-2xl p-4 mb-3 space-y-4 text-sm text-gray-700">
      <p>
        <b>{STATUS_LABEL[pending.status]}</b> · {formatDateTime(pending.resolvedAt)}
        {pending.resolvedBy !== null && ` · 사용자 #${pending.resolvedBy}`}
      </p>
      {pending.status === 'DISCARDED' && <p>폐기 사유: {pending.memo ?? '기록 없음'}</p>}
      {resolvedManifestIds.length > 0 && (
        <div>
          <p className="font-medium mb-1">매칭한 인계서 {resolvedManifestIds.length}건</p>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {resolvedManifestIds.map((id) => (
              <button key={id} onClick={() => onOpenManifest(id)} className="underline whitespace-nowrap">
                인계서 #{id} 보기
              </button>
            ))}
          </div>
        </div>
      )}
      <RawMessage pending={pending} />
    </div>
  );
}
