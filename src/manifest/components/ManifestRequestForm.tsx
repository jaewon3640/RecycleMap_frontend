import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import type { Company, WasteType } from '../types';
import { createManifest, listCompanies, listWasteTypes } from '../manifestApi';
import { ErrorNotice } from './ErrorNotice';

interface ManifestRequestFormProps {
  onCreated: (id: number) => void;
  onCancel: () => void;
}

const inputClass =
  'w-full px-4 py-3 bg-white border-2 border-gray-200 rounded-xl focus:outline-none focus:border-green-500 text-gray-900';

// 배출자 수거 요청 (POST /api/manifests). 배출 회사는 서버가 로그인 사용자 회사로 정한다.
export function ManifestRequestForm({ onCreated, onCancel }: ManifestRequestFormProps) {
  const [wasteTypes, setWasteTypes] = useState<WasteType[]>([]);
  const [processors, setProcessors] = useState<Company[]>([]);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [wasteTypeId, setWasteTypeId] = useState('');
  const [declaredKg, setDeclaredKg] = useState('');
  const [processorId, setProcessorId] = useState('');
  const [memo, setMemo] = useState('');
  // W4 §4e 선택 입력. 비워 두면 날짜 무관 / 우리 회사 기본값
  const [pickupDate, setPickupDate] = useState('');
  const [windowOpen, setWindowOpen] = useState('');
  const [windowClose, setWindowClose] = useState('');
  const [serviceMinutes, setServiceMinutes] = useState('');
  // 한쪽만 넣으면 나머지는 회사 기본값이라 화면은 비교할 수 없다 → 서버가 판단한다
  const windowInvalid = windowOpen !== '' && windowClose !== '' && windowOpen >= windowClose;
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);

  useEffect(() => {
    Promise.all([listWasteTypes(), listCompanies('PROCESSOR')])
      .then(([w, p]) => {
        setWasteTypes(w);
        setProcessors(p);
      })
      .catch(setLoadError);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (windowInvalid) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await createManifest({
        wasteTypeId: Number(wasteTypeId),
        declaredKg: Number(declaredKg),
        processorId: Number(processorId),
        memo: memo.trim() || null,
        pickupDate: pickupDate || undefined,
        windowOpen: windowOpen || undefined,
        windowClose: windowClose || undefined,
        serviceMinutes: serviceMinutes ? Number(serviceMinutes) : undefined,
      });
      onCreated(created.id);
    } catch (err) {
      setSubmitError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-3xl shadow-sm border border-gray-100 p-6 md:p-8 space-y-5 max-w-xl">
      <ErrorNotice error={loadError} />

      <div>
        <label htmlFor="wasteType" className="block text-sm font-medium text-gray-700 mb-2">
          폐기물 종류
        </label>
        <select id="wasteType" required value={wasteTypeId} onChange={(e) => setWasteTypeId(e.target.value)} className={inputClass}>
          <option value="" disabled>
            선택하세요
          </option>
          {wasteTypes.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name} ({w.code})
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="declaredKg" className="block text-sm font-medium text-gray-700 mb-2">
          신고 무게 (kg)
        </label>
        <input
          id="declaredKg"
          type="number"
          required
          min="0.1"
          step="0.1"
          inputMode="decimal"
          value={declaredKg}
          onChange={(e) => setDeclaredKg(e.target.value)}
          placeholder="예: 1200"
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor="processor" className="block text-sm font-medium text-gray-700 mb-2">
          처리 회사
        </label>
        <select id="processor" required value={processorId} onChange={(e) => setProcessorId(e.target.value)} className={inputClass}>
          <option value="" disabled>
            선택하세요
          </option>
          {processors.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.district}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="rounded-2xl border border-gray-200 p-4 space-y-4">
        <legend className="px-1 text-sm font-medium text-gray-700">
          수거 일정 <span className="text-gray-400 font-normal">(선택)</span>
        </legend>
        <div>
          <label htmlFor="pickupDate" className="block text-sm text-gray-700 mb-1">
            수거 희망일
          </label>
          <input
            id="pickupDate"
            type="date"
            value={pickupDate}
            onChange={(e) => setPickupDate(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <span className="block text-sm text-gray-700 mb-1">수거 가능 시간</span>
          <div className="flex items-center gap-2">
            <input
              type="time"
              aria-label="수거 가능 시작 시각"
              aria-invalid={windowInvalid}
              value={windowOpen}
              onChange={(e) => setWindowOpen(e.target.value)}
              className={inputClass}
            />
            <span className="text-gray-400">~</span>
            <input
              type="time"
              aria-label="수거 가능 끝 시각"
              aria-invalid={windowInvalid}
              value={windowClose}
              onChange={(e) => setWindowClose(e.target.value)}
              className={inputClass}
            />
          </div>
          {windowInvalid && (
            <p role="alert" className="mt-1 text-sm text-red-600">
              끝 시각은 시작 시각보다 늦어야 합니다.
            </p>
          )}
        </div>
        <div>
          <label htmlFor="serviceMinutes" className="block text-sm text-gray-700 mb-1">
            상차 시간 (분)
          </label>
          <input
            id="serviceMinutes"
            type="number"
            min="1"
            max="1440"
            step="1"
            inputMode="numeric"
            value={serviceMinutes}
            onChange={(e) => setServiceMinutes(e.target.value)}
            placeholder="예: 15"
            className={inputClass}
          />
        </div>
        <p className="text-xs text-gray-500">
          희망일을 비우면 아무 날이나 수거하고, 시간을 비우면 우리 회사 기본값을 씁니다.
        </p>
      </fieldset>

      <div>
        <label htmlFor="memo" className="block text-sm font-medium text-gray-700 mb-2">
          메모 <span className="text-gray-400 font-normal">(선택)</span>
        </label>
        <textarea
          id="memo"
          rows={3}
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          placeholder="예: 2층 하역장"
          className={inputClass}
        />
      </div>

      <ErrorNotice error={submitError} />

      <div className="flex gap-3 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 py-3 bg-white border-2 border-gray-200 rounded-xl font-semibold text-gray-600 hover:bg-gray-50"
        >
          취소
        </button>
        <button
          type="submit"
          disabled={submitting || windowInvalid}
          className="flex-[2] py-3 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-bold rounded-xl shadow hover:shadow-lg flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
          {submitting ? '요청 중...' : '수거 요청'}
        </button>
      </div>
    </form>
  );
}
