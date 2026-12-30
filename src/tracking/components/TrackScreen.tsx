import { useEffect, useMemo, useState } from 'react';
import { RouteMap } from '../../dispatch/components/RouteMap';
import { formatMinutes, formatTime } from '../../dispatch/labels';
import { Badge, Stat } from '../../discrepancy/components/shared';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { USE_MOCK } from '../../manifest/manifestApi';
import { Card, Empty, FIELD, Field, MOCK_TOOL, Spinner } from '../../settlement/components/shared';
import { describeTrackingError, formatSpeed, shiftDate, todayKst } from '../labels';
import { mockSummaryDate } from '../mock/trackingMock';
import { getTrack } from '../trackingApi';
import type { TrackResponse } from '../types';
import type { ScreenProps } from './TrackingHome';

const NO_ROUTES: never[] = [];

// 과거 궤적: 날짜와 차량을 고르면 track을 한 번 불러온다(폴링하지 않는다)
export function TrackScreen({
  selection,
  onSelectionChange,
  vehicles,
  vehiclesError,
  onReloadVehicles,
}: ScreenProps & { vehiclesError: unknown; onReloadVehicles: () => void }) {
  const date = selection.trackDate ?? shiftDate(todayKst(), -1);
  const vehicleId = selection.trackVehicleId;
  const [track, setTrack] = useState<TrackResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    setTrack(null);
    setError(null);
    if (vehicleId === undefined) return;
    const abort = new AbortController();
    getTrack(vehicleId, date, abort.signal).then(
      (t) => !abort.signal.aborted && setTrack(t),
      (err) => !abort.signal.aborted && setError(err),
    );
    return () => abort.abort();
  }, [vehicleId, date, retry]);

  const line = useMemo(() => (track ? { points: track.points, ends: true } : null), [track]);
  const summary = track?.summary ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="날짜">
          <input
            type="date"
            value={date}
            max={todayKst()}
            onChange={(e) => e.target.value && onSelectionChange({ trackDate: e.target.value })}
            className={FIELD}
          />
        </Field>
        <Field label="차량">
          <select
            value={vehicleId ?? ''}
            onChange={(e) => onSelectionChange({ trackVehicleId: e.target.value ? Number(e.target.value) : undefined })}
            className={FIELD}
          >
            <option value="">차량을 고르세요</option>
            {(vehicles ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {v.plate} ({v.transporter.name})
              </option>
            ))}
          </select>
        </Field>
        {USE_MOCK && (
          <button className={`${MOCK_TOOL} mb-1.5`} onClick={() => onSelectionChange({ trackDate: mockSummaryDate() })}>
            목: 요약만 남은 날 ({mockSummaryDate()})
          </button>
        )}
      </div>

      <ErrorNotice error={vehiclesError} describe={describeTrackingError} reloadLabel="차량 다시 불러오기" onReload={onReloadVehicles} />
      <ErrorNotice error={error} describe={describeTrackingError} reloadLabel="다시 불러오기" onReload={() => setRetry((n) => n + 1)} />

      {vehicleId === undefined ? (
        <Empty>날짜와 차량을 고르면 이동 경로를 보여 줍니다.</Empty>
      ) : error ? null : !track ? (
        <Spinner />
      ) : track.points.length === 0 ? (
        <Empty>이 날짜에는 이 차량의 위치 기록이 없습니다.</Empty>
      ) : (
        <Card>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            {track.source === 'SUMMARY' ? (
              <Badge className="bg-amber-50 text-amber-800 border-amber-200">요약 경로(30초 간격)</Badge>
            ) : (
              <Badge className="bg-sky-50 text-sky-700 border-sky-200">원본 경로 · {track.points.length.toLocaleString()}점</Badge>
            )}
            {summary && (
              <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <Stat label="이동 거리">{summary.distanceKm.toLocaleString('ko-KR', { maximumFractionDigits: 1 })} km</Stat>
                <Stat label="운행 시간">
                  {formatMinutes(Math.round((Date.parse(summary.lastAt) - Date.parse(summary.firstAt)) / 60_000))} (
                  {formatTime(summary.firstAt)}~{formatTime(summary.lastAt)})
                </Stat>
                <Stat label="최고 속도">{formatSpeed(summary.maxSpeedKmh)}</Stat>
                <Stat label="원본 점 수">{summary.pointCount.toLocaleString()}개</Stat>
              </dl>
            )}
          </div>
          <RouteMap
            routes={NO_ROUTES}
            selectedId={null}
            track={line}
            fitKey={`${track.vehicleId}-${track.date}`}
            className="h-[420px] lg:h-[560px]"
          />
        </Card>
      )}
    </div>
  );
}
