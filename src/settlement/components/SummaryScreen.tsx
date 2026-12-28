import { useCallback, useEffect, useRef, useState } from 'react';
import { Play, RefreshCw } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { USE_MOCK } from '../../manifest/manifestApi';
import { COMPANY_ROLE_LABEL, formatDateTime, formatKg } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { getSummary, listRuns, runSettlement } from '../settlementApi';
import { settlementMock } from '../mock/settlementMock';
import type { RunResult, SettlementRun, SettlementSummary, SummaryRow } from '../types';
import {
  MINUS_COLOR,
  PLUS_COLOR,
  RUN_STATUS_LABEL,
  SKIP_REASON_LABEL,
  describeRunError,
  describeSettlementError,
  formatAxisWon,
  formatPeriod,
  formatSigned,
} from '../labels';
import { Amount, Card, Empty, Field, MOCK_TOOL, PRIMARY, PeriodSelect, SECONDARY, SIGN_HINT, Spinner } from './shared';

interface SummaryScreenProps {
  period: string;
  onPeriodChange: (period: string) => void;
  onOpenManifest: (id: number) => void;
  onOpenLedger: (companyId: number) => void;
}

// 정산 요약 (ADMIN): 기간별 잡 실행과 회사별 합계
export function SummaryScreen({ period, onPeriodChange, onOpenManifest, onOpenLedger }: SummaryScreenProps) {
  const [summary, setSummary] = useState<SettlementSummary | null>(null);
  const [runs, setRuns] = useState<SettlementRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<unknown>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const requestSeq = useRef(0); // 기간을 빠르게 바꿀 때 늦게 온 응답 무시

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const [s, r] = await Promise.all([getSummary(period), listRuns()]);
      if (seq !== requestSeq.current) return;
      setSummary(s);
      setRuns(r);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setSummary(null);
      setLoadError(err);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    setResult(null);
    setRunError(null);
    load();
  }, [load]);

  const run = async () => {
    setRunning(true);
    setRunError(null);
    setResult(null);
    try {
      setResult(await runSettlement(period));
      await load();
    } catch (err) {
      setRunError(err);
      await load(); // 실패도 실행 기록(FAILED)에 남고, 일부는 이미 원장에 들어갔을 수 있다
    } finally {
      setRunning(false);
    }
  };

  const reload = () => {
    setRunError(null);
    load();
  };

  const current = runs.find((r) => r.period === period) ?? null;

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          {/* 실행 중에 기간을 바꾸면 결과가 다른 달 화면에 붙으므로 막는다 */}
          <fieldset disabled={running}>
            <Field label="정산 기간">
              <PeriodSelect value={period} onChange={onPeriodChange} />
            </Field>
          </fieldset>
          <button onClick={run} disabled={running || loading} className={PRIMARY}>
            <Play className="w-4 h-4" />
            {running ? '정산 중...' : current ? '정산 다시 실행' : '정산 실행'}
          </button>
          <button onClick={reload} disabled={running || loading} className={SECONDARY}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            다시 불러오기
          </button>
          {USE_MOCK && (
            <button onClick={() => settlementMock.simulateRunning(period)} className={MOCK_TOOL}>
              목: 다른 관리자가 실행 중 흉내 (8초)
            </button>
          )}
          {USE_MOCK && (
            <button onClick={() => settlementMock.simulateRunFailure()} className={MOCK_TOOL}>
              목: 다음 정산 실패 흉내
            </button>
          )}
        </div>
        <p className="text-xs text-gray-500" data-testid="run-status">
          {current
            ? `${formatPeriod(period)} 정산: ${RUN_STATUS_LABEL[current.status]} · 인계서 ${current.manifestCount}건 · 시작 ${formatDateTime(current.startedAt)}`
            : `${formatPeriod(period)} 정산은 아직 실행하지 않았습니다.`}{' '}
          다시 실행해도 같은 인계서가 두 번 청구되지 않습니다.
        </p>
      </Card>

      <ErrorNotice error={runError} describe={describeRunError} onReload={reload} reloadLabel="다시 불러오기" />
      <ErrorNotice error={loadError} describe={describeSettlementError} />

      {result && (
        <div role="status" className="rounded-xl bg-green-50 border-2 border-green-200 p-4 text-sm text-green-900 space-y-2">
          <p className="font-bold">
            {formatPeriod(result.period)} 정산 {RUN_STATUS_LABEL[result.status]} · 인계서 {result.manifestCount}건 · 원장{' '}
            {result.ledgerCount}행 · {result.elapsedMs.toLocaleString()}ms
            {result.rerun && ' · 다시 실행한 결과'}
          </p>
          {result.skipped.length > 0 && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-amber-900">
              <p className="font-bold">정산에서 빠진 인계서 {result.skipped.length}건</p>
              <ul className="mt-1 space-y-0.5">
                {result.skipped.map((s) => (
                  <li key={s.manifestId}>
                    <button onClick={() => onOpenManifest(s.manifestId)} className="underline">
                      인계서 #{s.manifestId}
                    </button>{' '}
                    — {SKIP_REASON_LABEL[s.reason] ?? s.reason}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs">단가 메뉴에서 단가를 추가한 뒤 다시 실행하면 들어갑니다.</p>
            </div>
          )}
        </div>
      )}

      {loading && !summary ? (
        <Spinner />
      ) : (
        summary && (
          <>
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Stat label="청구 합계 (배출 회사)" value={summary.totals.charge} />
              <Stat label="지급 예정 합계 (운반·처리 회사)" value={summary.totals.payable} />
              <Stat label="플랫폼 마진" value={summary.totals.platformMargin} plain />
            </dl>
            <Card title="회사별 청구 · 지급 예정">
              {summary.rows.length === 0 ? <Empty>이 기간의 원장이 없습니다. 정산을 실행하세요.</Empty> : <SummaryChart rows={summary.rows} />}
            </Card>
            {summary.rows.length > 0 && (
              <Card title="회사별 요약">
                <SummaryTable rows={summary.rows} onOpenLedger={onOpenLedger} />
              </Card>
            )}
          </>
        )
      )}
    </>
  );
}

