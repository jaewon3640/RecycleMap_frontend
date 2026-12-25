import { Clock } from 'lucide-react';
import { formatWindow } from '../../manifest/labels';
import type { Dispatch, RouteStop, Vehicle } from '../types';
import { formatMinutes, formatTime, lateMinutes, minuteOfRun, processorLateMinutes, toMinutes } from '../labels';

export interface TimelineRow {
  vehicle: Vehicle; // 근무 시간은 GET /api/vehicles 에만 있다
  dispatch: Dispatch;
  color: string;
}

// 뜻이 고정된 색. 차량 색과 헷갈리지 않게 차량 색은 이름 옆 점에만 쓴다.
const SERVICE = '#2563eb';
const WAIT = '#d97706';
const LATE = '#dc2626';
const WINDOW = '#dbeafe';
const ARRIVAL = '#111827';

// 차량별 가로 막대 타임라인 (§4e). 윗줄은 차량의 하루, 아랫줄은 정지점마다 시간창과 도착·대기·상차.
// 같은 시각이 차량 카드에 글자로도 나온다.
export function RouteTimeline({ rows, selectedId }: { rows: TimelineRow[]; selectedId: number | null }) {
  const shown = selectedId === null ? rows : rows.filter((r) => r.dispatch.id === selectedId);

  // 모든 차량이 같은 시간축을 쓴다
  const points = shown.flatMap(({ vehicle, dispatch }) => [
    toMinutes(vehicle.shiftStart),
    toMinutes(vehicle.shiftEnd),
    ...dispatch.stops.flatMap((s) => [
      toMinutes(s.window.open),
      toMinutes(s.window.close),
      minuteOfRun(s.departure, dispatch.date),
    ]),
    ...(dispatch.processorArrival ? [minuteOfRun(dispatch.processorArrival, dispatch.date)] : []),
  ]);
  const from = Math.floor(Math.min(...points) / 60) * 60;
  const to = Math.ceil(Math.max(...points) / 60) * 60;
  const left = (min: number) => `${((min - from) / (to - from)) * 100}%`;
  const span = (a: number, b: number) => ({ left: left(a), width: `${((b - a) / (to - from)) * 100}%` });
  const hours = shown.length === 0 ? [] : Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);

  return (
    <section
      aria-label="운행 타임라인"
      className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <h2 className="font-bold text-gray-900 flex items-center gap-2">
          <Clock className="w-5 h-5 text-gray-500" />
          운행 타임라인
        </h2>
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-600">
          <Legend color="#9ca3af" label="이동" thin />
          <Legend color={WAIT} label="대기" />
          <Legend color={SERVICE} label="상차" />
          <Legend color={WINDOW} label="시간창" />
          <Legend color="#e5e7eb" label="차량 근무 시간" />
          <Legend color={ARRIVAL} label="처리시설 도착" mark />
          <Legend color={LATE} label="마감·근무 종료보다 늦음" />
        </ul>
      </div>

      {shown.length === 0 ? (
        <p className="text-sm text-gray-400 text-center py-10">이 날짜에 그릴 운행이 없습니다.</p>
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[720px] pr-5 space-y-4">
            <div className="flex">
              <div className="w-40 flex-shrink-0" />
              <div className="relative flex-1 h-4 text-[11px] text-gray-500 tabular-nums">
                {hours.map((h) => (
                  <span key={h} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: left(h) }}>
                    {h / 60}시
                  </span>
                ))}
              </div>
            </div>

            {shown.map(({ vehicle, dispatch, color }) => {
              const shift = [toMinutes(vehicle.shiftStart), toMinutes(vehicle.shiftEnd)] as const;
              const at = (iso: string) => minuteOfRun(iso, dispatch.date);
              const end = dispatch.processorArrival;
              const endLate = end ? processorLateMinutes(end, dispatch.date, vehicle.shiftEnd) : 0;
              const endTitle = end
                ? `${dispatch.processor.name} 도착 ${formatTime(end)}${endLate > 0 ? ` (근무 종료보다 ${formatMinutes(endLate)} 늦음)` : ''}`
                : '';
              const lastStop = dispatch.stops[dispatch.stops.length - 1];
              return (
                <div key={dispatch.id} role="group" aria-label={`${vehicle.plate} 타임라인`}>
                  <div className="flex items-center">
                    <div className="w-40 flex-shrink-0 pr-3">
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
                        {vehicle.plate}
                      </p>
                      <p className="text-[11px] text-gray-500 tabular-nums">
                        근무 {vehicle.shiftStart}~{vehicle.shiftEnd}
                      </p>
                    </div>
                    <Track hours={hours} left={left} className="h-6">
                      <div
                        className="absolute inset-y-0 bg-gray-200/70 border-x-2 border-gray-400"
                        style={span(...shift)}
                        title={`근무 ${vehicle.shiftStart}~${vehicle.shiftEnd}`}
                      />
                      {dispatch.stops.map((s, i) => {
                        const prev = i === 0 ? shift[0] : at(dispatch.stops[i - 1].departure);
                        return (
                          <div
                            key={s.manifestId}
                            className="absolute top-1/2 -mt-px h-0.5 bg-gray-400"
                            style={span(prev, at(s.arrival))}
                          />
                        );
                      })}
                      {dispatch.stops.map((s) => (
                        <StopBars key={s.manifestId} stop={s} at={at} span={span} late={lateMinutes(s, dispatch.date)} showSeq />
                      ))}
                      {end && (
                        <>
                          <div
                            className="absolute top-1/2 -mt-px h-0.5 bg-gray-400"
                            style={span(at(lastStop.departure), at(end))}
                          />
                          <ArrivalMark left={left(at(end))} late={endLate > 0} title={endTitle} />
                        </>
                      )}
                    </Track>
                  </div>

                  <ol className="mt-1 space-y-0.5">
                    {dispatch.stops.map((s) => {
                      const late = lateMinutes(s, dispatch.date);
                      return (
                        <li key={s.manifestId} className="flex items-center" title={describeStop(s, late)}>
                          <span className="w-40 flex-shrink-0 pr-3 text-[11px] text-gray-600 truncate">
                            {s.seq}. {s.emitter.name}
                            {late > 0 && <b className="text-red-600"> {formatMinutes(late)} 늦음</b>}
                          </span>
                          <Track hours={hours} left={left} className="h-3.5">
                            <div
                              className="absolute inset-y-0 rounded-sm"
                              style={{ ...span(toMinutes(s.window.open), toMinutes(s.window.close)), background: WINDOW }}
                            />
                            <StopBars stop={s} at={at} span={span} late={late} />
                          </Track>
                        </li>
                      );
                    })}
                    {end && (
                      <li className="flex items-center" title={endTitle}>
                        <span className="w-40 flex-shrink-0 pr-3 text-[11px] text-gray-600 truncate">
                          {formatTime(end)} {endLate === 0 && dispatch.processor.name} 도착
                          {endLate > 0 && <b className="text-red-600"> {formatMinutes(endLate)} 늦음</b>}
                        </span>
                        <Track hours={hours} left={left} className="h-3.5">
                          <ArrivalMark left={left(at(end))} late={endLate > 0} title={endTitle} />
                        </Track>
                      </li>
                    )}
                  </ol>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {shown.length > 0 && (
        <p className="text-xs text-gray-500">
          막대에 마우스를 올리면 시각이 나옵니다. 차량 줄은 차고 출발부터 처리시설 도착까지입니다.
        </p>
      )}
    </section>
  );
}

function describeStop(s: RouteStop, late: number): string {
  return [
    `${s.seq}. ${s.emitter.name} #${s.manifestId}`,
    `시간창 ${formatWindow(s.window)}`,
    `도착 ${formatTime(s.arrival)}${late > 0 ? ` (${formatMinutes(late)} 늦음)` : ''}`,
    `대기 ${formatMinutes(s.waitMinutes)}`,
    `상차 ${formatTime(s.serviceStart)}`,
    `출발 ${formatTime(s.departure)}`,
  ].join('\n');
}

function Track({
  hours,
  left,
  className,
  children,
}: {
  hours: number[];
  left: (min: number) => string;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`relative flex-1 ${className}`}>
      {hours.map((h) => (
        <div key={h} className="absolute inset-y-0 w-px bg-gray-100" style={{ left: left(h) }} />
      ))}
      {children}
    </div>
  );
}

// 대기(도착~상차 시작)와 상차(상차 시작~출발) 막대
function StopBars({
  stop,
  at,
  span,
  late,
  showSeq = false,
}: {
  stop: RouteStop;
  at: (iso: string) => number;
  span: (a: number, b: number) => { left: string; width: string };
  late: number;
  showSeq?: boolean;
}) {
  const title = describeStop(stop, late);
  return (
    <>
      {stop.waitMinutes > 0 && (
        <div
          data-kind="wait"
          title={title}
          className="absolute inset-y-0.5 rounded-sm"
          style={{ ...span(at(stop.arrival), at(stop.serviceStart)), background: WAIT }}
        />
      )}
      <div
        data-kind="service"
        title={title}
        className="absolute inset-y-0.5 rounded-sm border-l border-white text-white text-[10px] leading-none font-bold flex items-center justify-center overflow-hidden"
        style={{ ...span(at(stop.serviceStart), at(stop.departure)), background: late > 0 ? LATE : SERVICE }}
      >
        {showSeq && stop.seq}
      </div>
    </>
  );
}

// 처리시설 도착: 걸린 시간이 없는 한 시점이라 막대 대신 마름모로 찍는다
function ArrivalMark({ left, late, title }: { left: string; late: boolean; title: string }) {
  return (
    <div
      data-kind="processor-arrival"
      title={title}
      className="absolute top-1/2 w-2.5 h-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-white"
      style={{ left, background: late ? LATE : ARRIVAL }}
    />
  );
}

function Legend({ color, label, thin = false, mark = false }: { color: string; label: string; thin?: boolean; mark?: boolean }) {
  return (
    <li className="flex items-center gap-1">
      <span className={mark ? 'w-2 h-2 mx-1 rotate-45' : `w-4 rounded-sm ${thin ? 'h-0.5' : 'h-2.5'}`} style={{ background: color }} />
      {label}
    </li>
  );
}
