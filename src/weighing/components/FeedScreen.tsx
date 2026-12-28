import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { formatDateTime, formatKg } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { Card, Empty, FIELD, Field, SECONDARY, Spinner } from '../../settlement/components/shared';
import { listFeed, listScales } from '../weighingApi';
import { FEED_RESULTS, type FeedItem, type FeedResult, type PendingStatus, type WeighingScale } from '../types';
import { REASON_LABEL, RESULT_LABEL, RESULT_STYLE, STATUS_LABEL, STATUS_STYLE, describeWeighingError, sumAllocatedKg } from '../labels';
import { AllocationDetail } from './AllocationDetail';

const PAGE_SIZE = 20;
const MAX_SIZE = 100; // 목록 API의 size 상한 (W3)
const REFRESH_MS = 10_000;

interface FeedScreenProps {
  processorId: number;
  refreshKey: number;
  onOpenManifest: (id: number) => void;
  onOpenPending: (id: number, status: PendingStatus) => void;
}

// 계근 수신 현황: 10초마다, 그리고 창으로 돌아올 때 새로 고친다 (계약 §5)
export function FeedScreen({ processorId, refreshKey, onOpenManifest, onOpenPending }: FeedScreenProps) {
  const [scales, setScales] = useState<WeighingScale[]>([]);
  const [scaleId, setScaleId] = useState('');
  const [result, setResult] = useState<FeedResult | ''>('');
  const [openMessageId, setOpenMessageId] = useState<string | null>(null); // 배분 내역을 펼친 행
  const [items, setItems] = useState<FeedItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const inFlight = useRef(false);
  const generation = useRef(0); // 필터가 바뀌면 올려서 앞선 필터의 응답을 버린다
  const shown = useRef(0); // 지금 보이는 행 수. 새로 고쳐도 '더 보기'로 펼친 만큼 유지한다

  useEffect(() => {
    // 계근기 이름과 필터는 부가 정보라 실패해도 목록은 보여 준다
    listScales(processorId).then(setScales).catch(() => setScales([]));
  }, [processorId]);

  // 앞선 요청이 끝나지 않았으면 건너뛴다: 자동 새로 고침이 '더 보기'를 덮어쓰거나 요청이 쌓이지 않게
  const load = useCallback(
    async (cursor: string | null) => {
      if (inFlight.current) return;
      inFlight.current = true;
      const started = generation.current;
      setBusy(true);
      try {
        const size = cursor ? PAGE_SIZE : Math.min(MAX_SIZE, Math.max(PAGE_SIZE, shown.current));
        const page = await listFeed({
          processorId,
          scaleId: scaleId ? Number(scaleId) : undefined,
          result: result || undefined,
          cursor,
          size,
        });
        if (started !== generation.current) return;
        setItems((prev) => {
          const next = cursor ? [...prev, ...page.items] : page.items;
          shown.current = next.length;
          return next;
        });
        setNextCursor(page.nextCursor);
        setUpdatedAt(new Date());
        setError(null);
      } catch (err) {
        if (started === generation.current) setError(err); // 이미 받은 목록은 그대로 둔다
      } finally {
        if (started === generation.current) {
          inFlight.current = false;
          setBusy(false);
          setLoading(false);
        }
      }
    },
    [processorId, scaleId, result],
  );

  // 처음과 필터가 바뀔 때(load가 바뀜): 앞선 요청을 기다리지 않고 첫 쪽부터 다시 받는다
  useEffect(() => {
    generation.current += 1;
    inFlight.current = false;
    shown.current = 0;
    setItems([]);
    setNextCursor(null);
    setLoading(true);
    load(null);
  }, [load]);

  useEffect(() => {
    load(null); // 바로 위에서 이미 요청했으면 건너뛴다
  }, [load, refreshKey]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') load(null);
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  const scaleName = (id: number | null) => {
    if (id === null) return '-';
    const s = scales.find((x) => x.id === id);
    return s ? `${s.name} (#${id})` : `#${id}`;
  };

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="계근기">
            <select value={scaleId} onChange={(e) => setScaleId(e.target.value)} className={FIELD}>
              <option value="">전체 계근기</option>
              {scales.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} (#{s.id})
                </option>
              ))}
            </select>
          </Field>
          <Field label="결과">
            <select value={result} onChange={(e) => setResult(e.target.value as FeedResult | '')} className={FIELD}>
              <option value="">전체 결과</option>
              {FEED_RESULTS.map((r) => (
                <option key={r} value={r}>
                  {RESULT_LABEL[r]}
                </option>
              ))}
            </select>
          </Field>
          <button onClick={() => load(null)} disabled={busy} className={SECONDARY}>
            <RefreshCw className="w-4 h-4" />
            새로 고침
          </button>
          <p className="text-xs text-gray-500 ml-auto">
            10초마다 새로 고칩니다.
            {updatedAt && ` 마지막 갱신 ${updatedAt.toLocaleTimeString('ko-KR')}`}
          </p>
        </div>
      </Card>

      <ErrorNotice error={error} describe={describeWeighingError} />

      {loading ? (
        <Spinner />
      ) : (
        !(error && items.length === 0) && (
          <Card title="최근 계근 수신">
            {items.length === 0 ? (
              <Empty>{scaleId || result ? '조건에 맞는 수신이 없습니다.' : '받은 계근 메시지가 없습니다.'}</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="feed-table">
                  <thead>
                    <tr className="text-xs text-gray-500 border-b border-gray-100 text-left whitespace-nowrap">
                      <th className="font-medium py-2 pr-3">받은 시각</th>
                      <th className="font-medium py-2 pr-3">결과</th>
                      <th className="font-medium py-2 pr-3">차량</th>
                      <th className="font-medium py-2 pr-3">계근기</th>
                      <th className="font-medium py-2 pr-3 text-right">순중량</th>
                      <th className="font-medium py-2 pr-3">계근 시각</th>
                      <th className="font-medium py-2">연결</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((f, i) => {
                      // 몫이 여러 개 = 비례 배분 (§5b-2, 수동 매칭은 §5c-7)
                      const first = f.result === 'MATCHED' || f.result === 'PENDING'; // 처음 받은 행
                      const proportional = first && f.allocations.length > 1;
                      // 매칭된 행은 인계서에 기록된 무게(몫의 합), 아니면 계근기가 보낸 값
                      const netKg = f.allocations.length > 0 ? sumAllocatedKg(f.allocations) : f.netKg;
                      const open = proportional && openMessageId === f.messageId;
                      return (
                        // 중복 행은 messageId가 겹친다. 매칭·보류 행은 유일하므로 새로 고쳐도 펼친 내역이 유지된다
                        <Fragment key={first ? f.messageId : `${f.messageId}-${f.receivedAt}-${i}`}>
                          <tr className="border-b border-gray-50 whitespace-nowrap">
                            <td className="py-2 pr-3 tabular-nums">{formatDateTime(f.receivedAt)}</td>
                            <td className="py-2 pr-3">
                              <span className={`px-2 py-0.5 rounded-full border text-xs font-bold ${RESULT_STYLE[f.result] ?? ''}`}>
                                {RESULT_LABEL[f.result] ?? f.result}
                              </span>
                              {f.pendingStatus && (
                                <span
                                  data-testid="pending-status"
                                  className={`ml-2 px-2 py-0.5 rounded-full border text-xs font-bold ${STATUS_STYLE[f.pendingStatus] ?? ''}`}
                                >
                                  {STATUS_LABEL[f.pendingStatus] ?? f.pendingStatus}
                                </span>
                              )}
                              {proportional && (
                                <button
                                  aria-expanded={open}
                                  onClick={() => setOpenMessageId(open ? null : f.messageId)}
                                  className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-bold bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100"
                                >
                                  비례 배분 {f.allocations.length}건
                                  <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
                                </button>
                              )}
                              {f.reason && (
                                <span className="ml-2 text-xs text-gray-600">{REASON_LABEL[f.reason] ?? f.reason}</span>
                              )}
                            </td>
                            <td className="py-2 pr-3 font-semibold">{f.plate ?? '-'}</td>
                            <td className="py-2 pr-3">{scaleName(f.scaleId)}</td>
                            <td className="py-2 pr-3 text-right tabular-nums">
                              {formatKg(netKg)}
                              {proportional && <span className="block text-xs text-gray-500">트럭 전체</span>}
                            </td>
                            <td className="py-2 pr-3 text-gray-600 tabular-nums">{formatDateTime(f.measuredAt)}</td>
                            <td className="py-2">
                              {f.manifestIds.length > 0 && (
                                <span className="inline-flex gap-2">
                                  {f.manifestIds.map((id) => (
                                    <button key={id} onClick={() => onOpenManifest(id)} className="underline">
                                      인계서 #{id}
                                    </button>
                                  ))}
                                </span>
                              )}
                              {f.result === 'PENDING' && f.manifestIds.length > 0 && (
                                <span className="ml-1 mr-2 text-xs text-gray-500">(수동 매칭)</span>
                              )}
                              {/* 매칭 완료 건도 보류 큐에서 처리 결과를 볼 수 있게 인계서 옆에 함께 둔다 */}
                              {f.pendingId !== null && (f.result === 'PENDING' || f.manifestIds.length === 0) && (
                                <button
                                  onClick={() => onOpenPending(f.pendingId!, f.pendingStatus ?? 'PENDING')}
                                  className="underline"
                                >
                                  보류 #{f.pendingId}
                                </button>
                              )}
                              {f.manifestIds.length === 0 && f.pendingId === null && '-'}
                            </td>
                          </tr>
                          {open && (
                            <tr>
                              <td colSpan={7} className="pb-3">
                                <AllocationDetail allocations={f.allocations} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {nextCursor && (
              <div className="flex justify-center">
                <button onClick={() => load(nextCursor)} disabled={busy} className={SECONDARY}>
                  더 보기
                </button>
              </div>
            )}
          </Card>
        )
      )}
    </>
  );
}