function Stat({ label, value, plain = false }: { label: string; value: number; plain?: boolean }) {
  return (
    <div className="rounded-2xl bg-white border border-gray-100 shadow-sm p-4">
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="text-xl font-bold mt-1">
        {plain ? <span className="text-gray-900 tabular-nums">{formatSigned(value)}</span> : <Amount value={value} />}
      </dd>
    </div>
  );
}

// 0을 기준으로 청구는 오른쪽, 지급 예정은 왼쪽. 금액이 큰 회사부터 보여 준다.
function SummaryChart({ rows }: { rows: SummaryRow[] }) {
  const data = rows
    .filter((r) => r.charge !== 0 || r.payable !== 0)
    .map((r) => ({ name: r.company.name, charge: r.charge, payable: r.payable }))
    .sort((a, b) => b.charge + b.payable - (a.charge + a.payable));
  if (data.length === 0) return <Empty>이 기간에는 청구·지급 예정이 없습니다. 아직 정산하지 않았다면 정산을 실행하세요.</Empty>;
  return (
    <div style={{ height: data.length * 34 + 80 }} role="img" aria-label="회사별 청구와 지급 예정 막대그래프. 같은 값이 아래 표에 있습니다.">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" stackOffset="sign" margin={{ top: 4, right: 16, bottom: 4, left: 8 }}>
          <CartesianGrid horizontal={false} stroke="#eeeeee" />
          <XAxis type="number" tickFormatter={formatAxisWon} tick={{ fontSize: 12, fill: '#666666' }} stroke="#d4d4d4" />
          <YAxis type="category" dataKey="name" width={84} tick={{ fontSize: 12, fill: '#191919' }} tickLine={false} axisLine={false} interval={0} />
          <Tooltip cursor={{ fill: '#f5f5f5' }} formatter={(v: number, name: string) => [formatSigned(v), name]} itemStyle={{ color: '#191919' }} />
          <Legend verticalAlign="top" align="left" height={28} formatter={(v: string) => <span className="text-xs text-gray-700">{v}</span>} />
          <ReferenceLine x={0} stroke="#999999" />
          <Bar dataKey="charge" name="청구 (낼 돈)" stackId="a" fill={PLUS_COLOR} barSize={16} radius={[0, 4, 4, 0]} isAnimationActive={false} />
          <Bar dataKey="payable" name="지급 예정 (줄 돈)" stackId="a" fill={MINUS_COLOR} barSize={16} radius={[0, 4, 4, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function SummaryTable({ rows, onOpenLedger }: { rows: SummaryRow[]; onOpenLedger: (companyId: number) => void }) {
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-right">
          <thead>
            <tr className="text-xs text-gray-500 border-b border-gray-100 whitespace-nowrap">
              <th className="text-left font-medium py-2 pr-3">회사</th>
              <th className="font-medium py-2 px-3">처리량</th>
              <th className="font-medium py-2 px-3">청구</th>
              <th className="font-medium py-2 px-3">지급 예정</th>
              <th className="font-medium py-2 px-3">지급</th>
              <th className="font-medium py-2 px-3">입금</th>
              <th className="font-medium py-2 px-3">조정</th>
              <th className="font-medium py-2 px-3">이 달 합계</th>
              <th className="font-medium py-2 pl-3">누적 잔액</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.company.id} className="border-b border-gray-50">
                <th className="text-left font-semibold py-2 pr-3 whitespace-nowrap">
                  <button onClick={() => onOpenLedger(r.company.id)} className="underline decoration-gray-300 hover:decoration-gray-900">
                    {r.company.name}
                  </button>{' '}
                  <span className="text-xs font-normal text-gray-500">{COMPANY_ROLE_LABEL[r.company.role]}</span>
                </th>
                <td className="px-3 tabular-nums whitespace-nowrap">{formatKg(r.netKg)}</td>
                {[r.charge, r.payable, r.paid, r.received, r.adjust].map((v, i) => (
                  <td key={i} className="px-3">
                    {v === 0 ? <span className="text-gray-400">-</span> : <Amount value={v} />}
                  </td>
                ))}
                <td className="px-3">
                  <Amount value={r.balance} />
                </td>
                <td className="pl-3 font-bold">
                  <Amount value={r.closingBalance} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500">
        이 달 합계는 이 기간의 원장만 더한 값이고, 누적 잔액은 지난 기간에서 넘어온 금액까지 더한 값입니다. 이 기간의 원장이
        없어도 누적 잔액이 남은 회사는 함께 나옵니다. {SIGN_HINT} 회사 이름을 누르면 이 기간의 원장을 봅니다.
      </p>
    </>
  );
}
