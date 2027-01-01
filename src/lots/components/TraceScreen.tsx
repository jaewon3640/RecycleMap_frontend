import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, GitBranch, Repeat } from 'lucide-react';
import { Badge, LINK, Stat } from '../../discrepancy/components/shared';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { STATUS_LABEL, formatShare } from '../../manifest/labels';
import { USE_MOCK, listManifests } from '../../manifest/manifestApi';
import type { ManifestSummary } from '../../manifest/types';
import { Card, Empty, FIELD, Field, PRIMARY, Spinner } from '../../settlement/components/shared';
import { TRACE_KIND_LABEL, TRACE_KIND_STYLE, describeLotError, formatKg2, sumKg } from '../labels';
import { listOutputs, traceBackward, traceForward } from '../lotApi';
import { lotMock } from '../mock/lotMock';
import type { OutputItem, TraceEmitter, TraceResponse, TraceTree } from '../types';
import type { ScreenProps, TraceTarget } from './LotHome';

interface TraceScreenProps extends ScreenProps {
  processorId: number | undefined; // 있으면 산출물을 목록에서 고를 수 있다
  onOpenManifest: (id: number) => void;
}

const DIRECTIONS: Array<{ kind: TraceTarget['kind']; label: string; hint: string }> = [
  { kind: 'OUTPUT', label: '역방향', hint: '이 산출물은 누가 배출한 폐기물에서 나왔나' },
  { kind: 'MANIFEST', label: '정방향', hint: '이 인계서의 폐기물은 무엇이 되었나' },
];

