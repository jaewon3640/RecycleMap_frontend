import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, GitBranch, Trash2, X } from 'lucide-react';
import { Badge, LINK, Stat } from '../../discrepancy/components/shared';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { formatDateTime } from '../../manifest/labels';
import { USE_MOCK } from '../../manifest/manifestApi';
import { Card, FIELD, Field, PRIMARY, SECONDARY, Spinner } from '../../settlement/components/shared';
import {
  LOT_STATUS_LABEL,
  LOT_STATUS_STYLE,
  MAX_PRODUCT_TYPE,
  describeLotError,
  formatKg2,
  formatPercent,
  formatRateLimit,
  parseKg,
  previewLoss,
} from '../labels';
import {
  addLotInput,
  addLotOutput,
  closeLot,
  getLot,
  listInputManifests,
  listOutputs,
  removeLotInput,
  removeLotOutput,
} from '../lotApi';
import { lotMock } from '../mock/lotMock';
import type { InputManifest, LotDetail, LotInputRequest, LotOutputRequest, OutputItem } from '../types';

interface LotPanelProps {
  lotId: number;
  processorId: number;
  onOpenManifest: (id: number) => void;
  onTrace: (outputId: number) => void;
  onClosed?: (lotId: number) => void;
  onStale?: () => void; // 다른 곳에서 바뀌었을 때 라인 목록도 다시 부른다
  onDismiss?: () => void; // 지난 로트를 접는다
}

