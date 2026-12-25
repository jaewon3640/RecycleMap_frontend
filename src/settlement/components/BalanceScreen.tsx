import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { COMPANY_ROLE_LABEL, formatDateTime } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { listBalanceHistory, listBalances } from '../settlementApi';
import type { BalanceHistoryPoint, CompanyBalance } from '../types';
import {
  PLUS_COLOR,
  SOURCE_LABEL,
  balanceMeaning,
  currentPeriod,
  describeSettlementError,
  formatAxisWon,
  formatPeriod,
  formatSigned,
  shiftPeriod,
} from '../labels';
import { Amount, Card, Empty, SECONDARY, SIGN_HINT, Spinner } from './shared';

const TREND_MONTHS = 12;

interface TrendPoint {
  period: string;
  change: number | null; // 앞 달 값을 모르면 null
  closingBalance: number;
}

// from은 첫 달의 변화를 구하는 기준으로만 쓰고 그리지 않는다.
// 앞쪽의 0원인 달도 그린다: 거래가 없던 달인지, 모두 정산해 0원이 된 달인지 응답만으로는 알 수 없다.
// 서버가 모든 달을 채워 준다(§2c). 그래도 빠진 달이 있으면 앞 달 잔액이 이어진 것으로 본다.
function buildTrend(history: BalanceHistoryPoint[], from: string, to: string): TrendPoint[] {
  const byPeriod = new Map(history.map((h) => [h.period, h.closingBalance]));
  const points: TrendPoint[] = [];
  let prev: number | null = null;
  for (let p = from; p <= to; p = shiftPeriod(p, 1)) {
    const closingBalance: number | null = byPeriod.get(p) ?? prev;
    if (closingBalance === null) continue;
    if (p > from) points.push({ period: p, change: prev === null ? null : closingBalance - prev, closingBalance });
    prev = closingBalance;
  }
  return points;
}

interface BalanceScreenProps {
  isAdmin: boolean;
  companyId?: number;
  onCompanyChange: (id: number) => void;
}

