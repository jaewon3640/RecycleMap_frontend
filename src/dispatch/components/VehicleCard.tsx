import { CheckCircle2, MapPin, Plus, Truck, X } from 'lucide-react';
import { formatKg, formatWindow } from '../../manifest/labels';
import { USE_MOCK } from '../../manifest/manifestApi';
import type { Dispatch, Vehicle } from '../types';
import { DISPATCH_STATUS_LABEL, DISPATCH_STATUS_STYLE, formatKm, formatMinutes, formatTime, lateMinutes, processorLateMinutes } from '../labels';

interface VehicleCardProps {
  vehicle: Vehicle;
  dispatch: Dispatch | null;
  color: string;
  isAdmin: boolean;
  selected: boolean;
  busy: boolean;
  processorName: string | null; // 배차 만들기에 쓸 처리 회사
  onSelect: () => void;
  onCreate: () => void;
  onRemoveStop: (manifestId: number) => void;
  onConfirm: () => void;
  onOpenManifest: (id: number) => void;
  onSimulateConcurrent: () => void;
}

export function VehicleCard({
  vehicle,
  dispatch,
  color,
  isAdmin,
  selected,
  busy,
  processorName,
  onSelect,
  onCreate,
  onRemoveStop,
  onConfirm,
  onOpenManifest,
  onSimulateConcurrent,
}: VehicleCardProps) {
  const cap = vehicle.capacityKg;
  const kg = dispatch?.assignedKg ?? 0;
  const pct = cap > 0 ? Math.min(100, (kg / cap) * 100) : 0;
  const editable = dispatch?.status === 'PLANNED';
  const arrival = dispatch?.processorArrival ?? null;
  const arrivalLate = dispatch && arrival ? processorLateMinutes(arrival, dispatch.date, vehicle.shiftEnd) : 0;
  // 시간창을 끄고 짠 배차도 시각은 실제 시간창으로 잰다. 넣기는 경로 전체를 검사하므로(§4f-6) 이미 늦으면 거의 거절된다
  const hasLate = dispatch ? arrivalLate > 0 || dispatch.stops.some((s) => lateMinutes(s, dispatch.date) > 0) : false;

  return (
    <section
      aria-label={`차량 ${vehicle.plate}`}
      className={`bg-white rounded-2xl border-2 shadow-sm flex flex-col ${selected ? 'border-gray-900' : 'border-gray-100'}`}
    >
      <header className="p-4 border-b border-gray-100 space-y-3">
        <div className="flex items-center gap-2">
          <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: color }} />
          <Truck className="w-4 h-4 text-gray-500" />
          <span className="font-bold text-gray-900">{vehicle.plate}</span>
          <span className="text-xs text-gray-500 truncate">{vehicle.transporter.name}</span>
          <span className="ml-auto">
            {dispatch ? (
              <span
                className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold border ${DISPATCH_STATUS_STYLE[dispatch.status]}`}
              >
                {DISPATCH_STATUS_LABEL[dispatch.status]}
              </span>
            ) : (
              <span className="text-xs text-gray-400">배차 없음</span>
            )}
          </span>
        </div>

        <div>
          <div className="flex justify-between text-xs text-gray-600 mb-1">
            <span>
              적재 {formatKg(kg)} / {formatKg(cap)}
            </span>
            <span className="font-semibold">{Math.round(pct)}%</span>
          </div>
          <div
            className="h-2.5 bg-gray-100 rounded-full overflow-hidden"
            role="progressbar"
            aria-valuenow={Math.round(pct)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={`h-full rounded-full ${pct >= 95 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-green-500'}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <p className="text-xs text-gray-500">
          근무 {vehicle.shiftStart}~{vehicle.shiftEnd}
        </p>
        {dispatch && (
          <div className="flex items-center gap-3 text-xs text-gray-500">
            <span>배차 #{dispatch.id}</span>
            <span>총 {formatKm(dispatch.totalMeters)}</span>
            <span>정지점 {dispatch.stops.length}곳</span>
            <span className="truncate">→ {dispatch.processor.name}</span>
          </div>
        )}
      </header>

      <div className="flex-1 p-3">
        {editable && hasLate && (
          <p role="note" className="mb-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            시간창이나 근무 시간을 넘긴 배차입니다. 늦는 곳이 남아 있으면 새로 넣기가 거절될 수 있습니다. 정지점을 빼거나
            시간창을 켜고 다시 자동 배차하세요.
          </p>
        )}
        {!dispatch ? (
          <div className="text-center py-6 space-y-3">
            <p className="text-sm text-gray-400">이 날짜에 배차가 없습니다.</p>
            <button
              onClick={onCreate}
              disabled={busy || !processorName}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border-2 border-dashed border-gray-300 text-sm font-semibold text-gray-600 hover:border-green-400 disabled:opacity-50"
              title={processorName ? `${processorName}(으)로 가는 빈 배차를 만듭니다` : '처리 회사를 먼저 고르세요'}
            >
              <Plus className="w-4 h-4" />
              배차 만들기{processorName ? ` (${processorName})` : ''}
            </button>
          </div>
        ) : dispatch.stops.length === 0 ? (
          <p className="text-sm text-gray-400 text-center py-6">정지점이 없습니다. 미배정 건을 넣으세요.</p>
        ) : (
          <ol className="space-y-1.5">
            {dispatch.stops.map((s) => (
              <li key={s.manifestId} className="flex items-center gap-2 text-sm rounded-lg px-2 py-1.5 hover:bg-gray-50">
                <span
                  className="w-6 h-6 rounded-full text-white text-xs font-bold flex items-center justify-center flex-shrink-0"
                  style={{ background: color }}
                >
                  {s.seq}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-gray-800 truncate">{s.emitter.name}</span>
                    <button
                      onClick={() => onOpenManifest(s.manifestId)}
                      className="text-xs text-gray-400 font-mono underline hover:text-gray-700"
                      title="인계서 상세"
                    >
                      #{s.manifestId}
                    </button>
                  </div>
                  <div className="text-xs text-gray-500">
                    {formatKg(s.declaredKg)} · 시간창 {formatWindow(s.window)}
                  </div>
                  <div className="text-xs text-gray-500">
                    도착 {formatTime(s.arrival)}
                    {s.waitMinutes > 0 && (
                      <span className="font-semibold text-amber-700"> · 대기 {formatMinutes(s.waitMinutes)}</span>
                    )}
                    {' · '}상차 {formatTime(s.serviceStart)}~{formatTime(s.departure)}
                    {lateMinutes(s, dispatch.date) > 0 && (
                      <span className="font-semibold text-red-600"> · {formatMinutes(lateMinutes(s, dispatch.date))} 늦음</span>
                    )}
                  </div>
                </div>
                {editable && (
                  <button
                    onClick={() => onRemoveStop(s.manifestId)}
                    disabled={busy}
                    className="p-1 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-50"
                    aria-label={`#${s.manifestId} 빼기`}
                    title="정지점 빼기"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </li>
            ))}
            {arrival && (
              <li className="px-2 py-1.5 text-xs text-gray-500">
                {dispatch.processor.name} 도착 {formatTime(arrival)}
                {arrivalLate > 0 && (
                  <span className="font-semibold text-red-600"> · 근무 종료보다 {formatMinutes(arrivalLate)} 늦음</span>
                )}
              </li>
            )}
          </ol>
        )}
      </div>

      {dispatch && (
        <footer className="p-3 border-t border-gray-100 flex flex-wrap items-center gap-2">
          <button
            onClick={onSelect}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-semibold border ${
              selected ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-200 hover:border-gray-400'
            }`}
          >
            <MapPin className="w-4 h-4" />
            지도
          </button>
          {isAdmin && editable && (
            <button
              onClick={onConfirm}
              disabled={busy || dispatch.stops.length === 0}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
              title={dispatch.stops.length === 0 ? '정지점이 없으면 확정할 수 없습니다' : '확정하면 인계서가 배차 완료로 바뀝니다'}
            >
              <CheckCircle2 className="w-4 h-4" />
              확정
            </button>
          )}
          {USE_MOCK && editable && (
            <button
              onClick={onSimulateConcurrent}
              className="ml-auto text-xs text-gray-400 underline hover:text-gray-600"
              title="목 확인용: 다른 사용자가 먼저 바꾼 것처럼 version만 올립니다"
            >
              동시 수정 흉내(→409)
            </button>
          )}
        </footer>
      )}
    </section>
  );
}
