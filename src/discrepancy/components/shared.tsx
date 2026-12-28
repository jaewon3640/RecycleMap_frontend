import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { FIELD, SECONDARY } from '../../settlement/components/shared';
import { MAX_TEXT, METHOD_HINT, METHOD_LABEL, METHOD_STYLE } from '../labels';
import type { DiscrepancyMethod, Page } from '../types';

export const PAGE_SIZE = 20;

// 쪽 번호 방식 목록. fetchPage가 바뀌면(필터 변경) 다시 불러온다. 늦게 온 앞선 응답은 버린다.
export function usePagedList<T>(fetchPage: (page: number) => Promise<Page<T>>, page: number, onPageChange: (page: number) => void) {
  const [data, setData] = useState<Page<T> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const requestSeq = useRef(0);
  const changePage = useRef(onPageChange);
  changePage.current = onPageChange;

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const next = await fetchPage(page);
      if (seq !== requestSeq.current) return;
      // 마지막 쪽의 마지막 건을 처리하면 그 쪽이 없어진다. 남은 마지막 쪽으로 옮긴다
      if (next.items.length === 0 && page > 0) {
        changePage.current(Math.max(0, next.totalPages - 1));
        return;
      }
      setData(next);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setData(null);
      setError(err);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [fetchPage, page]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, loading, error, load };
}

export function Pager({ data, disabled, onPageChange }: { data: Page<unknown>; disabled: boolean; onPageChange: (page: number) => void }) {
  if (data.totalPages <= 1) return null;
  return (
    <nav aria-label="쪽 이동" className="flex items-center justify-center gap-3 text-sm text-gray-600">
      <button onClick={() => onPageChange(data.page - 1)} disabled={disabled || data.page === 0} className={SECONDARY}>
        이전
      </button>
      <span className="tabular-nums">
        {data.page + 1} / {data.totalPages}쪽
      </span>
      <button
        onClick={() => onPageChange(data.page + 1)}
        disabled={disabled || data.page + 1 >= data.totalPages}
        className={SECONDARY}
      >
        다음
      </button>
    </nav>
  );
}

export function Badge({ className, title, children }: { className: string; title?: string; children: ReactNode }) {
  return (
    <span title={title} className={`inline-block px-2 py-0.5 rounded-full border text-xs font-bold whitespace-nowrap ${className}`}>
      {children}
    </span>
  );
}

export function MethodBadge({ method }: { method: DiscrepancyMethod }) {
  return (
    <Badge className={METHOD_STYLE[method]} title={METHOD_HINT[method]}>
      {METHOD_LABEL[method]}
    </Badge>
  );
}

export function FilterSelect<T extends string>({
  value,
  labels,
  onChange,
}: {
  value: T | undefined;
  labels: Record<T, string>;
  onChange: (value: T | undefined) => void;
}) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange((e.target.value || undefined) as T | undefined)} className={FIELD}>
      <option value="">전체</option>
      {(Object.keys(labels) as T[]).map((k) => (
        <option key={k} value={k}>
          {labels[k]}
        </option>
      ))}
    </select>
  );
}

// 500자까지의 메모·사유 입력
export function TextInput({
  label,
  required,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  required: boolean;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between gap-2 mb-1">
        <span className="font-medium text-gray-700">
          {label} {required ? '(필수)' : '(선택)'}
        </span>
        <span className="text-xs text-gray-500 tabular-nums">
          {value.length}/{MAX_TEXT}
        </span>
      </span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={MAX_TEXT}
        rows={3}
        placeholder={placeholder}
        className={`${FIELD} w-full`}
      />
    </label>
  );
}

export function DoneNotice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="rounded-xl bg-green-50 border-2 border-green-200 p-4 text-sm text-green-900 flex gap-3">
      <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
      <div className="font-bold">{children}</div>
    </div>
  );
}

export function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="font-semibold text-gray-900 tabular-nums">{children}</dd>
    </div>
  );
}

export const LINK = 'underline decoration-gray-300 hover:decoration-gray-900 whitespace-nowrap';
