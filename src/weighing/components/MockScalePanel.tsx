import { useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { MOCK_TOOL } from '../../settlement/components/shared';
import { REASON_LABEL, RESULT_LABEL } from '../labels';
import { weighingMock, type SimulateKind } from '../mock/weighingMock';

const KINDS: Array<{ kind: SimulateKind; label: string }> = [
  { kind: 'SINGLE', label: '정상' },
  { kind: 'PROPORTIONAL', label: '여러 곳 배차' },
  { kind: 'UNKNOWN_SCALE', label: REASON_LABEL.UNKNOWN_SCALE },
  { kind: 'NO_CANDIDATE', label: REASON_LABEL.NO_CANDIDATE },
  { kind: 'MULTIPLE_CANDIDATES', label: REASON_LABEL.MULTIPLE_CANDIDATES },
  { kind: 'INVALID_PAYLOAD', label: REASON_LABEL.INVALID_PAYLOAD },
  { kind: 'BROKEN_JSON', label: '깨진 JSON' },
  { kind: 'DUPLICATE_IGNORED', label: '중복' },
  { kind: 'LATE_IGNORED', label: '늦은 계근' },
];

// 목 모드 전용: 계근기가 메시지를 보낸 것처럼 매칭 규칙을 태운다
export function MockScalePanel({ processorId, onSent }: { processorId: number; onSent: () => void }) {
  const [message, setMessage] = useState('');

  const send = (kind: SimulateKind, label: string) => {
    const item = weighingMock.simulate(processorId, kind);
    if (!item) {
      setMessage(`'${label}' 조건에 맞는 차량이 없습니다. 목 데이터를 초기화하세요.`);
      return;
    }
    const target = item.manifestIds.length
      ? ` · 인계서 ${item.manifestIds.map((id) => `#${id}`).join(', ')}`
      : item.pendingId
        ? ` · 보류 #${item.pendingId}`
        : '';
    setMessage(`${item.plate ?? '번호판 없음'} → ${RESULT_LABEL[item.result]}${target}`);
    onSent();
  };

  return (
    <section
      aria-label="계근 메시지 흉내 내기"
      className="border-2 border-dashed border-amber-200 rounded-2xl p-4 text-xs text-amber-800 space-y-2"
    >
      <p className="font-bold flex items-center gap-1.5">
        <FlaskConical className="w-4 h-4" />
        계근 메시지 흉내 내기 (목 모드에만 있음)
      </p>
      <div className="flex flex-wrap gap-2">
        {KINDS.map(({ kind, label }) => (
          <button key={kind} type="button" onClick={() => send(kind, label)} className={MOCK_TOOL}>
            {label}
          </button>
        ))}
      </div>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
