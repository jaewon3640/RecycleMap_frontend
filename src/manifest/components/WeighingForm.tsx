import { useState } from 'react';
import { Scale } from 'lucide-react';
import type { WeighingRequest } from '../types';
import { toDateTimeLocalValue, toOffsetIso } from '../labels';

interface WeighingFormProps {
  version: number;
  submitting: boolean;
  onSubmit: (body: WeighingRequest) => void;
}

const inputClass =
  'w-full px-3 py-2.5 bg-white border-2 border-gray-200 rounded-xl focus:outline-none focus:border-teal-500 text-gray-900';

// 처리자 수기 계근 (설비 장애 시 폴백). 순중량(net)은 서버가 계산하므로 여기서 계산·전송하지 않는다.
// tare > gross 같은 값 검증도 서버(400 INVALID_INPUT)에 맡기고 결과를 화면에 안내한다.
// 계근 시각(weighedAt)은 선택: 비우면 보내지 않고 서버가 현재 시각을 쓴다. 미래 시각은 여기서 막는다(서버도 400).
export function WeighingForm({ version, submitting, onSubmit }: WeighingFormProps) {
  const [gross, setGross] = useState('');
  const [tare, setTare] = useState('');
  const [weighedAt, setWeighedAt] = useState('');
  const [timeError, setTimeError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const body: WeighingRequest = { grossKg: Number(gross), tareKg: Number(tare), version };
    if (weighedAt) {
      const at = new Date(weighedAt);
      if (Number.isNaN(at.getTime())) {
        setTimeError('계근 시각 형식이 올바르지 않습니다.');
        return;
      }
      if (at.getTime() > Date.now()) {
        setTimeError('계근 시각은 미래일 수 없습니다.');
        return;
      }
      body.weighedAt = toOffsetIso(at);
    }
    setTimeError('');
    onSubmit(body);
  };

  return (
    <form onSubmit={handleSubmit} className="bg-teal-50/50 border-2 border-teal-100 rounded-2xl p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Scale className="w-5 h-5 text-teal-600" />
        <h3 className="font-bold text-gray-900">수기 계근 입력</h3>
      </div>
      <p className="text-xs text-gray-500">계근을 기록하면 인계서가 '입고' 상태로 바뀝니다. 순중량은 서버가 계산합니다.</p>
      <div className="grid sm:grid-cols-3 gap-3">
        <div>
          <label htmlFor="grossKg" className="block text-sm font-medium text-gray-700 mb-1">
            총중량 gross (kg)
          </label>
          <input
            id="grossKg"
            type="number"
            required
            step="0.1"
            inputMode="decimal"
            value={gross}
            onChange={(e) => setGross(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="tareKg" className="block text-sm font-medium text-gray-700 mb-1">
            공차중량 tare (kg)
          </label>
          <input
            id="tareKg"
            type="number"
            required
            step="0.1"
            inputMode="decimal"
            value={tare}
            onChange={(e) => setTare(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="weighedAt" className="block text-sm font-medium text-gray-700 mb-1">
            계근 시각 <span className="text-gray-400 font-normal">(선택)</span>
          </label>
          <input
            id="weighedAt"
            type="datetime-local"
            value={weighedAt}
            max={toDateTimeLocalValue(new Date())}
            onChange={(e) => {
              setWeighedAt(e.target.value);
              setTimeError('');
            }}
            aria-invalid={timeError ? true : undefined}
            className={inputClass}
          />
          {timeError ? (
            <p className="text-xs text-red-600 mt-1">{timeError}</p>
          ) : (
            <p className="text-xs text-gray-400 mt-1">비우면 서버가 현재 시각으로 기록합니다.</p>
          )}
        </div>
      </div>
      <button
        type="submit"
        disabled={submitting}
        className="w-full py-3 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl disabled:opacity-50"
      >
        {submitting ? '기록 중...' : '계근 기록 후 입고'}
      </button>
    </form>
  );
}
