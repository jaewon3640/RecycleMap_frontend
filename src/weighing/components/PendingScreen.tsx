import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, RefreshCw } from 'lucide-react';
import { formatDateTime, formatKg } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { Card, Empty, FIELD, Field, SECONDARY, Spinner } from '../../settlement/components/shared';
import { listPendingReadings } from '../weighingApi';
import { PENDING_REASONS, type PendingReading, type PendingReason, type PendingStatus } from '../types';
import { REASON_LABEL, STATUS_LABEL, describeWeighingError } from '../labels';
import { PendingActions } from './PendingActions';
import { PendingClosed } from './PendingClosed';

const PAGE_SIZE = 20;

export interface PendingDone {
  text: string;
  manifestIds?: number[];
}

interface PendingScreenProps {
  processorId: number;
  refreshKey: number;
  status: PendingStatus;
  onStatusChange: (status: PendingStatus) => void;
  openId?: number;
  onOpenChange: (id: number | undefined) => void;
  onOpenManifest: (id: number) => void;
}

// 보류 큐: 행을 펼쳐 원문과 후보를 보고 매칭하거나 폐기한다.
// 입력 중인 폼이 사라지지 않도록 자동 새로 고침은 하지 않는다.
export function PendingScreen({
  processorId,
  refreshKey,
  status,
  onStatusChange,
  openId,
  onOpenChange,
  onOpenManifest,
}: PendingScreenProps) {
  const [reason, setReason] = useState<PendingReason | ''>('');
  const [items, setItems] = useState<PendingReading[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<PendingDone | null>(null);
  const requestSeq = useRef(0);
  const openRow = useRef<HTMLLIElement>(null);
  const scrollToId = useRef(openId); // 링크로 열린 건. 목록에 나타나면 한 번만 그 행으로 스크롤한다

  const load = useCallback(
    async (cursor: string | null) => {
      const seq = ++requestSeq.current;
      setBusy(true);
      setError(null);
      try {
        const page = await listPendingReadings({
          processorId,
          status,
          reason: reason || undefined,
          cursor,
          size: PAGE_SIZE,
        });
        if (seq !== requestSeq.current) return;
        setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
      } catch (err) {
        if (seq === requestSeq.current) setError(err);
      } finally {
        if (seq === requestSeq.current) {
          setBusy(false);
          setLoading(false);
        }
      }
    },
    [processorId, status, reason],
  );

  // 필터가 바뀌면(load가 바뀜) 앞선 목록을 비운다. 늦게 온 앞선 응답은 requestSeq가 버린다
  useEffect(() => {
    setItems([]);
    setNextCursor(null);
    setLoading(true);
  }, [load]);

  useEffect(() => {
    load(null);
  }, [load, refreshKey]);

  const finish = (result: PendingDone) => {
    setDone(result);
    onOpenChange(undefined);
    load(null);
  };

  const openMissing = !loading && !error && openId !== undefined && !items.some((p) => p.id === openId);
  // 최신순(id 내림차순)이라 아직 더 옛 건이면 다음 쪽에 있을 수 있다. 찾거나 지나칠 때까지 이어서 받는다
  const seeking = openMissing && nextCursor !== null && items.length > 0 && items[items.length - 1].id > openId;

  useEffect(() => {
    if (seeking && !busy) load(nextCursor);
  }, [seeking, busy, nextCursor, load]);

  useEffect(() => {
    if (scrollToId.current === undefined || scrollToId.current !== openId || !openRow.current) return;
    openRow.current.scrollIntoView({ block: 'start' });
    scrollToId.current = undefined;
  }, [items, loading, openId]);

  return (
    <>
      <div>
        <Field label="처리 상태">
          <select value={status} onChange={(e) => onStatusChange(e.target.value as PendingStatus)} className={FIELD}>
            {(Object.keys(STATUS_LABEL) as PendingStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="사유 필터">
        {(['', ...PENDING_REASONS] as const).map((r) => (
          <button
            key={r || 'ALL'}
            aria-pressed={reason === r}
            onClick={() => {
              setReason(r);
              if (r !== reason) onOpenChange(undefined);
            }}
            className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
              reason === r
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'
            }`}
          >
            {r ? REASON_LABEL[r] : '전체'}
          </button>
        ))}
        <button onClick={() => load(null)} disabled={busy} className={`${SECONDARY} ml-auto`}>
          <RefreshCw className="w-4 h-4" />
          새로 고침
        </button>
      </div>

      {done && (
        <div role="status" className="rounded-xl bg-green-50 border-2 border-green-200 p-4 text-sm text-green-900 flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
          <p className="font-bold">{done.text}</p>
          {done.manifestIds && (
            <span className="ml-auto flex flex-wrap justify-end gap-x-3">
              {done.manifestIds.map((id) => (
                <button key={id} onClick={() => onOpenManifest(id)} className="underline whitespace-nowrap">
                  인계서 #{id} 보기
                </button>
              ))}
            </span>
          )}
        </div>
      )}
      <ErrorNotice error={error} describe={describeWeighingError} />

      {openMissing && !seeking && (
        <p className="text-sm text-gray-600">
          보류 #{openId} 건은 지금 보이는 목록에 없습니다. 이미 처리됐으면 처리 상태를 바꿔 보세요.
        </p>
      )}

      {loading && <Spinner />}
      {!loading && !(error && items.length === 0) && (
        <Card title="보류 큐">
          {items.length === 0 ? (
            <Empty>{reason || status !== 'PENDING' ? '조건에 맞는 보류 건이 없습니다.' : '처리할 보류 건이 없습니다.'}</Empty>
          ) : (
            <ul className="divide-y divide-gray-100" data-testid="pending-list">
              {items.map((p) => {
                const open = p.id === openId;
                return (
                  <li key={p.id} ref={open ? openRow : undefined} className="scroll-mt-24">
                    <button
                      aria-expanded={open}
                      onClick={() => {
                        setDone(null);
                        scrollToId.current = undefined;
                        onOpenChange(open ? undefined : p.id);
                      }}
                      className="w-full py-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-left text-sm hover:bg-gray-50"
                    >
                      <ChevronDown className={`w-4 h-4 text-gray-500 transition-transform ${open ? 'rotate-180' : ''}`} />
                      <span className="text-xs text-gray-500 font-mono">#{p.id}</span>
                      <span className="px-2 py-0.5 rounded-full border text-xs font-bold bg-amber-50 text-amber-800 border-amber-200">
                        {REASON_LABEL[p.reason] ?? p.reason}
                      </span>
                      <span className="font-semibold">{p.plate ?? '번호판 없음'}</span>
                      <span className="text-gray-600">계근기 {p.scaleId === null ? '-' : `#${p.scaleId}`}</span>
                      <span className="text-gray-600 tabular-nums">
                        총 {formatKg(p.grossKg)} · 공차 {formatKg(p.tareKg)}
                      </span>
                      <span className="ml-auto text-xs text-gray-500">{formatDateTime(p.createdAt)}</span>
                    </button>
                    {open &&
                      (p.status === 'PENDING' ? (
                        <PendingActions pending={p} onDone={finish} onReload={() => load(null)} />
                      ) : (
                        <PendingClosed pending={p} onOpenManifest={onOpenManifest} />
                      ))}
                  </li>
                );
              })}
            </ul>
          )}
          {nextCursor && (
            <div className="flex justify-center">
              <button onClick={() => load(nextCursor)} disabled={busy} className={SECONDARY}>
                더 보기
              </button>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
