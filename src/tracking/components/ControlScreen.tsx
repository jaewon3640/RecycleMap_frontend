import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapPinOff, RefreshCw, X } from 'lucide-react';
import { listDispatches } from '../../dispatch/dispatchApi';
import { RouteMap, type RouteLine, type TrackLine, type VehicleMarker } from '../../dispatch/components/RouteMap';
import { DISPATCH_STATUS_LABEL, DISPATCH_STATUS_STYLE, formatTime, routeColor } from '../../dispatch/labels';
import type { DispatchProcessor, LatLng } from '../../dispatch/types';
import { Badge, LINK, Stat } from '../../discrepancy/components/shared';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { StatusBadge } from '../../manifest/components/StatusBadge';
import { STATUS_COLOR, STATUS_LABEL } from '../../manifest/labels';
import { USE_MOCK } from '../../manifest/manifestApi';
import { MANIFEST_STATUSES, type ManifestStatus } from '../../manifest/types';
import { Card, FIELD, Field, MOCK_TOOL, SECONDARY, Spinner } from '../../settlement/components/shared';
import {
  POLL_MS,
  describeTrackingError,
  formatAgo,
  formatClock,
  formatSpeed,
  isTrackingDisabled,
  needsPickup,
  todayKst,
} from '../labels';
import { trackingMock } from '../mock/trackingMock';
import { getControl, getTrack, listPositions } from '../trackingApi';
import type { ControlDispatch, ControlStop, TrackPoint, VehiclePosition } from '../types';
import { usePolling, type PollTask } from '../usePolling';
import type { ScreenProps } from './TrackingHome';

const STALE_COLOR = '#9ca3af';

// 위치추적이 꺼지면 control 대신 GET /api/dispatches로 채운다(§3b-8). 그 응답에는 인계서 상태가 없다.
type ViewStop = Omit<ControlStop, 'manifestStatus'> & { manifestStatus: ManifestStatus | null };
type ViewDispatch = Omit<ControlDispatch, 'stops'> & { stops: ViewStop[]; processor: DispatchProcessor | null };

interface Snapshot {
  date: string;
  enabled: boolean;
  dispatches: ViewDispatch[];
  positions: VehiclePosition[];
  receivedAt: number;
}

const EMPTY: Snapshot = { date: '', enabled: true, dispatches: [], positions: [], receivedAt: 0 };

// 같은 자리의 정지점은 지도에서 한 점으로 겹친다. 하나라도 남았으면 남은 쪽의 색을 보여 준다.
function stopColor(stops: ViewStop[], stop: ViewStop): string | undefined {
  if (stop.manifestStatus === null) return undefined;
  const here = stops.filter((s) => s.lat === stop.lat && s.lng === stop.lng);
  const waiting = here.find((s) => s.manifestStatus !== null && needsPickup(s.manifestStatus));
  return STATUS_COLOR[(waiting ?? here[here.length - 1]).manifestStatus ?? stop.manifestStatus];
}

