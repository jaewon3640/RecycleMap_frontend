import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, FileText, Plus, Route, Truck } from 'lucide-react';
import type { ManifestStatus, ManifestSummary, ManifestUser, UserRole } from '../types';
import { MANIFEST_STATUSES } from '../types';
import { STATUS_LABEL, formatDateTime, formatKg, formatPickupDate, formatWindow } from '../labels';
import { USE_MOCK, listManifests } from '../manifestApi';
import { MOCK_FOREIGN_MANIFEST_ID } from '../mock/mockServer';
import { StatusBadge } from './StatusBadge';
import { ErrorNotice } from './ErrorNotice';

const PAGE_SIZE = 10;

export type StatusFilter = ManifestStatus | '';

// 역할별 첫 화면: 제목·안내·기본 상태 필터
export const ROLE_HOME: Record<UserRole, { title: string; hint: string; defaultFilter: StatusFilter }> = {
  EMITTER_STAFF: { title: '내 인계서', hint: '우리 회사가 요청한 수거 건입니다.', defaultFilter: '' },
  TRANSPORTER_STAFF: {
    title: '운반 인계서',
    hint: '우리 회사에 배정된 건입니다. 배차 완료 건을 인수하세요.',
    defaultFilter: 'ASSIGNED',
  },
  PROCESSOR_STAFF: {
    title: '입고 · 계근',
    hint: '우리 회사로 들어오는 건입니다. 운반 중인 건을 계근해 입고 처리하세요.',
    defaultFilter: 'IN_TRANSIT',
  },
  ADMIN: { title: '전체 인계서', hint: '수거 요청 건에 운반 회사를 배정하세요.', defaultFilter: 'REQUESTED' },
};

interface ManifestListProps {
  user: ManifestUser;
  filter: StatusFilter;
  onFilterChange: (f: StatusFilter) => void;
  onSelect: (id: number) => void;
  onCreate: () => void;
  onOpenDispatchBoard?: () => void; // 관리자·운반자: 배차 보드(W4)
}

export function ManifestList({ user, filter, onFilterChange, onSelect, onCreate, onOpenDispatchBoard }: ManifestListProps) {
  const [items, setItems] = useState<ManifestSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const requestSeq = useRef(0); // 필터를 빠르게 바꿀 때 늦게 온 응답 무시

  const load = useCallback(
    async (cursor: string | null) => {
      const seq = ++requestSeq.current;
      if (cursor) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const page = await listManifests({ status: filter || undefined, cursor, size: PAGE_SIZE });
        if (seq !== requestSeq.current) return;
        setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
      } catch (err) {
        if (seq !== requestSeq.current) return;
        if (!cursor) setItems([]);
        setError(err);
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [filter],
  );

  useEffect(() => {
    load(null);
  }, [load]);

  const home = ROLE_HOME[user.role];
  const filters: StatusFilter[] = ['', ...MANIFEST_STATUSES];

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm text-gray-500 pt-2">{home.hint}</p>
        {user.role === 'EMITTER_STAFF' && (
          <button
            onClick={onCreate}
            className="flex-shrink-0 inline-flex items-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-bold rounded-xl shadow hover:shadow-lg transition-all"
          >
            <Plus className="w-4 h-4" />
            수거 요청
          </button>
        )}
        {onOpenDispatchBoard && (user.role === 'ADMIN' || user.role === 'TRANSPORTER_STAFF') && (
          <button
            onClick={onOpenDispatchBoard}
            className="flex-shrink-0 inline-flex items-center gap-1.5 px-4 py-2.5 bg-gray-900 text-white font-bold rounded-xl shadow hover:shadow-lg transition-all"
          >
            <Route className="w-4 h-4" />
            배차 보드
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="상태 필터">
        {filters.map((f) => (
          <button
            key={f || 'ALL'}
            role="tab"
            aria-selected={filter === f}
            onClick={() => onFilterChange(f)}
            className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
              filter === f
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'
            }`}
          >
            {f ? STATUS_LABEL[f] : '전체'}
          </button>
        ))}
      </div>

      <ErrorNotice error={error} />

      {loading ? (
        <div className="flex justify-center items-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-500"></div>
        </div>
      ) : items.length === 0 && !error ? (
        <div className="text-center py-16 bg-white rounded-3xl border-2 border-dashed border-gray-200">
          <FileText className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500 font-medium">
            {filter ? `'${STATUS_LABEL[filter]}' 상태의 인계서가 없습니다.` : '인계서가 없습니다.'}
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((m) => (
            <li key={m.id}>
              <button
                onClick={() => onSelect(m.id)}
                className="w-full text-left bg-white rounded-2xl p-5 shadow-sm border border-gray-100 hover:border-green-300 hover:shadow transition-all flex items-center gap-4"
              >
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-gray-400 font-mono">#{m.id}</span>
                    <StatusBadge status={m.status} />
                    <span className="font-bold text-gray-900">{m.wasteType.name}</span>
                    <span className="text-xs text-gray-400">{m.wasteType.code}</span>
                  </div>
                  <div className="text-sm text-gray-600 flex items-center gap-1.5 flex-wrap">
                    <span>{m.emitter.name}</span>
                    <Truck className="w-3.5 h-3.5 text-gray-400" />
                    <span className={m.transporter ? '' : 'text-gray-400'}>{m.transporter?.name ?? '배정 전'}</span>
                    <ChevronRight className="w-3.5 h-3.5 text-gray-400" />
                    <span>{m.processor.name}</span>
                  </div>
                  <div className="text-xs text-gray-500 flex gap-3 flex-wrap">
                    <span>신고 {formatKg(m.declaredKg)}</span>
                    <span>순중량 {m.netKg === null ? '계근 전' : formatKg(m.netKg)}</span>
                    <span>
                      수거 {formatPickupDate(m.pickupDate)} {formatWindow(m.window)}
                    </span>
                    <span>갱신 {formatDateTime(m.updatedAt)}</span>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-gray-300 flex-shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {nextCursor && !loading && (
        <div className="flex justify-center">
          <button
            onClick={() => load(nextCursor)}
            disabled={loadingMore}
            className="px-5 py-2.5 bg-white border-2 border-gray-200 rounded-xl text-sm font-semibold text-gray-700 hover:border-green-300 disabled:opacity-50"
          >
            {loadingMore ? '불러오는 중...' : '더 보기'}
          </button>
        </div>
      )}

      {USE_MOCK && user.role !== 'ADMIN' && (
        <p className="text-xs text-gray-400 text-center">
          목 확인용:{' '}
          <button className="underline hover:text-gray-600" onClick={() => onSelect(MOCK_FOREIGN_MANIFEST_ID)}>
            다른 회사 인계서 #{MOCK_FOREIGN_MANIFEST_ID} 열기 (403)
          </button>
        </p>
      )}
    </div>
  );
}
