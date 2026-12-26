import { useEffect, useState } from 'react';
import type { ManifestDetail } from '../../manifest/types';
import { getManifest } from '../../manifest/manifestApi';
import { formatKg, formatShare } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';

interface AllocationDetailProps {
  manifestIds: number[];
  truckNetKg: number | null;
}

// 비례 배분 내역. 수신 현황 응답에는 나눠진 양이 없어서 펼쳤을 때 인계서 상세를 읽는다.
export function AllocationDetail({ manifestIds, truckNetKg }: AllocationDetailProps) {
  const [rows, setRows] = useState<ManifestDetail[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const ids = manifestIds.join(','); // 새로 고침마다 배열이 새로 와도 다시 읽지 않는다

  useEffect(() => {
    let stale = false;
    Promise.all(ids.split(',').map((id) => getManifest(Number(id))))
      .then((r) => !stale && setRows(r))
      .catch((e) => !stale && setError(e));
    return () => {
      stale = true;
    };
  }, [ids]);

  if (error) return <ErrorNotice error={error} />;
  if (!rows) return <p className="text-xs text-gray-500 px-3 py-2">배분 내역을 불러오는 중입니다.</p>;

  return (
    // sticky·max-w: 좁은 화면에서 표를 옆으로 밀지 않아도 내역이 보이게 한다
    <div
      data-testid="allocation-detail"
      className="sticky left-0 w-fit max-w-[80vw] rounded-xl bg-indigo-50 border border-indigo-200 px-4 py-3 text-sm text-indigo-900"
    >
      <p className="font-bold">트럭 전체 순중량 {formatKg(truckNetKg)}을 신고량 비율로 나눴습니다</p>
      <ul className="mt-2 space-y-1 tabular-nums">
        {rows.map((m) => (
          <li key={m.id} className="flex flex-wrap gap-x-4">
            <span className="font-semibold">인계서 #{m.id}</span>
            <span>{m.emitter.name}</span>
            <span>신고 {formatKg(m.declaredKg)}</span>
            <span className="font-bold">
              → {formatKg(m.weighing?.netKg)}
              {m.weighing && truckNetKg ? ` (${formatShare(m.weighing.netKg, truckNetKg)})` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