export function ControlScreen({
  selection,
  onSelectionChange,
  vehicles,
  onOpenManifest,
}: ScreenProps & { onOpenManifest: (id: number) => void }) {
  const chosen = selection.date;
  const selectedId = selection.vehicleId ?? null;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [retry, setRetry] = useState(0);

  const [showTrack, setShowTrack] = useState(false);
  const [track, setTrack] = useState<{ vehicleId: number; points: TrackPoint[] } | null>(null);
  const [trackError, setTrackError] = useState<unknown>(null);
  const [trackRetry, setTrackRetry] = useState(0);

  const poll = useCallback<PollTask>(
    async ({ signal, resumed }) => {
      const today = todayKst();
      const date = chosen ?? today;
      // 위치는 "지금" 값뿐이라 오늘을 볼 때만 부른다
      const [control, positions] = await Promise.allSettled([
        getControl(date, signal),
        date === today ? listPositions(signal) : Promise.resolve([]),
      ]);
      if (signal.aborted) return false;

      const failed = [control, positions].flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
      if (failed.some(isTrackingDisabled)) {
        try {
          const dispatches = await listDispatches({ date });
          if (signal.aborted) return false;
          setSnapshot({
            date,
            enabled: false,
            positions: [],
            receivedAt: Date.now(),
            dispatches: dispatches.map((d) => ({
              dispatchId: d.id,
              vehicleId: d.vehicle.id,
              plate: d.vehicle.plate,
              status: d.status,
              stops: d.stops.map((s) => ({ ...s, manifestStatus: null })),
              processor: d.processor,
            })),
          });
          setError(null);
        } catch (err) {
          if (signal.aborted) return false;
          setSnapshot({ ...EMPTY, date, enabled: false });
          setError(err);
        }
        return false; // 서버 설정이라 금방 바뀌지 않는다. 다시 확인 버튼이나 창 복귀 때만 다시 묻는다
      }

      // 한쪽만 실패하면 그쪽은 마지막으로 받은 값을 둔다
      setSnapshot((prev) => {
        const last = prev && prev.date === date && prev.enabled ? prev : { ...EMPTY, date };
        if (failed.length === 2) return prev?.date === date ? prev : last;
        return {
          ...last,
          dispatches:
            control.status === 'fulfilled'
              ? control.value.dispatches.map((d) => ({ ...d, processor: null }))
              : last.dispatches,
          positions: positions.status === 'fulfilled' ? positions.value : last.positions,
          receivedAt: failed.length === 0 ? Date.now() : last.receivedAt,
        };
      });
      setError(failed[0] ?? null);

      // 겹쳐 그린 궤적은 다시 받지 않고 새 위치를 끝에 붙인다. 숨겨졌던 동안의 빈 구간만 다시 받는다
      if (positions.status === 'fulfilled') {
        setTrack((prev) => {
          const p = prev && positions.value.find((x) => x.vehicleId === prev.vehicleId);
          const end = prev?.points[prev.points.length - 1];
          if (!prev || !p || (end && Date.parse(p.recordedAt) <= Date.parse(end.recordedAt))) return prev;
          return { ...prev, points: [...prev.points, p] };
        });
      }
      if (resumed) setTrackRetry((n) => n + 1);
      return true;
    },
    // retry는 다시 확인 버튼이 바로 한 번 더 부르게 한다
    [chosen, retry],
  );
  usePolling(poll, POLL_MS);

  const date = chosen ?? todayKst();
  const isToday = date === todayKst();
  const view = snapshot?.date === date ? snapshot : null;
  const enabled = view?.enabled ?? true;
  const wantTrack = showTrack && selectedId !== null && isToday && enabled;

  // 다른 차량이나 날짜로 바꾸면 앞 궤적을 지운다. 다시 받는 동안(trackRetry)에는 그대로 둔다
  useEffect(() => setTrack(null), [wantTrack, selectedId, date]);
  useEffect(() => {
    if (!wantTrack || selectedId === null) return;
    const abort = new AbortController();
    setTrackError(null);
    getTrack(selectedId, date, abort.signal).then(
      (t) => !abort.signal.aborted && setTrack({ vehicleId: selectedId, points: t.points }),
      (err) => !abort.signal.aborted && setTrackError(err),
    );
    return () => abort.abort();
  }, [wantTrack, selectedId, date, trackRetry]);

  const vehicleIds = useMemo(() => (vehicles ?? []).map((v) => v.id), [vehicles]);
  const { dispatches, positions } = view ?? EMPTY;
  const now = view?.receivedAt ?? 0;

  const selectedDispatch = dispatches.find((d) => d.vehicleId === selectedId) ?? null;
  const selectedPosition = positions.find((p) => p.vehicleId === selectedId) ?? null;

  const routes: RouteLine[] = useMemo(
    () =>
      dispatches
        .filter((d) => d.stops.length > 0)
        .map((d) => ({
          dispatch: {
            id: d.dispatchId,
            vehicle: { plate: d.plate },
            stops: d.stops.map((s) => ({ lat: s.lat, lng: s.lng, seq: s.seq, color: stopColor(d.stops, s) })),
            processor: d.processor,
          },
          depot: vehicles?.find((v) => v.id === d.vehicleId)?.depot ?? null,
          color: routeColor(d.vehicleId, vehicleIds),
        })),
    [dispatches, vehicles, vehicleIds],
  );

  const markers: VehicleMarker[] = useMemo(
    () =>
      positions.map((p) => ({
        id: p.vehicleId,
        lat: p.lat,
        lng: p.lng,
        heading: p.heading,
        label: p.stale ? `${p.plate} · ${formatAgo(p.recordedAt, now)}` : p.plate,
        color: p.stale ? STALE_COLOR : routeColor(p.vehicleId, vehicleIds),
        selected: p.vehicleId === selectedId,
      })),
    [positions, now, vehicleIds, selectedId],
  );

  const trackLine: TrackLine | null = useMemo(
    () => (track ? { points: track.points as LatLng[], ends: false } : null),
    [track],
  );

  // 위치나 배차가 있는 차량 목록. 지도 마커를 누르는 것과 같은 일을 한다
  const rows = useMemo(() => {
    const byId = new Map<number, { id: number; plate: string; position: VehiclePosition | null }>();
    dispatches.forEach((d) => byId.set(d.vehicleId, { id: d.vehicleId, plate: d.plate, position: null }));
    positions.forEach((p) => byId.set(p.vehicleId, { id: p.vehicleId, plate: p.plate, position: p }));
    return [...byId.values()].sort((a, b) => a.id - b.id);
  }, [dispatches, positions]);
  const selectedRow = rows.find((r) => r.id === selectedId) ?? null;

  const select = (id: number | null) => onSelectionChange({ vehicleId: id ?? undefined });
  const nextStop = selectedDispatch?.stops.find((s) => s.manifestStatus !== null && needsPickup(s.manifestStatus)) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="날짜">
          <input
            type="date"
            value={date}
            onChange={(e) => {
              if (!e.target.value) return;
              onSelectionChange({ date: e.target.value === todayKst() ? undefined : e.target.value });
            }}
            className={FIELD}
          />
        </Field>
        <p className="text-xs text-gray-500 pb-2.5" data-testid="updated-at">
          {view && view.receivedAt > 0 && `${formatClock(view.receivedAt)} 갱신`}
          {view && enabled && ' · 5초마다 새로 고침'}
        </p>
        {USE_MOCK && (
          <button
            className={`${MOCK_TOOL} ml-auto mb-1.5`}
            onClick={() => {
              trackingMock.setDisabled(!trackingMock.isDisabled());
              setRetry((n) => n + 1);
            }}
          >
            목: 위치추적 {enabled ? '끄기 (503)' : '켜기'}
          </button>
        )}
      </div>

      {!enabled && (
        <div role="status" className="rounded-xl bg-amber-50 border-2 border-amber-200 p-4 text-sm text-amber-900 flex flex-wrap items-center gap-3">
          <MapPinOff className="w-5 h-5 flex-shrink-0" />
          <div className="flex-1 min-w-[12rem]">
            <p className="font-bold">위치추적 꺼짐</p>
            <p>차량 위치와 정지점 상태는 볼 수 없고, 배차 경로만 보여 줍니다.</p>
          </div>
          <button onClick={() => setRetry((n) => n + 1)} className={SECONDARY}>
            <RefreshCw className="w-4 h-4" />
            다시 확인
          </button>
        </div>
      )}
      <ErrorNotice error={error} describe={describeTrackingError} reloadLabel="다시 불러오기" onReload={() => setRetry((n) => n + 1)} />
      {!!error && view && view.receivedAt > 0 && (
        <p className="text-xs text-gray-500">아래는 {formatClock(view.receivedAt)}까지 받은 값입니다.</p>
      )}

      {!view ? (
        <Spinner />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] items-start">
          <Card>
            <RouteMap
              routes={routes}
              selectedId={selectedDispatch && selectedDispatch.stops.length > 0 ? selectedDispatch.dispatchId : null}
              vehicles={markers}
              track={trackLine}
              onVehicleClick={select}
              fitKey={`${view.date}-${view.enabled}`} // 꺼지면 처리시설까지 그리므로 다시 맞춘다
              className="h-[420px] lg:h-[600px]"
            />
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-600">
              {enabled ? (
                <>
                  <span className="font-semibold">정지점</span>
                  {MANIFEST_STATUSES.map((s) => (
                    <span key={s} className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ background: STATUS_COLOR[s] }} />
                      {STATUS_LABEL[s]}
                    </span>
                  ))}
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm" style={{ background: STALE_COLOR }} />
                    신호 끊긴 차량
                  </span>
                </>
              ) : (
                <span>정지점은 차량 색으로 보여 줍니다.</span>
              )}
            </div>
            {enabled && !isToday && (
              <p className="text-xs text-gray-500">차량 위치는 오늘 날짜에서만 보여 줍니다. 지난 이동은 과거 궤적에서 확인하세요.</p>
            )}
          </Card>

          <div className="space-y-4">
            {selectedRow && (
              <aside aria-label="차량 정보" className="bg-white rounded-2xl border-2 border-gray-900 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <h2 className="font-bold text-gray-900">{selectedRow.plate}</h2>
                  {selectedPosition?.stale && (
                    <Badge className="bg-gray-100 text-gray-600 border-gray-200">
                      신호 끊김 · {formatAgo(selectedPosition.recordedAt, now)}
                    </Badge>
                  )}
                  <button onClick={() => select(null)} aria-label="닫기" className="ml-auto p-1 rounded-full hover:bg-gray-100">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <Stat label="속도">{selectedPosition ? formatSpeed(selectedPosition.speedKmh) : '위치 없음'}</Stat>
                  <Stat label="마지막 위치">{selectedPosition ? formatAgo(selectedPosition.recordedAt, now) : '-'}</Stat>
                  <Stat label="배차">
                    {selectedDispatch ? (
                      <>
                        #{selectedDispatch.dispatchId}{' '}
                        <Badge className={DISPATCH_STATUS_STYLE[selectedDispatch.status]}>
                          {DISPATCH_STATUS_LABEL[selectedDispatch.status]}
                        </Badge>
                      </>
                    ) : (
                      '배차 없음'
                    )}
                  </Stat>
                  {enabled && selectedDispatch && (
                    <Stat label="다음 정지점 ETA">
                      {nextStop ? `${nextStop.seq}번 · ${formatTime(nextStop.eta)}` : '남은 정지점 없음'}
                    </Stat>
                  )}
                </dl>
                {selectedDispatch && selectedDispatch.stops.length > 0 && (
                  <ol className="text-sm divide-y divide-gray-100 border-t border-gray-100">
                    {selectedDispatch.stops.map((s) => (
                      <li key={s.manifestId} className="py-1.5 flex items-center gap-2">
                        <span className="w-5 text-gray-500 tabular-nums">{s.seq}</span>
                        <button onClick={() => onOpenManifest(s.manifestId)} className={LINK}>
                          인계서 #{s.manifestId}
                        </button>
                        <span className="text-gray-500 tabular-nums">{formatTime(s.eta)}</span>
                        <span className="ml-auto">{s.manifestStatus && <StatusBadge status={s.manifestStatus} />}</span>
                      </li>
                    ))}
                  </ol>
                )}
                {selectedDispatch && <p className="text-xs text-gray-500">시각은 배차 계획의 도착 예정입니다.</p>}
                {enabled && isToday && (
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                    <input type="checkbox" checked={showTrack} onChange={(e) => setShowTrack(e.target.checked)} />
                    오늘 궤적 겹쳐 보기 (검은 선)
                    {wantTrack && track && (
                      <span className="text-xs text-gray-500" data-testid="track-count">
                        {track.points.length > 0 ? `${track.points.length.toLocaleString()}점` : '기록 없음'}
                      </span>
                    )}
                  </label>
                )}
                {wantTrack && (
                  <ErrorNotice
                    error={trackError}
                    describe={describeTrackingError}
                    reloadLabel="다시 불러오기"
                    onReload={() => setTrackRetry((n) => n + 1)}
                  />
                )}
              </aside>
            )}

            <Card title={`차량 ${rows.length}대`}>
              {rows.length === 0 ? (
                <p className="text-sm text-gray-500">이 날짜에 보여 줄 차량이 없습니다.</p>
              ) : (
                <ul className="space-y-1">
                  {rows.map((r) => (
                    <li key={r.id}>
                      <button
                        onClick={() => select(r.id)}
                        aria-pressed={r.id === selectedId}
                        className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm text-left hover:bg-gray-50 ${r.id === selectedId ? 'bg-gray-100 font-bold' : ''}`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                          style={{ background: r.position?.stale ? STALE_COLOR : routeColor(r.id, vehicleIds) }}
                        />
                        {r.plate}
                        <span className="ml-auto text-xs text-gray-500 font-normal">
                          {!r.position
                            ? isToday && enabled
                              ? '위치 없음'
                              : ''
                            : r.position.stale
                              ? formatAgo(r.position.recordedAt, now)
                              : formatSpeed(r.position.speedKmh)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
