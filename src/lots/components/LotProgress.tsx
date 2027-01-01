import { Factory, GitBranch } from 'lucide-react';
import { SECONDARY } from '../../settlement/components/shared';
import { formatKg2, subtractKg } from '../labels';
import type { LotAvailability } from '../types';

// 인계서 상세의 "로트 투입 현황". 못 받았으면 availability가 null이다
export function LotProgress({
  availability: a,
  processed,
  onOpenTrace,
}: {
  availability: LotAvailability | null;
  processed: boolean;
  onOpenTrace?: () => void; // 운반자는 추적할 수 없어 넘기지 않는다
}) {
  const open = a ? subtractKg(a.inputKg, a.closedInputKg) : 0;
  const percent = (kg: number) => (a && a.weighedKg > 0 ? `${Math.min(100, (kg / a.weighedKg) * 100)}%` : '0%');
  return (
    <section data-testid="lot-progress" className="bg-white rounded-3xl shadow-sm border border-gray-100 p-6">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <h3 className="font-bold text-gray-900 flex items-center gap-2">
          <Factory className="w-5 h-5 text-violet-600" />
          로트 투입 현황
        </h3>
        {a && a.inputKg > 0 && onOpenTrace && (
          <button onClick={onOpenTrace} className={`${SECONDARY} ml-auto`}>
            <GitBranch className="w-4 h-4" />
            어디에 쓰였는지 추적
          </button>
        )}
      </div>
      {!a ? (
        <p className="text-sm text-gray-500">로트 투입 현황을 불러오지 못했습니다. 새로고침하면 다시 확인합니다.</p>
      ) : a.inputKg === 0 && processed ? (
        <p className="text-sm text-gray-500">로트 기록 없이 처리 완료된 인계서입니다.</p>
      ) : (
        <div className="space-y-4">
          <div className="h-3 rounded-full bg-gray-100 overflow-hidden flex gap-0.5" aria-hidden="true">
            <div className="bg-violet-600" style={{ width: percent(a.closedInputKg) }} />
            <div className="bg-violet-300" style={{ width: percent(open) }} />
          </div>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
            <Item label="계근 순중량" kg={a.weighedKg} />
            <Item label="마감된 로트에 투입" kg={a.closedInputKg} mark="bg-violet-600" />
            <Item label="작업 중인 로트에 투입" kg={open} mark="bg-violet-300" />
            <Item label="남은 양" kg={a.remainingKg} mark="bg-gray-200" />
          </dl>
          {!a.lotRequired && (
            <p className="text-xs text-gray-500">사용 중인 라인이 없는 처리시설이라 로트에 투입하지 않아도 처리 완료로 바꿀 수 있습니다.</p>
          )}
        </div>
      )}
    </section>
  );
}

function Item({ label, kg, mark }: { label: string; kg: number; mark?: string }) {
  return (
    <div>
      <dt className="text-xs text-gray-500 flex items-center gap-1.5">
        {mark && <span className={`w-2.5 h-2.5 rounded-sm ${mark}`} />}
        {label}
      </dt>
      <dd className="font-semibold text-gray-900 tabular-nums">{formatKg2(kg)}</dd>
    </div>
  );
}
