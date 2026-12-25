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
export function WeighingForm({ version, submitting, onSubmit }: WeighingFormProps) {
  const [gross, setGross] = useState('');
  const [tare, setTare] = useState('');
  const [weighedAt, setWeighedAt] = useState(() => toDateTimeLocalValue(new Date()));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      grossKg: Number(gross),
      tareKg: Number(tare),
      weighedAt: toOffsetIso(new Date(weighedAt)),
      version,
    });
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
            계근 시각
          </label>
          <input
            id="weighedAt"
            type="datetime-local"
            required
            value={weighedAt}
            onChange={(e) => setWeighedAt(e.target.value)}
            className={inputClass}
          />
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