// 로트 상세. 작업 중이면 투입·산출을 넣고 마감할 수 있고, 마감했으면 보기만 한다
export function LotPanel({ lotId, processorId, onOpenManifest, onTrace, onClosed, onStale, onDismiss }: LotPanelProps) {
  const [lot, setLot] = useState<LotDetail | null>(null);
  const [candidates, setCandidates] = useState<Candidates | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const requestSeq = useRef(0); // 늦게 온 앞선 응답은 버린다

  const outputPages = useRef(1); // 산출물은 계속 쌓이므로 최근 것부터 필요한 만큼만 받는다
  const loadCandidates = useCallback(async () => {
    const pages = Array.from({ length: outputPages.current }, (_, page) => page);
    const [manifests, ...outputs] = await Promise.all([
      listInputManifests(processorId),
      ...pages.map((page) => listOutputs(processorId, { available: true, residue: false, page, size: 100 })),
    ]);
    const items = outputs.flatMap((p) => p.items);
    setCandidates({ manifests, outputs: items, moreOutputs: Math.max(0, outputs[0].totalElements - items.length) });
  }, [processorId]);
  const loadMoreOutputs = async () => {
    outputPages.current++;
    setBusy(true);
    try {
      await loadCandidates();
    } catch (err) {
      outputPages.current--;
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setError(null);
    try {
      const next = await getLot(lotId);
      if (seq !== requestSeq.current) return;
      setLot(next);
      if (next.status === 'OPEN') await loadCandidates();
    } catch (err) {
      if (seq === requestSeq.current) setError(err);
    }
  }, [lotId, loadCandidates]);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn: () => Promise<LotDetail>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      const next = await fn();
      requestSeq.current++;
      setLot(next);
      if (next.status === 'CLOSED') onClosed?.(next.id);
      else await loadCandidates();
      return true;
    } catch (err) {
      setError(err);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const notice = (
    <ErrorNotice
      error={error}
      describe={describeLotError}
      reloadLabel="다시 불러오기"
      onReload={() => {
        load();
        onStale?.();
      }}
    />
  );
  if (!lot) return <Card>{error ? notice : <Spinner />}</Card>;

  const open = lot.status === 'OPEN';
  return (
    <Card
      title={`로트 #${lot.id}`}
      action={
        onDismiss && (
          <button onClick={onDismiss} aria-label="로트 접기" className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100">
            <X className="w-5 h-5" />
          </button>
        )
      }
    >
      <div data-testid={`lot-${lot.status}`} className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
          <Badge className={LOT_STATUS_STYLE[lot.status]}>{LOT_STATUS_LABEL[lot.status]}</Badge>
          {lot.lineName} · 시작 {formatDateTime(lot.startedAt)}
          {lot.endedAt && ` · 마감 ${formatDateTime(lot.endedAt)}`}
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <Part title="투입" total={lot.inputKg} empty="아직 투입한 것이 없습니다." count={lot.inputs.length}>
            {lot.inputs.map((i) => (
              <Row key={i.id} kg={i.kg} onRemove={open ? () => run(() => removeLotInput(lot.id, i.id)) : undefined} busy={busy} name={i.label}>
                {i.manifestId === null ? (
                  <button onClick={() => onTrace(i.sourceOutputId!)} className={LINK}>
                    산출물 #{i.sourceOutputId}
                  </button>
                ) : USE_MOCK && lotMock.ownsManifest(i.manifestId) ? (
                  <span>인계서 #{i.manifestId}</span>
                ) : (
                  <button onClick={() => onOpenManifest(i.manifestId!)} className={LINK}>
                    인계서 #{i.manifestId}
                  </button>
                )}{' '}
                <span className="text-gray-600">{i.label}</span>
              </Row>
            ))}
            {open && candidates && (
              <InputForm
                candidates={candidates}
                busy={busy}
                onMoreOutputs={loadMoreOutputs}
                onSubmit={(body) => run(() => addLotInput(lot.id, body))}
              />
            )}
          </Part>

          <Part title="산출" total={lot.outputKg} empty="아직 산출한 것이 없습니다." count={lot.outputs.length}>
            {lot.outputs.map((o) => (
              <Row
                key={o.id}
                kg={o.kg}
                onRemove={open ? () => run(() => removeLotOutput(lot.id, o.id)) : undefined}
                busy={busy}
                name={o.productType}
                extra={
                  !open && (
                    <span className="text-xs text-gray-500">
                      {o.remainingKg === 0 ? '모두 다시 투입' : o.remainingKg < o.kg ? `남은 양 ${formatKg2(o.remainingKg)}` : ''}
                    </span>
                  )
                }
              >
                <span className="text-gray-500">#{o.id}</span> <b className="font-semibold text-gray-900">{o.productType}</b>{' '}
                {o.residue && <Badge className="bg-gray-100 text-gray-600 border-gray-200">잔재물</Badge>}{' '}
                <button onClick={() => onTrace(o.id)} aria-label={`산출물 #${o.id} 역방향 추적`} className="align-middle text-gray-500 hover:text-gray-900">
                  <GitBranch className="w-4 h-4 inline" />
                </button>
              </Row>
            ))}
            {open && <OutputForm busy={busy} onSubmit={(body) => run(() => addLotOutput(lot.id, body))} />}
          </Part>
        </div>

        {open ? <ClosePreview lot={lot} busy={busy} onClose={() => run(() => closeLot(lot.id))} /> : <ClosedResult lot={lot} />}
        {notice}
      </div>
    </Card>
  );
}

function Part({ title, total, count, empty, children }: { title: string; total: number; count: number; empty: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2 min-w-0">
      <h3 className="flex items-baseline justify-between font-bold text-gray-900">
        {title}
        <span className="text-sm tabular-nums">합계 {formatKg2(total)}</span>
      </h3>
      {count === 0 && <p className="text-sm text-gray-500 py-2">{empty}</p>}
      {children}
    </section>
  );
}

