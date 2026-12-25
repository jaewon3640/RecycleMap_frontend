import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { COMPANY_ROLE_LABEL, formatDateTime } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { listBalances, listLedger } from '../settlementApi';
import type { CompanyBalance, LedgerEntry } from '../types';
import {
  PLUS_COLOR,
  SOURCE_LABEL,
  balanceMeaning,
  currentPeriod,
  describeSettlementError,
  formatAxisWon,
  formatPeriod,
  formatSigned,
  kstDate,
  shiftPeriod,
} from '../labels';
import { Amount, Card, Empty, SECONDARY, SIGN_HINT, Spinner } from './shared';

const TREND_PAGE_SIZE = 100;
const TREND_MAX_PAGES = 10;

export interface TrendPoint {
  period: string;
  change: number;
  balance: number;
}

// 월별 잔액 API가 없어서 원장으로 만든다. 현재 잔액에서 뒤 기간의 합을 빼며 거꾸로 가므로,
// 원장이 길어 오래된 쪽을 다 받지 못해도(truncated) 최근 값은 맞다. 못 받은 달까지는 그리지 않는다.
export function buildTrend(entries: LedgerEntry[], balance: number, truncated: boolean): TrendPoint[] {
  if (entries.length === 0) return [];
  const changes = new Map<string, number>();
  entries.forEach((l) => changes.set(l.period, (changes.get(l.period) ?? 0) + l.amount));
  const periods = [...changes.keys()].sort();
  const oldest = entries.reduce((a, b) => (a.id < b.id ? a : b));
  const first = truncated ? shiftPeriod(kstDate(oldest.createdAt).slice(0, 7), 1) : periods[0];
  const newest = periods[periods.length - 1];
  const points: TrendPoint[] = [];
  let running = balance;
  for (let p = newest > currentPeriod() ? newest : currentPeriod(); p >= first; p = shiftPeriod(p, -1)) {
    const change = changes.get(p) ?? 0;
    points.unshift({ period: p, change, balance: running });
    running -= change;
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
  const [ledger, setLedger] = useState<{ entries: LedgerEntry[]; truncated: boolean } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const requestSeq = useRef(0);
  const companyId = isAdmin ? target.company.id : undefined;

  useEffect(() => {
    const seq = ++requestSeq.current;
    setLedger(null);
    setError(null);
    (async () => {
      const entries: LedgerEntry[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < TREND_MAX_PAGES; i++) {
        const page = await listLedger({ companyId, cursor, size: TREND_PAGE_SIZE });
        if (seq !== requestSeq.current) return;
        entries.push(...page.items);
        cursor = page.nextCursor;
        if (!cursor) break;
      }
      setLedger({ entries, truncated: cursor !== null });
    })().catch((err) => {
      if (seq === requestSeq.current) setError(err);
    });
    return () => {
      requestSeq.current++; // 회사를 바꾸거나 화면을 떠나면 늦게 온 응답을 버린다
    };
  }, [companyId, target]);

  const points = useMemo(
    () => (ledger ? buildTrend(ledger.entries, target.balance, ledger.truncated) : []),
    [ledger, target.balance],
  );

  return (
    <Card title={`${target.company.name} 월별 잔액 추이`}>
      <ErrorNotice error={error} describe={describeSettlementError} />
      {!ledger && !error && <Spinner />}
      {ledger && points.length === 0 && <Empty>그릴 원장이 없습니다.</Empty>}
      {points.length > 0 && (
        <>
          <div className="h-64" role="img" aria-label="월별 잔액 선그래프. 같은 값이 아래 표에 있습니다.">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} margin={{ top: 8, right: 24, bottom: 4, left: 8 }}>
                <CartesianGrid vertical={false} stroke="#eeeeee" />
                <XAxis dataKey="period" tick={{ fontSize: 12, fill: '#666666' }} stroke="#d4d4d4" padding={{ left: 16, right: 16 }} />
                <YAxis tickFormatter={formatAxisWon} width={64} tick={{ fontSize: 12, fill: '#666666' }} axisLine={false} tickLine={false} />
                <Tooltip
                  labelFormatter={(p: string) => formatPeriod(p)}
                  formatter={(v: number) => [formatSigned(v), '잔액']}
                  itemStyle={{ color: '#191919' }}
                />
                <ReferenceLine y={0} stroke="#999999" />
                <Line
                  dataKey="balance"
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
                      <Amount value={p.change} />
                    </td>
                    <td className="font-bold">
                      <Amount value={p.balance} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p className="text-xs text-gray-500">
        지급·입금도 그 돈이 속한 정산 기간에 더했습니다. 실제로 보낸 날짜 기준이 아닙니다.
        {ledger?.truncated && ' 원장이 많아 최근 기간만 그렸습니다.'}
      </p>
    </Card>
  );
}
