import { useCallback, useState } from 'react';
import { Play, Plus } from 'lucide-react';
import { Badge, Pager, usePagedList } from '../../discrepancy/components/shared';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { formatDateTime } from '../../manifest/labels';
import { Card, Empty, PRIMARY, SECONDARY, Spinner } from '../../settlement/components/shared';
import {
  LINE_STATE_LABEL,
  LINE_STATE_STYLE,
  LINE_TYPE_LABEL,
  NO_STATE_STYLE,
  describeLineError,
  describeLotError,
  formatKg2,
  formatPercent,
} from '../labels';
import { addLineEvent, createLine, listLots, startLot, updateLine } from '../lotApi';
import type { LineState, ProcessLine } from '../types';
import { LineForm } from './LineForm';
import type { ScreenProps } from './LotHome';
import { LotPanel } from './LotPanel';
import { useLines } from './useLines';

const STATES: LineState[] = ['RUNNING', 'IDLE', 'DOWN'];

interface WorkScreenProps extends ScreenProps {
  processorId: number;
  onOpenManifest: (id: number) => void;
}

export function WorkScreen({ processorId, selection, onSelectionChange, onOpenManifest }: WorkScreenProps) {
  const { lines, error: loadError, load } = useLines(processorId);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<'new' | number | null>(null); // 숫자면 그 라인을 수정 중
  const [epoch, setEpoch] = useState(0); // 마감하면 지난 로트 목록을 다시 부른다

  const line = lines?.find((l) => l.id === selection.lineId) ?? lines?.[0] ?? null;

  const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
      return true;
    } catch (err) {
      setError(err);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const reload = () => {
    setError(null);
    load();
  };

  if (!lines) return loadError ? <ErrorNotice error={loadError} describe={describeLotError} onReload={load} reloadLabel="다시 불러오기" /> : <Spinner />;

  return (
    <>
      <Card
        title="라인"
        action={
          <button onClick={() => setForm(form === 'new' ? null : 'new')} className={SECONDARY}>
            <Plus className="w-4 h-4" />
            라인 추가
          </button>
        }
      >
        {form === 'new' && (
          <LineForm
            busy={busy}
            onCancel={() => setForm(null)}
            onSubmit={async (body) => {
              if (await run(() => createLine(processorId, body))) setForm(null);
            }}
          />
        )}
        {lines.length === 0 ? (
          <Empty>
            등록한 라인이 없습니다. 첫 라인을 추가하면 이미 입고된 인계서도 로트에 모두 투입해야 처리 완료로 바꿀 수 있습니다.
          </Empty>
        ) : (
          <ul className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
            {lines.map((l) => (
              <li
                key={l.id}
                data-testid={`line-${l.id}`}
                className={`rounded-xl border-2 p-3 space-y-3 ${l.id === line?.id ? 'border-gray-900' : 'border-gray-200'} ${l.active ? '' : 'bg-gray-50'}`}
              >
                {form === l.id ? (
                  <LineForm
                    line={l}
                    busy={busy}
                    onCancel={() => setForm(null)}
                    onSubmit={async ({ name, ratedKgPerHour }) => {
                      if (await run(() => updateLine(l.id, { name, ratedKgPerHour }))) setForm(null);
                    }}
                  />
                ) : (
                  <>
                    <button
                      onClick={() => onSelectionChange({ lineId: l.id, lotId: undefined })}
                      aria-pressed={l.id === line?.id}
                      className="w-full text-left space-y-1"
                    >
                      <span className="flex flex-wrap items-center gap-2">
                        <b className="text-gray-900">{l.name}</b>
                        <StateBadge line={l} />
                        {l.openLotId !== null && <Badge className="bg-sky-50 text-sky-700 border-sky-200">로트 #{l.openLotId} 작업 중</Badge>}
                      </span>
                      <span className="block text-xs text-gray-500">
                        {LINE_TYPE_LABEL[l.type]} · 정격 {l.ratedKgPerHour.toLocaleString()} kg/시간
                      </span>
                    </button>
                    <div role="group" aria-label={`${l.name} 상태 바꾸기`} className="grid grid-cols-3 gap-1">
                      {STATES.map((s) => (
                        <button
                          key={s}
                          onClick={() => run(() => addLineEvent(l.id, s))}
                          disabled={busy || !l.active || l.currentState === s}
                          aria-pressed={l.currentState === s}
                          className={`py-1.5 rounded-lg border text-sm font-semibold ${
                            l.currentState === s
                              ? LINE_STATE_STYLE[s]
                              : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400 disabled:opacity-50'
                          }`}
                        >
                          {LINE_STATE_LABEL[s]}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-3 text-xs text-gray-600">
                      <button onClick={() => setForm(l.id)} className="underline">
                        수정
                      </button>
                      <button
                        onClick={() => run(() => updateLine(l.id, { active: !l.active }))}
                        disabled={busy || l.openLotId !== null}
                        title={l.openLotId !== null ? '작업 중인 로트를 마감해야 멈출 수 있습니다' : undefined}
                        className="underline disabled:opacity-50 disabled:no-underline"
                      >
                        {l.active ? '사용 멈추기' : '다시 사용'}
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        <ErrorNotice error={error ?? loadError} describe={describeLineError} onReload={reload} reloadLabel="다시 불러오기" />
      </Card>

      {line &&
        (line.openLotId !== null ? (
          <LotPanel
            key={line.openLotId}
            lotId={line.openLotId}
            processorId={processorId}
            onOpenManifest={onOpenManifest}
            onTrace={(id) => onSelectionChange({ tab: 'trace', trace: { kind: 'OUTPUT', id } })}
            onClosed={(id) => {
              onSelectionChange({ lineId: line.id, lotId: id });
              setEpoch((n) => n + 1);
              load();
            }}
            onStale={load}
          />
        ) : (
          <Card title={`${line.name} 작업`}>
            <div className="text-center py-6 space-y-3">
              <p className="text-sm text-gray-500">
                {line.active ? '작업 중인 로트가 없습니다.' : '사용을 멈춘 라인입니다. 다시 사용하도록 바꾸면 로트를 시작할 수 있습니다.'}
              </p>
              <button
                onClick={() => run(async () => startLot(line.id))}
                disabled={busy || !line.active}
                className={PRIMARY}
              >
                <Play className="w-4 h-4" />
                로트 시작
              </button>
            </div>
          </Card>
        ))}

      {line && (
        <ClosedLots
          key={`${line.id}-${epoch}`}
          line={line}
          processorId={processorId}
          openId={selection.lotId}
          onOpenChange={(lotId) => onSelectionChange({ lotId })}
          onOpenManifest={onOpenManifest}
          onTrace={(id) => onSelectionChange({ tab: 'trace', trace: { kind: 'OUTPUT', id } })}
        />
      )}
    </>
  );
}

function StateBadge({ line }: { line: ProcessLine }) {
  if (!line.active) return <Badge className={NO_STATE_STYLE}>사용 멈춤</Badge>;
  if (line.currentState === null) return <Badge className={NO_STATE_STYLE}>상태 기록 없음</Badge>;
  return <Badge className={LINE_STATE_STYLE[line.currentState]}>{LINE_STATE_LABEL[line.currentState]}</Badge>;
}

function ClosedLots({
  line,
  processorId,
  openId,
  onOpenChange,
  onOpenManifest,
  onTrace,
}: {
  line: ProcessLine;
  processorId: number;
  openId: number | undefined;
  onOpenChange: (lotId: number | undefined) => void;
  onOpenManifest: (id: number) => void;
  onTrace: (outputId: number) => void;
}) {
  const [page, setPage] = useState(0);
  const fetchPage = useCallback((p: number) => listLots({ lineId: line.id, status: 'CLOSED', page: p, size: 10 }), [line.id]);
  const { data, loading, error, load } = usePagedList(fetchPage, page, setPage);
  return (
    <>
      {openId !== undefined && (
        <LotPanel
          key={openId}
          lotId={openId}
          processorId={processorId}
          onOpenManifest={onOpenManifest}
          onTrace={onTrace}
          onDismiss={() => onOpenChange(undefined)}
        />
      )}
      <Card title={`${line.name} 마감한 로트`}>
        <ErrorNotice error={error} describe={describeLotError} onReload={load} reloadLabel="다시 불러오기" />
        {!data ? (
          loading && <Spinner />
        ) : data.items.length === 0 ? (
          <Empty>아직 마감한 로트가 없습니다.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table data-testid="closed-lots" className="w-full text-sm text-right whitespace-nowrap">
              <thead>
                <tr className="text-xs text-gray-500 border-b border-gray-100">
                  <th className="text-left font-medium py-2 pr-3">로트</th>
                  <th className="text-left font-medium py-2 px-3">마감</th>
                  <th className="font-medium py-2 px-3">투입</th>
                  <th className="font-medium py-2 px-3">산출</th>
                  <th className="font-medium py-2 px-3">손실</th>
                  <th className="font-medium py-2 pl-3">손실률</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {data.items.map((l) => (
                  <tr key={l.id} className={`border-b border-gray-50 ${l.id === openId ? 'bg-gray-50' : ''}`}>
                    <th className="text-left font-semibold py-2 pr-3">
                      <button onClick={() => onOpenChange(l.id)} className="underline decoration-gray-300 hover:decoration-gray-900">
                        #{l.id}
                      </button>
                    </th>
                    <td className="text-left px-3">{formatDateTime(l.endedAt)}</td>
                    <td className="px-3">{formatKg2(l.inputKg)}</td>
                    <td className="px-3">{formatKg2(l.outputKg)}</td>
                    <td className="px-3">{l.lossKg === null ? '-' : formatKg2(l.lossKg)}</td>
                    <td className="pl-3">
                      {l.lossWarning && <Badge className="bg-amber-50 text-amber-800 border-amber-200 mr-2">손실 경고</Badge>}
                      {formatPercent(l.lossRate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pager data={data} disabled={loading} onPageChange={setPage} />}
      </Card>
    </>
  );
}
