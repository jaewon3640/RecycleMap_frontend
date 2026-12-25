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
    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await createManifest({
        wasteTypeId: Number(wasteTypeId),
        declaredKg: Number(declaredKg),
        processorId: Number(processorId),
        memo: memo.trim() || null,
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
          disabled={submitting}
          className="flex-[2] py-3 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-bold rounded-xl shadow hover:shadow-lg flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
          {submitting ? '요청 중...' : '수거 요청'}
        </button>
      </div>
    </form>
  );
}