function Row({
  kg,
  name,
  busy,
  extra,
  onRemove,
  children,
}: {
  kg: number;
  name: string;
  busy: boolean;
  extra?: ReactNode;
  onRemove?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-gray-100 py-2 text-sm">
      <span className="flex-1 min-w-0">{children}</span>
      {extra}
      <span className="tabular-nums font-semibold whitespace-nowrap">{formatKg2(kg)}</span>
      {onRemove && (
        <button onClick={onRemove} disabled={busy} aria-label={`${name} ${formatKg2(kg)} 빼기`} className="p-1 text-gray-400 hover:text-red-600 disabled:opacity-50">
          <Trash2 className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

interface Candidates {
  manifests: InputManifest[];
  outputs: OutputItem[];
  moreOutputs: number; // 목록에 다 담지 못한 산출물 수
}

function InputForm({
  candidates,
  busy,
  onMoreOutputs,
  onSubmit,
}: {
  candidates: Candidates;
  busy: boolean;
  onMoreOutputs: () => void;
  onSubmit: (body: LotInputRequest) => Promise<boolean>;
}) {
  const [source, setSource] = useState<'manifest' | 'output'>('manifest');
  const [id, setId] = useState('');
  const [text, setText] = useState('');
  const options =
    source === 'manifest'
      ? candidates.manifests.map((m) => ({ id: m.manifestId, remaining: m.remainingKg, text: `#${m.manifestId} ${m.emitterName} · ${m.wasteTypeName}` }))
      : candidates.outputs.map((o) => ({ id: o.id, remaining: o.remainingKg, text: `#${o.id} ${o.productType} · ${o.lineName}` }));
  const picked = options.find((o) => String(o.id) === id);
  const kg = parseKg(text);
  const over = picked !== undefined && kg !== null && kg > picked.remaining;
  const reset = () => {
    setId('');
    setText('');
  };
  return (
    <form
      aria-label="투입 추가"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!picked || kg === null || over) return;
        if (await onSubmit(source === 'manifest' ? { manifestId: picked.id, kg } : { sourceOutputId: picked.id, kg })) reset();
      }}
      className="bg-gray-50 rounded-xl p-3 space-y-3"
    >
      <fieldset className="flex gap-4 text-sm">
        <legend className="sr-only">원료 종류</legend>
        {(['manifest', 'output'] as const).map((s) => (
          <label key={s} className="inline-flex items-center gap-1.5">
            <input
              type="radio"
              name="source"
              checked={source === s}
              onChange={() => {
                setSource(s);
                reset();
              }}
            />
            {s === 'manifest' ? '입고된 인계서' : '이전 로트의 산출물'}
          </label>
        ))}
      </fieldset>
      <Field label={source === 'manifest' ? '인계서' : '산출물'}>
        <select
          value={picked ? id : ''}
          onChange={(e) => {
            setId(e.target.value);
            const o = options.find((x) => String(x.id) === e.target.value);
            setText(o ? String(o.remaining) : '');
          }}
          className={`${FIELD} w-full`}
        >
          <option value="">{options.length ? '고르세요' : '투입할 수 있는 것이 없습니다'}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.text} · 남은 양 {formatKg2(o.remaining)}
            </option>
          ))}
        </select>
      </Field>
      {source === 'output' && candidates.moreOutputs > 0 && (
        <p className="text-xs text-gray-500">
          최근 산출물 {candidates.outputs.length}건입니다. 이전 것이 {candidates.moreOutputs}건 더 있습니다.{' '}
          <button type="button" onClick={onMoreOutputs} disabled={busy} className="underline">
            더 보기
          </button>
        </p>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <Field label="투입 무게 (kg)">
          <input value={text} onChange={(e) => setText(e.target.value)} inputMode="decimal" className={`${FIELD} w-32`} />
        </Field>
        <button type="submit" disabled={busy || !picked || kg === null || over} className={PRIMARY}>
          투입
        </button>
      </div>
      <KgHint text={text} />
      {over && <p className="text-sm text-red-700">남은 양 {formatKg2(picked.remaining)}보다 많습니다.</p>}
    </form>
  );
}

const PRODUCT_TYPES = ['선별 PET', '선별 PP', 'PET 플레이크', 'PET 압축 베일', '잔재물'];

