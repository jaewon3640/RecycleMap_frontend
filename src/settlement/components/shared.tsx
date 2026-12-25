import type { ReactNode } from 'react';
import { formatPeriod, formatSigned, recentPeriods, signClass } from '../labels';

export const FIELD = 'px-3 py-2 border-2 border-gray-200 rounded-xl focus:border-green-500 outline-none bg-white text-sm';
export const PRIMARY =
  'inline-flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-green-500 to-emerald-600 text-white text-sm font-bold rounded-xl shadow hover:shadow-lg disabled:opacity-50';
export const SECONDARY =
  'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border-2 border-gray-200 bg-white text-sm font-semibold text-gray-700 hover:border-gray-400 disabled:opacity-50';
export const MOCK_TOOL =
  'px-2 py-1 rounded-md border border-amber-200 bg-amber-50 text-xs text-amber-800 hover:bg-amber-100 disabled:opacity-50';

export function Card({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
      {(title || action) && (
        <div className="flex flex-wrap items-center gap-2">
          {title && <h2 className="font-bold text-gray-900">{title}</h2>}
          {action && <div className="ml-auto flex flex-wrap items-center gap-2">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="text-sm">
      <span className="block font-medium text-gray-700 mb-1">{label}</span>
      {children}
    </label>
  );
}

export function PeriodSelect({
  value,
  onChange,
  allowAll = false,
}: {
  value: string;
  onChange: (period: string) => void;
  allowAll?: boolean;
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={FIELD}>
      {allowAll && <option value="">전체 기간</option>}
      {recentPeriods().map((p) => (
        <option key={p} value={p}>
          {formatPeriod(p)}
        </option>
      ))}
    </select>
  );
}

export function Amount({ value, className = '' }: { value: number; className?: string }) {
  return <span className={`tabular-nums whitespace-nowrap ${signClass(value)} ${className}`}>{formatSigned(value)}</span>;
}

export function Spinner() {
  return (
    <div className="flex justify-center items-center py-16" role="status" aria-label="불러오는 중">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-500"></div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-gray-500 text-center py-10">{children}</p>;
}

export const SIGN_HINT = '+ 는 회사가 플랫폼에 낼 돈, − 는 플랫폼이 회사에 줄 돈입니다.';
