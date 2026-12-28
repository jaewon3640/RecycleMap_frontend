import { useState, type FormEvent } from 'react';
import { mockServer } from '../../manifest/mock/mockServer';
import { USE_MOCK } from '../../manifest/manifestApi';
import { formatKg } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { FIELD, Field, MOCK_TOOL, PRIMARY } from '../../settlement/components/shared';
import { weighingMock } from '../mock/weighingMock';
import { discardPending, resolvePending } from '../weighingApi';
import type { PendingReading } from '../types';
import { REASON_HINT, describeWeighingError } from '../labels';
import { RawMessage } from './PendingClosed';
import type { PendingDone } from './PendingScreen';

interface PendingActionsProps {
  pending: PendingReading;
  onDone: (result: PendingDone) => void;
  onReload: () => void;
}

// 펼친 보류 행: 원문, 후보 인계서, 매칭, 폐기.
// 순중량 계산과 tare > gross 검증은 수기 계근과 같이 서버에 맡긴다.
export function PendingActions({ pending, onDone, onReload }: PendingActionsProps) {
  const invalid = pending.reason === 'INVALID_PAYLOAD';
  // 값 오류면 받은 무게를 믿을 수 없으므로 비워 두고 직접 입력하게 한다
  const [gross, setGross] = useState(invalid ? '' : String(pending.grossKg ?? ''));
  const [tare, setTare] = useState(invalid ? '' : String(pending.tareKg ?? ''));
  const [checkedIds, setCheckedIds] = useState<number[]>([]);
  const [memo, setMemo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const run = async (fn: () => Promise<PendingDone>) => {
    setSubmitting(true);
    setError(null);
    try {
      onDone(await fn());
    } catch (err) {
      setError(err);
      setSubmitting(false);
    }
  };

  // 비웠거나 고치지 않은 무게는 null로 보내 보류 행의 값을 쓰게 한다. 값 오류는 항상 보낸다(필수).
  const weight = (input: string, original: number | null) =>
    input === '' || (!invalid && Number(input) === original) ? null : Number(input);

  const match = (manifestIds: number[]) =>
    run(async () => {
      const details = await resolvePending(pending.id, {
        manifestIds,
        grossKg: weight(gross, pending.grossKg),
        tareKg: weight(tare, pending.tareKg),
      });
      const shares = details.map((d) => `#${d.id} ${formatKg(d.netKg)}`).join(', ');
      return {
        text:
          details.length > 1
            ? `보류 #${pending.id} 건을 인계서 ${details.length}건에 나눠 매칭했습니다. 순중량 ${shares}`
            : `보류 #${pending.id} 건을 인계서에 매칭했습니다. 순중량 ${shares}`,
        manifestIds: details.map((d) => d.id),
      };
    });

  const submitMatch = (e: FormEvent) => {
    e.preventDefault();
    if (selected.length > 0) match(selected.map((m) => m.id));
  };

  const submitDiscard = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await discardPending(pending.id, { memo: memo.trim() });
      return { text: `보류 #${pending.id} 건을 폐기했습니다.` };
    });
  };

  const reload = () => {
    setError(null);
    onReload();
  };

  // 다시 불러온 뒤 후보에서 사라진 인계서는 고른 것으로 치지 않는다
  const selected = pending.candidates.filter((m) => checkedIds.includes(m.id));
  const toggle = (id: number) =>
    setCheckedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <div className="bg-gray-50 rounded-2xl p-4 mb-3 space-y-4">
      <p className="text-sm text-gray-700">{REASON_HINT[pending.reason]}</p>
      <RawMessage pending={pending} />

      <form onSubmit={submitMatch} aria-label="매칭" className="space-y-3">
        <fieldset>
          <legend className="text-sm font-medium text-gray-700 mb-1">후보 인계서 (이 처리 회사로 운반 중, 여러 건 선택 가능)</legend>
          {pending.candidates.length === 0 ? (
            <p className="text-sm text-gray-500">운반 중인 인계서가 없습니다.</p>
          ) : (
            <div className="space-y-2">
              {pending.candidates.map((m) => (
                <label
                  key={m.id}
                  className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-2 bg-white px-3 py-2 text-sm cursor-pointer ${
                    selected.includes(m) ? 'border-green-500' : 'border-gray-200 hover:border-gray-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selected.includes(m)}
                    onChange={() => toggle(m.id)}
                  />
                  <span className="font-mono text-xs text-gray-500">#{m.id}</span>
                  <span className="font-semibold">{m.wasteType.name}</span>
                  <span>
                    {m.emitter.name} · {m.transporter?.name ?? '-'}
                  </span>
                  <span className="ml-auto text-gray-600 tabular-nums">신고 {formatKg(m.declaredKg)}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>
        {selected.length > 1 && (
          <p className="text-sm text-indigo-700" data-testid="split-hint">
            고른 {selected.length}건(신고 합계 {formatKg(selected.reduce((sum, m) => sum + m.declaredKg, 0))})에 트럭 순중량을
            신고량 비율로 나눠 기록합니다. 아래 무게는 트럭 전체 값입니다.
          </p>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <Field label={`총중량 (kg)${invalid ? ' 필수' : ''}`}>
            <input
              type="number"
              step="0.1"
              inputMode="decimal"
              required={invalid}
              value={gross}
              onChange={(e) => setGross(e.target.value)}
              className={`${FIELD} w-36 text-right tabular-nums`}
            />
          </Field>
          <Field label={`공차중량 (kg)${invalid ? ' 필수' : ''}`}>
            <input
              type="number"
              step="0.1"
              inputMode="decimal"
              required={invalid}
              value={tare}
              onChange={(e) => setTare(e.target.value)}
              className={`${FIELD} w-36 text-right tabular-nums`}
            />
          </Field>
          <button type="submit" disabled={submitting || selected.length === 0} className={PRIMARY}>
            {selected.length > 1 ? `${selected.length}건에 나눠 매칭` : '이 인계서로 매칭'}
          </button>
        </div>
        <p className="text-xs text-gray-500">매칭하면 인계서가 바로 입고 상태로 바뀌며 되돌릴 수 없습니다.</p>
      </form>

      <form onSubmit={submitDiscard} aria-label="폐기" className="flex flex-wrap items-end gap-3 border-t border-gray-200 pt-4">
        <Field label="폐기 사유 (필수)">
          <input
            required
            pattern=".*\S.*"
            title="폐기 사유를 입력하세요"
            maxLength={500}
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            placeholder="예: 테스트 메시지"
            className={`${FIELD} w-64`}
          />
        </Field>
        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 rounded-xl border-2 border-red-200 bg-white text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
        >
          폐기
        </button>
      </form>

      <ErrorNotice error={error} describe={describeWeighingError} onReload={reload} reloadLabel="보류 큐 다시 불러오기" />

      {USE_MOCK && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-amber-800">
          <span className="font-bold">목 확인용:</span>
          <button type="button" className={MOCK_TOOL} onClick={() => weighingMock.simulateResolvedElsewhere(pending.id)}>
            다른 사용자가 먼저 처리 (→ ALREADY_RESOLVED)
          </button>
          <button
            type="button"
            className={MOCK_TOOL}
            disabled={selected.length === 0}
            onClick={() => mockServer.simulateWeighedElsewhere(selected[0].id)}
          >
            고른 첫 인계서를 먼저 계근 (→ ALREADY_WEIGHED)
          </button>
          <button
            type="button"
            className={MOCK_TOOL}
            disabled={submitting}
            onClick={() => match([...selected.map((m) => m.id), weighingMock.foreignManifestId(pending.processorId)])}
          >
            다른 회사 인계서를 넣어 매칭 (→ ILLEGAL_TRANSITION)
          </button>
        </div>
      )}
    </div>
  );
}
