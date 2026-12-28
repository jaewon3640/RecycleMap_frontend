import { formatKg, formatShare } from '../../manifest/labels';
import { sumAllocatedKg } from '../labels';
import type { FeedAllocation } from '../types';

// 비례 배분 내역. 수신 현황 응답의 allocations를 그대로 보여 준다 (계약 §5c-9).
export function AllocationDetail({ allocations }: { allocations: FeedAllocation[] }) {
  const truckNetKg = sumAllocatedKg(allocations);
  return (
    // sticky·max-w: 좁은 화면에서 표를 옆으로 밀지 않아도 내역이 보이게 한다
    <div
      data-testid="allocation-detail"
      className="sticky left-0 w-fit max-w-[80vw] rounded-xl bg-indigo-50 border border-indigo-200 px-4 py-3 text-sm text-indigo-900"
    >
      <p className="font-bold">트럭 전체 순중량 {formatKg(truckNetKg)}을 신고량 비율로 나눴습니다</p>
      <ul className="mt-2 space-y-1 tabular-nums">
        {allocations.map((a) => (
          <li key={a.manifestId} className="flex flex-wrap gap-x-4">
            <span className="font-semibold">인계서 #{a.manifestId}</span>
            <span className="font-bold">
              → {formatKg(a.netKg)}
              {truckNetKg ? ` (${formatShare(a.netKg, truckNetKg)})` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
