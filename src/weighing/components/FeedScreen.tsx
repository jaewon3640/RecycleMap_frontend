import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { formatDateTime, formatKg } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { Card, Empty, FIELD, Field, SECONDARY, Spinner } from '../../settlement/components/shared';
import { listFeed, listScales } from '../weighingApi';
import type { FeedItem, WeighingScale } from '../types';
import { REASON_LABEL, RESULT_LABEL, RESULT_STYLE, describeWeighingError } from '../labels';

const PAGE_SIZE = 20;
const MAX_SIZE = 100; // 목록 API의 size 상한 (W3)
const REFRESH_MS = 10_000;

interface FeedScreenProps {
  processorId: number;
  refreshKey: number;
  onOpenManifest: (id: number) => void;
  onOpenPending: (id: number) => void;
}

// 계근 수신 현황: 10초마다, 그리고 창으로 돌아올 때 새로 고친다 (계약 §5)
export function FeedScreen({ processorId, refreshKey, onOpenManifest, onOpenPending }: FeedScreenProps) {
  const [scales, setScales] = useState<WeighingScale[]>([]);
  const [scaleId, setScaleId] = useState('');
  const [items, setItems] = useState<FeedItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const inFlight = useRef(false);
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
      setBusy(true);
      try {
        const size = cursor ? PAGE_SIZE : Math.min(MAX_SIZE, Math.max(PAGE_SIZE, shown.current));
        const page = await listFeed({ processorId, cursor, size });
        setItems((prev) => {
          const next = cursor ? [...prev, ...page.items] : page.items;
          shown.current = next.length;
          return next;
        });
        setNextCursor(page.nextCursor);
        setUpdatedAt(new Date());
        setError(null);
      } catch (err) {
        setError(err); // 이미 받은 목록은 그대로 둔다
      } finally {
        inFlight.current = false;
        setBusy(false);
        setLoading(false);
      }
    },
    [processorId],
  );

  useEffect(() => {
    load(null);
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

  const visible = scaleId ? items.filter((i) => i.scaleId === Number(scaleId)) : items;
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
            {visible.length === 0 ? (
              <Empty>{scaleId ? '불러온 목록에 이 계근기의 수신이 없습니다.' : '받은 계근 메시지가 없습니다.'}</Empty>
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
                    {visible.map((f, i) => (
                      // 중복 수신은 messageId가 같아서 messageId만으로는 key가 겹친다
                      <tr key={`${f.messageId}-${f.receivedAt}-${i}`} className="border-b border-gray-50 whitespace-nowrap">
                        <td className="py-2 pr-3 tabular-nums">{formatDateTime(f.receivedAt)}</td>
                        <td className="py-2 pr-3">
                          <span className={`px-2 py-0.5 rounded-full border text-xs font-bold ${RESULT_STYLE[f.result] ?? ''}`}>
                            {RESULT_LABEL[f.result] ?? f.result}
                          </span>
                          {f.reason && <span className="ml-2 text-xs text-gray-600">{REASON_LABEL[f.reason] ?? f.reason}</span>}
                        </td>
                        <td className="py-2 pr-3 font-semibold">{f.plate ?? '-'}</td>
                        <td className="py-2 pr-3">{scaleName(f.scaleId)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{formatKg(f.netKg)}</td>
                        <td className="py-2 pr-3 text-gray-600 tabular-nums">{formatDateTime(f.measuredAt)}</td>
                        <td className="py-2">
                          {f.manifestId !== null ? (
                            <button onClick={() => onOpenManifest(f.manifestId!)} className="underline">
                              인계서 #{f.manifestId}
                            </button>
                          ) : f.pendingId !== null ? (
                            <button onClick={() => onOpenPending(f.pendingId!)} className="underline">
                              보류 #{f.pendingId}
                            </button>
                          ) : (
                            '-'
                          )}
                          {f.result === 'PENDING' && f.manifestId !== null && (
                            <span className="ml-1 text-xs text-gray-500">(수동 매칭)</span>
                          )}
                        </td>
                      </tr>
                    ))}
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
