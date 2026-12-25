import { useEffect, useState } from 'react';
import { CheckCircle2, Scale } from 'lucide-react';
import { USE_MOCK } from '../../manifest/manifestApi';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { listBalances, reconcile } from '../settlementApi';
import { settlementMock } from '../mock/settlementMock';
import type { ReconcileResult } from '../types';
import { describeSettlementError } from '../labels';
import { Amount, Card, MOCK_TOOL, PRIMARY } from './shared';

// 대사 (ADMIN): 원장 합계와 잔액 스냅샷을 비교하고, 다르면 서버가 원장 기준으로 고친다
export function ReconcileScreen() {
  const [names, setNames] = useState<Map<number, string>>(new Map());
  const [result, setResult] = useState<ReconcileResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    // 응답에는 회사 id만 있다. 이름을 못 받으면 id로 보여 준다.
    listBalances()
      .then((bs) => setNames(new Map(bs.map((b) => [b.company.id, b.company.name]))))
      .catch(() => {});
  }, []);

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await reconcile());
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card title="원장과 잔액 스냅샷 대사">
        <p className="text-sm text-gray-600">
          회사마다 원장 합계와 저장된 잔액을 비교합니다. 다르면 원장을 기준으로 잔액을 고칩니다. 원장은 바뀌지 않습니다.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={run} disabled={busy} className={PRIMARY}>
            <Scale className="w-4 h-4" />
            {busy ? '대사 중...' : '대사 실행'}
          </button>
          {USE_MOCK && (
            <button onClick={() => settlementMock.simulateMismatch()} className={MOCK_TOOL}>
              목: 스냅샷 두 곳 어긋나게 하기
            </button>
          )}
        </div>
      </Card>
      <ErrorNotice error={error} describe={describeSettlementError} />
      {result && result.mismatches.length === 0 && (
        <div role="status" className="rounded-xl bg-green-50 border-2 border-green-200 p-4 text-sm text-green-900 flex gap-3">
          <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
          <p className="font-bold">회사 {result.checked}곳을 확인했고 모두 일치합니다.</p>
        </div>
      )}
      {result && result.mismatches.length > 0 && (
        <Card title={`불일치 ${result.mismatches.length}건 (확인한 회사 ${result.checked}곳)`}>
          <div className="overflow-x-auto" role="status">
            <table className="w-full text-sm text-right" data-testid="mismatch-table">
              <thead>
                <tr className="text-xs text-gray-500 border-b border-gray-100 whitespace-nowrap">
                  <th className="text-left font-medium py-2 pr-3">회사</th>
                  <th className="font-medium py-2 px-3">원장 합계</th>
                  <th className="font-medium py-2 px-3">스냅샷</th>
                  <th className="font-medium py-2 px-3">차이</th>
                  <th className="font-medium py-2 pl-3">결과</th>
                </tr>
              </thead>
              <tbody>
                {result.mismatches.map((m) => (
                  <tr key={m.companyId} className="border-b border-gray-50 whitespace-nowrap">
                    <th className="text-left font-semibold py-2 pr-3">{names.get(m.companyId) ?? `회사 #${m.companyId}`}</th>
                    <td className="px-3">
                      <Amount value={m.ledgerSum} />
                    </td>
                    <td className="px-3">
                      <Amount value={m.snapshot} />
                    </td>
                    <td className="px-3 tabular-nums">{Math.abs(m.snapshot - m.ledgerSum).toLocaleString('ko-KR')}원</td>
                    <td className={`pl-3 font-semibold ${m.fixed ? 'text-green-700' : 'text-red-700'}`}>
                      {m.fixed ? '고침' : '고치지 못함'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