export function TraceScreen({ selection, onSelectionChange, processorId, onOpenManifest }: TraceScreenProps) {
  const target = selection.trace;
  // 배출자는 자기 인계서에서 시작하는 것이 자연스럽다
  const [kind, setKind] = useState<TraceTarget['kind']>(target?.kind ?? (processorId === undefined ? 'MANIFEST' : 'OUTPUT'));
  const [text, setText] = useState(target ? String(target.id) : '');
  const [result, setResult] = useState<{ target: TraceTarget; trace: TraceResponse } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [retry, setRetry] = useState(0);

  // 작업 화면이나 트리 안의 단추로 대상이 바뀌면 입력 칸도 맞춘다
  useEffect(() => {
    setResult(null);
    setError(null);
    if (!target) return;
    setKind(target.kind);
    setText(String(target.id));
    let stale = false;
    (target.kind === 'OUTPUT' ? traceBackward : traceForward)(target.id).then(
      (trace) => !stale && setResult({ target, trace }),
      (err) => !stale && setError(err),
    );
    return () => {
      stale = true;
    };
  }, [target, retry]);

  const trace = (next: TraceTarget) => onSelectionChange({ trace: next });
  const id = /^[1-9]\d{0,14}$/.test(text.trim()) ? Number(text.trim()) : null;

  return (
    <>
      <Card>
        <form
          aria-label="추적"
          onSubmit={(e) => {
            e.preventDefault();
            if (id !== null) trace({ kind, id });
          }}
          className="space-y-3"
        >
          <fieldset className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <legend className="sr-only">추적 방향</legend>
            {DIRECTIONS.map((d) => (
              <label key={d.kind} className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  name="direction"
                  checked={kind === d.kind}
                  onChange={() => {
                    setKind(d.kind);
                    setText('');
                  }}
                />
                <b>{d.label}</b> <span className="text-gray-600">{d.hint}</span>
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap items-end gap-3">
            {kind === 'MANIFEST' ? (
              <ManifestPicker processorId={processorId} value={text} onPick={setText} />
            ) : (
              processorId !== undefined && <OutputPicker key={processorId} processorId={processorId} value={text} onPick={setText} />
            )}
            <Field label={kind === 'OUTPUT' ? '산출물 번호' : '인계서 번호'}>
              <input value={text} onChange={(e) => setText(e.target.value)} inputMode="numeric" className={`${FIELD} w-32`} />
            </Field>
            <button type="submit" disabled={id === null} className={PRIMARY}>
              <GitBranch className="w-4 h-4" />
              추적
            </button>
          </div>
        </form>
      </Card>

      <ErrorNotice error={error} describe={describeLotError} reloadLabel="다시 불러오기" onReload={() => setRetry((n) => n + 1)} />

      {!target ? (
        <Card>
          <Empty>산출물이나 인계서를 고르고 추적을 누르세요.</Empty>
        </Card>
      ) : error ? null : !result ? (
        <Spinner />
      ) : (
        <TraceResult key={`${result.target.kind}-${result.target.id}`} {...result} onTrace={trace} onOpenManifest={onOpenManifest} />
      )}
    </>
  );
}

function OutputPicker({ processorId, value, onPick }: { processorId: number; value: string; onPick: (id: string) => void }) {
  const [items, setItems] = useState<OutputItem[]>([]);
  // 못 불러와도 번호를 직접 넣을 수 있으므로 오류를 따로 보이지 않는다
  useEffect(() => {
    listOutputs(processorId, { size: 100 }).then((p) => setItems(p.items), () => {});
  }, [processorId]);
  return (
    <Field label="최근 산출물">
      <select value={items.some((o) => String(o.id) === value) ? value : ''} onChange={(e) => onPick(e.target.value)} className={FIELD}>
        <option value="">목록에서 고르기</option>
        {items.map((o) => (
          <option key={o.id} value={o.id}>
            #{o.id} {o.productType} · {o.lineName} · {formatKg2(o.kg)}
          </option>
        ))}
      </select>
    </Field>
  );
}

function ManifestPicker({ processorId, value, onPick }: { processorId: number | undefined; value: string; onPick: (id: string) => void }) {
  const [items, setItems] = useState<ManifestSummary[]>([]);
  useEffect(() => {
    Promise.all((['RECEIVED', 'PROCESSED'] as const).map((status) => listManifests({ status, size: 50 }))).then(
      (pages) => setItems(pages.flatMap((p) => p.items).filter((m) => processorId === undefined || m.processor.id === processorId)),
      () => {},
    );
  }, [processorId]);
  return (
    <Field label="최근 인계서">
      <select value={items.some((m) => String(m.id) === value) ? value : ''} onChange={(e) => onPick(e.target.value)} className={FIELD}>
        <option value="">목록에서 고르기</option>
        {items.map((m) => (
          <option key={m.id} value={m.id}>
            #{m.id} {m.emitter.name} · {m.wasteType.name} · {STATUS_LABEL[m.status]}
          </option>
        ))}
      </select>
    </Field>
  );
}

interface NodeActions {
  root: TraceTarget;
  onTrace: (target: TraceTarget) => void;
  onOpenManifest: (id: number) => void;
}

function TraceResult({
  target,
  trace,
  onTrace,
  onOpenManifest,
}: {
  target: TraceTarget;
  trace: TraceResponse;
  onTrace: (target: TraceTarget) => void;
  onOpenManifest: (id: number) => void;
}) {
  const backward = target.kind === 'OUTPUT';
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggle = (path: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  return (
    <>
      {trace.truncated && (
        <p role="status" data-testid="truncated" className="rounded-xl bg-amber-50 border-2 border-amber-200 p-3 text-sm text-amber-900 break-keep">
          단계가 너무 많아 20단계까지만 보여 줍니다. {backward ? '배출자 요약에도 그 앞 단계는 들어 있지 않습니다. ' : ''}
          마지막 산출물에서 다시 추적하면 이어서 볼 수 있습니다.
        </p>
      )}
      {trace.hiddenCount > 0 && (
        <p role="status" data-testid="hidden" className="rounded-xl bg-slate-50 border-2 border-slate-200 p-3 text-sm text-slate-700 break-keep">
          다른 배출자의 인계서 {trace.hiddenCount}건은 보이지 않습니다. 로트와 산출물의 무게에는 그 양도 들어 있습니다.
        </p>
      )}
      {backward && <EmitterSummary emitters={trace.emitters ?? []} partial={trace.truncated || trace.hiddenCount > 0} />}
      <Card title={backward ? '역방향 추적' : '정방향 추적'} action={<span className="text-sm text-gray-600">로트 {trace.depth}단계</span>}>
        {trace.children.length === 0 && <p className="text-sm text-gray-600">아직 로트에 투입하지 않은 인계서입니다.</p>}
        <div className="overflow-x-auto pb-2">
          <ul data-testid="trace-tree" className="min-w-max">
            <TreeNode tree={trace} path="0" isRoot collapsed={collapsed} onToggle={toggle} actions={{ root: target, onTrace, onOpenManifest }} />
          </ul>
        </div>
        <p className="text-xs text-gray-500 break-keep">
          산출물은 만든 양, 로트는 투입 합계, 인계서는 그 로트에 투입한 양입니다.
          {!backward && ' 맨 위 인계서만 계근 순중량입니다.'} 같은 로트가 다시 나오면 한 번만 펼치고 "반복"으로 표시합니다.
        </p>
      </Card>
    </>
  );
}

function TreeNode({
  tree,
  path,
  isRoot = false,
  collapsed,
  onToggle,
  actions,
}: {
  tree: TraceTree;
  path: string;
  isRoot?: boolean;
  collapsed: Set<string>;
  onToggle: (path: string) => void;
  actions: NodeActions;
}) {
  const { node, children } = tree;
  const open = !collapsed.has(path);
  const title = `${TRACE_KIND_LABEL[node.kind]} #${node.id}`;
  const isManifestRoot = isRoot && node.kind === 'MANIFEST';
  const kgLabel = node.kind === 'OUTPUT' ? '산출' : node.kind === 'LOT' ? '투입 합계' : isManifestRoot ? '계근' : '투입';
  return (
    <li className={isRoot ? '' : 'relative pl-6 border-l border-gray-200 last:border-transparent'}>
      {!isRoot && <span aria-hidden="true" className="absolute left-[-1px] top-0 h-5 w-5 border-l border-b border-gray-300 rounded-bl" />}
      <div data-kind={node.kind} data-id={node.id} data-repeated={node.repeated || undefined} className="flex items-center gap-2 py-1.5 text-sm whitespace-nowrap">
        {children.length > 0 ? (
          <button onClick={() => onToggle(path)} aria-expanded={open} aria-label={`${title} ${open ? '접기' : '펼치기'}`} className="text-gray-500 hover:text-gray-900">
            {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        ) : (
          <span className="w-4" />
        )}
        <Badge className={TRACE_KIND_STYLE[node.kind]}>{title}</Badge>
        <span className="font-semibold text-gray-900">{node.label}</span>
        <span className="text-gray-600 tabular-nums">
          {kgLabel} {formatKg2(node.kg)}
        </span>
        {node.repeated && (
          <span className="inline-flex items-center gap-1 text-xs text-gray-600" title="위에서 이미 펼친 로트입니다">
            <Repeat className="w-3.5 h-3.5" />
            반복
          </span>
        )}
        {node.kind === 'OUTPUT' && !(isRoot && actions.root.kind === 'OUTPUT') && (
          <button onClick={() => actions.onTrace({ kind: 'OUTPUT', id: node.id })} className={`${LINK} text-xs text-gray-600`}>
            역방향
          </button>
        )}
        {node.kind === 'MANIFEST' && (
          <>
            {!isRoot && (
              <button onClick={() => actions.onTrace({ kind: 'MANIFEST', id: node.id })} className={`${LINK} text-xs text-gray-600`}>
                정방향
              </button>
            )}
            {!(USE_MOCK && lotMock.ownsManifest(node.id)) && (
              <button onClick={() => actions.onOpenManifest(node.id)} className={`${LINK} text-xs text-gray-600`}>
                인계서 상세
              </button>
            )}
          </>
        )}
      </div>
      {open && children.length > 0 && (
        <ul className="ml-2">
          {children.map((c, i) => (
            <TreeNode key={i} tree={c} path={`${path}.${i}`} collapsed={collapsed} onToggle={onToggle} actions={actions} />
          ))}
        </ul>
      )}
    </li>
  );
}

function EmitterSummary({ emitters, partial }: { emitters: TraceEmitter[]; partial: boolean }) {
  const total = sumKg(emitters);
  return (
    <Card title="배출자 요약">
      {emitters.length === 0 ? (
        <Empty>보여 줄 배출자가 없습니다.</Empty>
      ) : (
        <>
          <table data-testid="emitters" className="w-full text-sm text-right">
            <thead>
              <tr className="text-xs text-gray-500 border-b border-gray-100">
                <th className="text-left font-medium py-2 pr-3">배출자</th>
                <th className="font-medium py-2 px-3">투입한 양</th>
                {!partial && <th className="font-medium py-2 pl-3">비중</th>}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {emitters.map((e) => (
                <tr key={e.companyId} className="border-b border-gray-50">
                  <th className="text-left font-semibold py-2 pr-3">{e.name}</th>
                  <td className="px-3">{formatKg2(e.kg)}</td>
                  {!partial && <td className="pl-3">{formatShare(e.kg, total)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="text-sm">
            <Stat label={partial ? '보이는 투입 합계' : '투입 합계'}>{formatKg2(total)}</Stat>
          </dl>
          <p className="text-xs text-gray-500 break-keep">
            거쳐 온 로트에 투입한 인계서 무게를 그대로 더한 값입니다. 이 산출물의 무게로 나눠 계산한 값이 아니라서 산출물보다 클 수 있습니다.
          </p>
        </>
      )}
    </Card>
  );
}