function OutputForm({ busy, onSubmit }: { busy: boolean; onSubmit: (body: LotOutputRequest) => Promise<boolean> }) {
  const [productType, setProductType] = useState('');
  const [text, setText] = useState('');
  const [residue, setResidue] = useState(false);
  const kg = parseKg(text);
  const name = productType.trim();
  return (
    <form
      aria-label="산출 추가"
      onSubmit={async (e) => {
        e.preventDefault();
        if (kg === null || !name) return;
        if (await onSubmit({ productType: name, kg, residue })) {
          setProductType('');
          setText('');
          setResidue(false);
        }
      }}
      className="bg-gray-50 rounded-xl p-3 space-y-3"
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field label="산출물 이름">
          <input value={productType} onChange={(e) => setProductType(e.target.value)} maxLength={MAX_PRODUCT_TYPE} list="product-types" className={`${FIELD} w-44`} />
        </Field>
        <datalist id="product-types">
          {PRODUCT_TYPES.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <Field label="산출 무게 (kg)">
          <input value={text} onChange={(e) => setText(e.target.value)} inputMode="decimal" className={`${FIELD} w-32`} />
        </Field>
        <button type="submit" disabled={busy || kg === null || !name} className={PRIMARY}>
          산출 추가
        </button>
      </div>
      <label className="inline-flex items-center gap-1.5 text-sm">
        <input type="checkbox" checked={residue} onChange={(e) => setResidue(e.target.checked)} />
        잔재물(재활용하지 못하고 버리는 것)
      </label>
      <KgHint text={text} />
    </form>
  );
}

function KgHint({ text }: { text: string }) {
  if (!text.trim() || parseKg(text) !== null) return null;
  return <p className="text-sm text-red-700">무게는 0보다 크고 소수 둘째 자리까지 넣을 수 있습니다.</p>;
}

// 마감하면 저장될 손실을 미리 보여 준다
function ClosePreview({ lot, busy, onClose }: { lot: LotDetail; busy: boolean; onClose: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const p = previewLoss(lot.inputKg, lot.outputKg, lot.lossWarningRate);
  const missing = lot.inputs.length === 0 ? '투입이 하나 이상 있어야 마감할 수 있습니다.' : lot.outputs.length === 0 ? '산출이 하나 이상 있어야 마감할 수 있습니다.' : null;
  const blocked = missing !== null || p.exceeded;
  return (
    <section aria-label="마감" data-testid="close-preview" className="rounded-xl border-2 border-gray-200 p-4 space-y-3">
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <Stat label="투입 합계">{formatKg2(lot.inputKg)}</Stat>
        <Stat label="산출 합계">{formatKg2(lot.outputKg)}</Stat>
        <Stat label="예상 손실">{p.exceeded ? '-' : formatKg2(p.lossKg)}</Stat>
        <Stat label="예상 손실률">{p.exceeded ? '-' : formatPercent(p.lossRate)}</Stat>
      </dl>
      {missing && <p className="text-sm text-gray-600">{missing}</p>}
      {!missing && p.exceeded && (
        <Warning tone="error">
          산출이 투입보다 {formatKg2(-p.lossKg)} 많습니다. 산출 합계는 투입 합계를 넘을 수 없어 마감할 수 없습니다.
        </Warning>
      )}
      {!missing && p.warning && (
        <Warning>
          손실률이 기준 {formatRateLimit(lot.lossWarningRate)}를 넘었습니다. 빠뜨린 산출이 없는지 확인하세요. 이대로 마감하면 손실 경고가 남습니다.
        </Warning>
      )}
      {confirming && !blocked ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-gray-700">마감하면 투입과 산출을 바꿀 수 없습니다.</span>
          <button onClick={onClose} disabled={busy} className={PRIMARY}>
            {busy ? '마감 중...' : '마감 확인'}
          </button>
          <button onClick={() => setConfirming(false)} disabled={busy} className={SECONDARY}>
            취소
          </button>
        </div>
      ) : (
        <button onClick={() => setConfirming(true)} disabled={busy || blocked} className={PRIMARY}>
          로트 마감
        </button>
      )}
    </section>
  );
}

function ClosedResult({ lot }: { lot: LotDetail }) {
  return (
    <section aria-label="마감 결과" className="rounded-xl border-2 border-gray-200 p-4 space-y-3">
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <Stat label="손실">{lot.lossKg === null ? '-' : formatKg2(lot.lossKg)}</Stat>
        <Stat label="손실률">{formatPercent(lot.lossRate)}</Stat>
      </dl>
      {lot.lossWarning ? (
        <Warning>손실률이 기준을 넘은 로트입니다.</Warning>
      ) : (
        <p className="text-sm text-green-800 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4" />
          손실률이 기준 안입니다.
        </p>
      )}
    </section>
  );
}

function Warning({ tone = 'warn', children }: { tone?: 'warn' | 'error'; children: ReactNode }) {
  const style = tone === 'warn' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-red-50 border-red-200 text-red-800';
  return (
    <p role="status" className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm break-keep ${style}`}>
      <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
      <span>{children}</span>
    </p>
  );
}