// 잔액: ADMIN은 회사 목록에서 골라 추이를 보고, 다른 역할은 자기 회사만 본다
export function BalanceScreen({ isAdmin, companyId, onCompanyChange }: BalanceScreenProps) {
  const [balances, setBalances] = useState<CompanyBalance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setBalances(await listBalances());
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selected = balances.find((b) => b.company.id === companyId) ?? balances[0] ?? null;

  if (loading && balances.length === 0) return <Spinner />;
  return (
    <>
      <ErrorNotice error={error} describe={describeSettlementError} />
      {!error && !selected && (
        <Card>
          <Empty>아직 정산된 내역이 없습니다.</Empty>
        </Card>
      )}
      {selected && (
        <>
          <Card
            title={`${selected.company.name} 현재 잔액`}
            action={
              <button onClick={load} disabled={loading} className={SECONDARY}>
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                다시 불러오기
              </button>
            }
          >
            <p className="text-3xl font-bold" data-testid="current-balance">
              <Amount value={selected.balance} />
              <span className="ml-2 text-sm font-semibold text-gray-600">{balanceMeaning(selected.balance)}</span>
            </p>
            <p className="text-xs text-gray-500">
              계산 방식: {SOURCE_LABEL[selected.source] ?? selected.source} · 기준 {formatDateTime(selected.asOf)}
            </p>
          </Card>
          <BalanceTrend target={selected} isAdmin={isAdmin} />
          {isAdmin && (
            <Card title="회사별 잔액">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-gray-500 border-b border-gray-100 text-left whitespace-nowrap">
                      <th className="font-medium py-2 pr-3">회사</th>
                      <th className="font-medium py-2 pr-3 text-right">잔액</th>
                      <th className="font-medium py-2 pr-3">뜻</th>
                      <th className="font-medium py-2">계산 방식</th>
                    </tr>
                  </thead>
                  <tbody>
                    {balances.map((b) => (
                      <tr
                        key={b.company.id}
                        className={`border-b border-gray-50 whitespace-nowrap ${b === selected ? 'bg-green-50' : ''}`}
                      >
                        <td className="py-2 pr-3 font-semibold">
                          <button
                            onClick={() => {
                              onCompanyChange(b.company.id);
                              window.scrollTo({ top: 0 }); // 추이가 표 위에 있어 화면 밖일 수 있다
                            }}
                            aria-pressed={b === selected}
                            className="underline decoration-gray-300 hover:decoration-gray-900"
                          >
                            {b.company.name}
                          </button>{' '}
                          <span className="text-xs font-normal text-gray-500">{COMPANY_ROLE_LABEL[b.company.role]}</span>
                        </td>
                        <td className="py-2 pr-3 text-right font-bold">
                          <Amount value={b.balance} />
                        </td>
                        <td className="py-2 pr-3 text-gray-600">{balanceMeaning(b.balance)}</td>
                        <td className="py-2 text-gray-600">{SOURCE_LABEL[b.source] ?? b.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-gray-500">{SIGN_HINT} 회사 이름을 누르면 위에 월별 추이가 나옵니다.</p>
            </Card>
          )}
        </>
      )}
    </>
  );
}

function BalanceTrend({ target, isAdmin }: { target: CompanyBalance; isAdmin: boolean }) {
  const [points, setPoints] = useState<TrendPoint[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const requestSeq = useRef(0);
  const companyId = isAdmin ? target.company.id : undefined;

  useEffect(() => {
    const seq = ++requestSeq.current;
    const to = currentPeriod();
    const from = shiftPeriod(to, -TREND_MONTHS);
    setPoints(null);
    setError(null);
    listBalanceHistory({ companyId, from, to })
      .then((history) => {
        if (seq === requestSeq.current) setPoints(buildTrend(history, from, to));
      })
      .catch((err) => {
        if (seq === requestSeq.current) setError(err);
      });
    return () => {
      requestSeq.current++; // 회사를 바꾸거나 화면을 떠나면 늦게 온 응답을 버린다
    };
  }, [companyId, target]); // target은 다시 불러올 때마다 새 객체라 추이도 함께 새로 받는다

  return (
    <Card title={`${target.company.name} 월별 잔액 추이`}>
      <ErrorNotice error={error} describe={describeSettlementError} />
      {!points && !error && <Spinner />}
      {points?.length === 0 && <Empty>최근 {TREND_MONTHS}개월의 잔액 기록이 없습니다.</Empty>}
      {points && points.length > 0 && (
        <>
          <div className="h-64" role="img" aria-label="월별 잔액 선그래프. 같은 값이 아래 표에 있습니다.">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} margin={{ top: 8, right: 24, bottom: 4, left: 8 }}>
                <CartesianGrid vertical={false} stroke="#eeeeee" />
                <XAxis dataKey="period" tick={{ fontSize: 12, fill: '#666666' }} stroke="#d4d4d4" padding={{ left: 16, right: 16 }} />
                <YAxis tickFormatter={formatAxisWon} width={64} tick={{ fontSize: 12, fill: '#666666' }} axisLine={false} tickLine={false} />
                <Tooltip
                  labelFormatter={(p: string) => formatPeriod(p)}
                  formatter={(v: number) => [formatSigned(v), '누적 잔액']}
                  itemStyle={{ color: '#191919' }}
                />
                <ReferenceLine y={0} stroke="#999999" />
                <Line
                  dataKey="closingBalance"
                  stroke={PLUS_COLOR}
                  strokeWidth={2}
                  dot={{ r: 4, fill: PLUS_COLOR, stroke: '#ffffff', strokeWidth: 2 }}
                  activeDot={{ r: 6 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full max-w-xl text-sm text-right" data-testid="trend-table">
              <thead>
                <tr className="text-xs text-gray-500 border-b border-gray-100">
                  <th className="text-left font-medium py-1.5">기간</th>
                  <th className="font-medium py-1.5">그 달 변화</th>
                  <th className="font-medium py-1.5">누적 잔액</th>
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.period} className="border-b border-gray-50">
                    <th className="text-left font-normal py-1.5">{formatPeriod(p.period)}</th>
                    <td>
                      {p.change === null ? '-' : <Amount value={p.change} />}
                    </td>
                    <td className="font-bold">
                      <Amount value={p.closingBalance} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="text-xs text-gray-500">
        최근 {TREND_MONTHS}개월의 월말 누적 잔액입니다. 지급·입금도 그 돈이 속한 정산 기간에 더했습니다. 실제로 보낸 날짜 기준이 아닙니다.
      </p>
    </Card>
  );
}
