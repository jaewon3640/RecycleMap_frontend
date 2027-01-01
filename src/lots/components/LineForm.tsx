import { useState } from 'react';
import { FIELD, Field, PRIMARY, SECONDARY } from '../../settlement/components/shared';
import { LINE_TYPE_LABEL, MAX_LINE_NAME, parseKg } from '../labels';
import type { LineRequest, LineType, ProcessLine } from '../types';

// line을 주면 수정. 공정 종류는 만든 뒤에 바꿀 수 없다
export function LineForm({
  line,
  busy,
  onSubmit,
  onCancel,
}: {
  line?: ProcessLine;
  busy: boolean;
  onSubmit: (body: LineRequest) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(line?.name ?? '');
  const [type, setType] = useState<LineType>(line?.type ?? 'SORTING');
  const [rated, setRated] = useState(line ? String(line.ratedKgPerHour) : '');
  const ratedKgPerHour = parseKg(rated);
  return (
    <form
      aria-label={line ? `${line.name} 수정` : '라인 추가'}
      onSubmit={(e) => {
        e.preventDefault();
        if (ratedKgPerHour !== null && name.trim()) onSubmit({ name: name.trim(), type, ratedKgPerHour });
      }}
      className="flex flex-wrap items-end gap-3 bg-gray-50 rounded-xl p-3"
    >
      <Field label="라인 이름">
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_LINE_NAME} required className={`${FIELD} w-40`} />
      </Field>
      {!line && (
        <Field label="공정">
          <select value={type} onChange={(e) => setType(e.target.value as LineType)} className={FIELD}>
            {(Object.keys(LINE_TYPE_LABEL) as LineType[]).map((t) => (
              <option key={t} value={t}>
                {LINE_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="정격 (kg/시간)">
        <input value={rated} onChange={(e) => setRated(e.target.value)} inputMode="decimal" required className={`${FIELD} w-28`} />
      </Field>
      <button type="submit" disabled={busy || ratedKgPerHour === null || !name.trim()} className={PRIMARY}>
        {line ? '저장' : '추가'}
      </button>
      <button type="button" onClick={onCancel} className={SECONDARY}>
        취소
      </button>
    </form>
  );
}
