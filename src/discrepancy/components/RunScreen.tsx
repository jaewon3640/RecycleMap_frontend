import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Play, RefreshCw } from 'lucide-react';
import { USE_MOCK } from '../../manifest/manifestApi';
import { formatDateTime, formatKg } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { Card, Empty, Field, MOCK_TOOL, PRIMARY, PeriodSelect, SECONDARY, Spinner } from '../../settlement/components/shared';
import { formatPeriod } from '../../settlement/labels';
import { dismissDiscrepancy, listDiscrepancies, listDiscrepancyRuns, runDiscrepancy } from '../discrepancyApi';
import { discrepancyMock } from '../mock/discrepancyMock';
import type { Discrepancy, DiscrepancyRun, DiscrepancyRunResult } from '../types';
import {
  DISCREPANCY_STATUS_LABEL,
  DISCREPANCY_STATUS_STYLE,
  METHOD_LABEL,
  RUN_STATUS_LABEL,
  describeDiscrepancyError,
  describeRunError,
  describeSubmitError,
  formatRate,
} from '../labels';
import { Badge, DoneNotice, FilterSelect, LINK, MethodBadge, PAGE_SIZE, Pager, TextInput, usePagedList } from './shared';
import type { ScreenProps } from './DiscrepancyHome';

// 계근 대사 (ADMIN): 기간별 잡 실행, 불일치 목록, 종결
export function RunScreen({ selection, onSelectionChange, onOpenManifest, onChanged }: ScreenProps & { onChanged: () => void }) {
  const { method, status, page = 0 } = selection;
  const period = selection.period!;
  const [runs, setRuns] = useState<DiscrepancyRun[] | null>(null);
  const [runsError, setRunsError] = useState<unknown>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<unknown>(null);
  const [result, setResult] = useState<DiscrepancyRunResult | null>(null);
  const [dismissingId, setDismissingId] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const runsSeq = useRef(0); // 기간을 빠르게 바꿀 때 늦게 온 응답 무시

  const fetchPage = useCallback(
    (p: number) => listDiscrepancies({ period, method, status, page: p, size: PAGE_SIZE }),
    [period, method, status],
  );
  const list = usePagedList(fetchPage, page, (p) => onSelectionChange({ page: p }));

  const loadRuns = useCallback(async () => {
    const seq = ++runsSeq.current;
    setRunsError(null);
    try {
      const rows = await listDiscrepancyRuns(period);
      if (seq === runsSeq.current) setRuns([...rows].sort((a, b) => b.id - a.id));
    } catch (err) {
      if (seq === runsSeq.current) setRunsError(err);
    }
  }, [period]);

  useEffect(() => {
    setRuns(null);
    setResult(null);
    setRunError(null);
    loadRuns();
  }, [loadRuns]);

  // 필터나 쪽이 바뀌면 열어 둔 종결 폼은 닫는다
  useEffect(() => setDismissingId(null), [fetchPage, page]);

  const reload = () => {
    setRunError(null);
    loadRuns();
    list.load();
    onChanged();
  };

  const run = async () => {
    setRunning(true);
    setRunError(null);
    setResult(null);
    setDismissed(null);
    try {
      setResult(await runDiscrepancy(period));
    } catch (err) {
      setRunError(err);
    } finally {
      // 실패도 실행 기록(FAILED)에 남고, 일부 불일치는 이미 저장됐을 수 있다
      await Promise.all([loadRuns(), list.load()]);
      onChanged();
      setRunning(false);
    }
  };

  const latest = runs?.[0] ?? null;

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          {/* 실행 중에 기간을 바꾸면 결과가 다른 달 화면에 붙으므로 막는다 */}
          <fieldset disabled={running}>
            <Field label="대사 기간">
              <PeriodSelect value={period} onChange={(p) => onSelectionChange({ period: p, page: 0 })} />
            </Field>
          </fieldset>
          <button onClick={run} disabled={running} className={PRIMARY}>
            <Play className="w-4 h-4" />
            {running ? '대사 중...' : latest ? '대사 다시 실행' : '대사 실행'}
          </button>
          <button onClick={reload} disabled={running || list.loading} className={SECONDARY}>
            <RefreshCw className={`w-4 h-4 ${list.loading ? 'animate-spin' : ''}`} />
            다시 불러오기
          </button>
          {USE_MOCK && (
            <button onClick={() => discrepancyMock.simulateRunning(period)} className={MOCK_TOOL}>
              목: 다른 관리자가 실행 중 흉내 (8초)
            </button>
          )}
          {USE_MOCK && (
            <button onClick={() => discrepancyMock.simulateRunFailure()} className={MOCK_TOOL}>
              목: 다음 대사 실패 흉내
            </button>
          )}
        </div>
        <p className="text-xs text-gray-500" data-testid="run-status">
          {latest
            ? `${formatPeriod(period)} 대사: ${RUN_STATUS_LABEL[latest.status]} · 인계서 ${latest.manifestCount}건 · 불일치 ${latest.discrepancyCount}건 · 시작 ${formatDateTime(latest.startedAt)}`
            : runs && `${formatPeriod(period)} 대사는 아직 실행하지 않았습니다.`}{' '}
          계근한 달을 기준으로 합니다. 다시 실행하면 새로 걸린 것만 추가합니다.
        </p>
        {runs && runs.length > 1 && (
          <details className="text-xs text-gray-600">
            <summary className="cursor-pointer">이 기간의 실행 기록 {runs.length}건</summary>
            <ul className="mt-2 space-y-1" data-testid="run-history">
              {runs.map((r) => (
                <li key={r.id}>
                  {formatDateTime(r.startedAt)} · {RUN_STATUS_LABEL[r.status]} · 인계서 {r.manifestCount}건 · 불일치 {r.discrepancyCount}건 ·
                  허용오차 {(r.tolerance * 100).toFixed(1)}% · 기준 {r.baselineN}건
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>

      <ErrorNotice error={runError} describe={describeRunError} onReload={reload} reloadLabel="다시 불러오기" />
      <ErrorNotice error={runsError} describe={describeDiscrepancyError} />

      {result && (
        <DoneNotice>
          {formatPeriod(result.period)} 대사 {RUN_STATUS_LABEL[result.status]} · 인계서 {result.manifestCount}건 · 불일치{' '}
          {result.discrepancyCount}건{result.rerun && ' · 다시 실행한 결과'}
        </DoneNotice>
      )}
      {dismissed !== null && <DoneNotice>불일치 #{dismissed}을(를) 종결했습니다.</DoneNotice>}

      <Card title={list.data ? `불일치 ${list.data.totalElements}건` : '불일치'}>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="방식">
            <FilterSelect value={method} labels={METHOD_LABEL} onChange={(m) => onSelectionChange({ method: m, page: 0 })} />
          </Field>
          <Field label="상태">
            <FilterSelect
              value={status}
              labels={DISCREPANCY_STATUS_LABEL}
              onChange={(s) => onSelectionChange({ status: s, page: 0 })}
            />
          </Field>
        </div>
        <ErrorNotice error={list.error} describe={describeDiscrepancyError} onReload={list.load} reloadLabel="다시 불러오기" />
        {list.loading && !list.data && <Spinner />}
        {list.data && list.data.items.length === 0 && (
          <Empty>{method || status ? '조건에 맞는 불일치가 없습니다.' : '이 기간의 불일치가 없습니다.'}</Empty>
        )}
        {list.data && list.data.items.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="discrepancy-table">
                <thead>
                  <tr className="text-xs text-gray-500 border-b border-gray-100 whitespace-nowrap text-left">
                    <th className="font-medium py-2 pr-3">인계서</th>
                    <th className="font-medium py-2 px-3">배출사</th>
                    <th className="font-medium py-2 px-3">방식</th>
                    <th className="font-medium py-2 px-3 text-right">신고량</th>
                    <th className="font-medium py-2 px-3 text-right">계근 무게</th>
                    <th className="font-medium py-2 px-3 text-right">오차율</th>
                    <th className="font-medium py-2 px-3">상태</th>
                    <th className="font-medium py-2 px-3">감지</th>
                    <th className="font-medium py-2 pl-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((d) => (
                    <Fragment key={d.id}>
                      <tr className="border-b border-gray-50">
                        <td className="py-2 pr-3">
                          <button onClick={() => onOpenManifest(d.manifestId)} className={LINK}>
                            #{d.manifestId}
                          </button>
                        </td>
                        <td className="px-3 whitespace-nowrap font-semibold">{d.generatorName}</td>
                        <td className="px-3">
                          <MethodBadge method={d.method} />
                        </td>
                        <td className="px-3 text-right tabular-nums whitespace-nowrap">{formatKg(d.declaredKg)}</td>
                        <td className="px-3 text-right tabular-nums whitespace-nowrap">{formatKg(d.netKg)}</td>
                        <td className="px-3 text-right tabular-nums whitespace-nowrap font-semibold">{formatRate(d.errorRate)}</td>
                        <td className="px-3 py-2">
                          <Badge className={DISCREPANCY_STATUS_STYLE[d.status]}>{DISCREPANCY_STATUS_LABEL[d.status]}</Badge>
                          {d.dismissMemo && <p className="text-xs text-gray-600 mt-1 min-w-32 break-keep">{d.dismissMemo}</p>}
                        </td>
                        <td className="px-3 text-xs text-gray-500 whitespace-nowrap">{formatDateTime(d.detectedAt)}</td>
                        <td className="pl-3 text-right">
                          {d.status === 'OPEN' && (
                            <button
                              onClick={() => setDismissingId(dismissingId === d.id ? null : d.id)}
                              aria-expanded={dismissingId === d.id}
                              className={`${SECONDARY} whitespace-nowrap`}
                            >
                              종결
                            </button>
                          )}
                        </td>
                      </tr>
                      {dismissingId === d.id && (
                        <tr>
                          <td colSpan={9} className="py-3">
                            <DismissForm
                              row={d}
                              onCancel={() => setDismissingId(null)}
                              onReload={() => {
                                setDismissingId(null);
                                reload();
                              }}
                              onDone={() => {
                                setDismissingId(null);
                                setDismissed(d.id);
                                list.load();
                                onChanged();
                              }}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager data={list.data} disabled={list.loading} onPageChange={(p) => onSelectionChange({ page: p })} />
          </>
        )}
      </Card>
    </>
  );
}

function DismissForm({ row, onCancel, onDone, onReload }: { row: Discrepancy; onCancel: () => void; onDone: () => void; onReload: () => void }) {
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await dismissDiscrepancy(row.id, memo.trim());
      onDone();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="rounded-xl bg-gray-50 border border-gray-200 p-4 space-y-3 max-w-2xl"
    >
      <p className="text-sm font-bold text-gray-900">
        인계서 #{row.manifestId}의 {METHOD_LABEL[row.method]} 불일치를 종결합니다
      </p>
      <p className="text-xs text-gray-600">종결하면 배출사가 이 불일치로 클레임을 낼 수 없고, 되돌릴 수 없습니다.</p>
      <TextInput label="종결 사유" required value={memo} onChange={setMemo} />
      <ErrorNotice error={error} describe={describeSubmitError} onReload={onReload} reloadLabel="목록 다시 불러오기" />
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !memo.trim()} className={PRIMARY}>
          {busy ? '처리 중...' : '종결하기'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={SECONDARY}>
          취소
        </button>
      </div>
    </form>
  );
}
