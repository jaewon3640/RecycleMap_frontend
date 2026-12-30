import { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { formatDateTime } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { Card, Empty, FIELD, Field, PeriodSelect, SECONDARY, Spinner } from '../../settlement/components/shared';
import { currentPeriod, formatPeriod, shiftPeriod } from '../../settlement/labels';
import { getSpcChart, getSpcSummary } from '../discrepancyApi';
import type { SpcChartData, SpcSummaryRow } from '../types';
import { BASELINE_N, describeDiscrepancyError, formatRate } from '../labels';
import { LINK, MethodBadge, Stat } from './shared';
import { ControlChart } from './ControlChart';
import type { ScreenProps } from './DiscrepancyHome';

// SPC (ADMIN): 배출사 요약 표에서 고르면 그 배출사의 관리도를 연다
export function SpcScreen({ selection, onSelectionChange, onOpenManifest }: ScreenProps) {
  const period = selection.period!;
  const generatorId = selection.spcGeneratorId;
  const [rows, setRows] = useState<SpcSummaryRow[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    setRows(null);
    setError(null);
    getSpcSummary(period)
      .then((r) => !stale && setRows(r))
      .catch((err) => !stale && setError(err));
    return () => {
      stale = true;
    };
  }, [period, attempt]);

  const count = (n: number) => (n === 0 ? <span className="text-gray-400">0</span> : <span className="font-bold">{n}</span>);

  return (
    <>
      <Card title="배출사별 요약">
        <Field label="요약 기간">
          <PeriodSelect value={period} onChange={(p) => onSelectionChange({ period: p, page: 0 })} />
        </Field>
        <ErrorNotice error={error} describe={describeDiscrepancyError} />
        {Boolean(error) && (
          <button onClick={() => setAttempt((n) => n + 1)} className={SECONDARY}>
            다시 불러오기
          </button>
        )}
        {!rows && !error && <Spinner />}
        {rows && rows.length === 0 && <Empty>이 기간에 계근한 인계서가 없습니다.</Empty>}
        {rows && rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right" data-testid="spc-summary">
              <thead>
                <tr className="text-xs text-gray-500 border-b border-gray-100 whitespace-nowrap">
                  <th className="text-left font-medium py-2 pr-3">배출사</th>
                  <th className="font-medium py-2 px-3">계근</th>
                  <th className="font-medium py-2 px-3">허용오차 초과</th>
                  <th className="font-medium py-2 px-3">확인할 신호: 관리한계 이탈</th>
                  <th className="font-medium py-2 px-3">확인할 신호: 연속 쏠림</th>
                  <th className="font-medium py-2 pl-3">관리한계 기준</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.generatorId} className={`border-b border-gray-50 ${r.generatorId === generatorId ? 'bg-green-50' : ''}`}>
                    <th className="text-left font-semibold py-2 pr-3">
                      <button
                        onClick={() => onSelectionChange({ spcGeneratorId: r.generatorId })}
                        aria-pressed={r.generatorId === generatorId}
                        className={LINK}
                      >
                        {r.name}
                      </button>
                    </th>
                    <td className="px-3 tabular-nums">{r.points}</td>
                    <td className="px-3 tabular-nums">{count(r.fixedCount)}</td>
                    <td className="px-3 tabular-nums">{count(r.rule1Count)}</td>
                    <td className="px-3 tabular-nums">{count(r.rule2Count)}</td>
                    <td className="pl-3 tabular-nums whitespace-nowrap">
                      {r.baselineReady ? (
                        <span className="text-gray-500">있음</span>
                      ) : (
                        <span className="font-semibold text-amber-800">
                          기준 건수 부족({r.baselineCount}/{BASELINE_N})
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-gray-500 break-keep">
          건수는 계근 대사가 저장한 불일치 수입니다. 이 기간의 대사를 실행하기 전이면 0입니다. 확인할 신호는 평소와 다르다는 뜻이고 오류로 확정된
          것은 아닙니다. 배출사 이름을 누르면 아래에 관리도가 열립니다.
        </p>
      </Card>
      {generatorId !== undefined && (
        <ChartPanel
          key={generatorId}
          generatorId={generatorId}
          name={rows?.find((r) => r.generatorId === generatorId)?.name}
          onOpenManifest={onOpenManifest}
        />
      )}
    </>
  );
}

const RANGES = [6, 12, 24]; // 최대 24개월(W5 §2c)

function ChartPanel({ generatorId, name, onOpenManifest }: { generatorId: number; name?: string; onOpenManifest: (id: number) => void }) {
  const [months, setMonths] = useState(12);
  const [data, setData] = useState<SpcChartData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  // 요약 기간을 바꿔 이 배출사가 표에서 빠져도 제목의 이름은 남긴다
  const [title, setTitle] = useState(name);
  useEffect(() => {
    if (name) setTitle(name);
  }, [name]);
  const box = useRef<HTMLDivElement>(null);
  const to = currentPeriod();
  const from = shiftPeriod(to, 1 - months);

  useEffect(() => {
    let stale = false;
    setData(null);
    setError(null);
    getSpcChart(generatorId, from, to)
      .then((d) => !stale && setData(d))
      .catch((err) => !stale && setError(err));
    return () => {
      stale = true;
    };
  }, [generatorId, from, to, attempt]);

  // 표가 길면 관리도가 화면 아래에 열린다.
  // 중괄호를 뺄 수 없다: 새 Chrome의 scrollIntoView는 Promise를 돌려주고, React는 그것을 정리 함수로 부르다 멈춘다
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, []);

  const base = data?.baseline ?? null;
  const flagged = data?.points.filter((p) => p.rule1 || p.rule2).reverse() ?? [];

  return (
    <div ref={box} className="scroll-mt-32" data-testid="spc-chart">
      <Card
        title={`${title ?? `배출사 #${generatorId}`} 관리도`}
        action={
          <label className="text-sm text-gray-600 flex items-center gap-2">
            조회 기간
            <select value={months} onChange={(e) => setMonths(Number(e.target.value))} className={FIELD}>
              {RANGES.map((m) => (
                <option key={m} value={m}>
                  최근 {m}개월
                </option>
              ))}
            </select>
          </label>
        }
      >
        <ErrorNotice error={error} describe={describeDiscrepancyError} />
        {Boolean(error) && (
          <button onClick={() => setAttempt((n) => n + 1)} className={SECONDARY}>
            다시 불러오기
          </button>
        )}
        {!data && !error && <Spinner />}
        {data && !base && (
          <div role="status" className="rounded-xl bg-amber-50 border-2 border-amber-200 p-4 text-sm text-amber-900 flex gap-3">
            <Info className="w-5 h-5 flex-shrink-0" />
            <div>
              <p className="font-bold">기준 건수 부족</p>
              <p className="mt-0.5 break-keep">
                관리한계를 정할 만큼 계근 기록이 모이지 않았습니다. 그때까지는 허용오차로만 불일치를 찾습니다. 아래에는 오차율만 표시합니다.
              </p>
            </div>
          </div>
        )}
        {data && data.points.length === 0 && (
          <Empty>
            {formatPeriod(from)}부터 {formatPeriod(to)}까지 계근한 인계서가 없습니다.
          </Empty>
        )}
        {data && data.points.length > 0 && (
          <>
            {base && (
              <dl className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-sm" data-testid="baseline">
                <Stat label="평균 (CL)">{formatRate(base.centerLine)}</Stat>
                <Stat label="상한 (UCL)">{formatRate(base.ucl)}</Stat>
                <Stat label="하한 (LCL)">{formatRate(base.lcl)}</Stat>
                <Stat label="표준편차 (σ)">{(base.sigma * 100).toFixed(2)}%</Stat>
                <Stat label="기준 건수">{base.n}건</Stat>
              </dl>
            )}
            <ControlChart data={data} />
            {base &&
              (flagged.length === 0 ? (
                <p className="text-sm text-gray-600">이 기간에 확인할 신호가 없습니다.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-testid="flagged-table">
                    <caption className="text-left font-bold text-gray-900 pb-2">확인할 신호 {flagged.length}건 (최신순)</caption>
                    <thead>
                      <tr className="text-xs text-gray-500 border-b border-gray-100 text-left whitespace-nowrap">
                        <th className="font-medium py-2 pr-3">인계서</th>
                        <th className="font-medium py-2 px-3">계근 시각</th>
                        <th className="font-medium py-2 px-3 text-right">오차율</th>
                        <th className="font-medium py-2 pl-3">신호</th>
                      </tr>
                    </thead>
                    <tbody>
                      {flagged.map((p) => (
                        <tr key={p.manifestId} className="border-b border-gray-50 whitespace-nowrap">
                          <td className="py-2 pr-3">
                            <button onClick={() => onOpenManifest(p.manifestId)} className={LINK}>
                              #{p.manifestId}
                            </button>
                          </td>
                          <td className="px-3 text-gray-600">{formatDateTime(p.measuredAt)}</td>
                          <td className="px-3 text-right tabular-nums font-semibold">{formatRate(p.errorRate)}</td>
                          <td className="pl-3 space-x-1">
                            {p.rule1 && <MethodBadge method="SPC_RULE1" />}
                            {p.rule2 && <MethodBadge method="SPC_RULE2" />}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
          </>
        )}
      </Card>
    </div>
  );
}
