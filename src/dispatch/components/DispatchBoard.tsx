import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, CheckCircle2, Inbox, Play, RefreshCw, Route } from 'lucide-react';
import type { Company, ManifestSummary, ManifestUser } from '../../manifest/types';
import { formatKg, formatPickupDate, formatWindow } from '../../manifest/labels';
import { listCompanies } from '../../manifest/manifestApi';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import {
  addStop,
  confirmDispatch,
  createDispatch,
  listDispatches,
  listUnassigned,
  listVehicles,
  planDispatches,
  removeStop,
} from '../dispatchApi';
import { dispatchMock } from '../mock/dispatchMock';
import type { Dispatch, PlanResponse, Vehicle } from '../types';
import { describeConfirmError, describeDispatchError, formatKm, formatMinutes, routeColor, todayString } from '../labels';
import { VehicleCard } from './VehicleCard';
import { RouteMap, type RouteLine } from './RouteMap';
import { RouteTimeline, type TimelineRow } from './RouteTimeline';

// 사용자가 고른 날짜·처리 회사. 다른 화면에 갔다 와도 유지되도록 App이 들고 있는다. 고르지 않았으면 비어 있다.
export interface BoardSelection {
  date?: string;
  processorId?: number;
}

interface DispatchBoardProps {
  user: ManifestUser;
  selection: BoardSelection;
  onSelectionChange: (selection: BoardSelection) => void;
  onOpenManifest: (id: number) => void;
}

// 배차 보드 (날짜 × 차량). ADMIN은 전체 차량, 운반자는 자기 회사 차량만(서버가 걸러 준다).
// 권한 규칙은 서버가 판단하고, 화면은 역할로 버튼만 숨긴다(자동 배차·확정 = ADMIN).
export function DispatchBoard({ user, selection, onSelectionChange, onOpenManifest }: DispatchBoardProps) {
  const isAdmin = user.role === 'ADMIN';
  const [date, setDate] = useState(() => selection.date ?? todayString());
  const [processors, setProcessors] = useState<Company[]>([]);
  const [processorId, setProcessorId] = useState<number | null>(selection.processorId ?? null);

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [dispatches, setDispatches] = useState<Dispatch[]>([]);
  const [unassigned, setUnassigned] = useState<ManifestSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  const [confirmFailed, setConfirmFailed] = useState(false); // 같은 NOTHING_TO_DISPATCH라도 확정과 자동 배차의 안내가 다르다
  const [notice, setNotice] = useState<{ text: string; manifestIds: number[] } | null>(null);

  const [planVehicleIds, setPlanVehicleIds] = useState<number[] | null>(null); // null = 모든 차량
  const [timeWindows, setTimeWindows] = useState(true); // §4e 시간창 적용(기본 켬)
  const [planResult, setPlanResult] = useState<(PlanResponse & { usedTimeWindows: boolean }) | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // 미배정 건별 넣을 배차·위치
  const [targets, setTargets] = useState<Record<number, { dispatchId: string; seq: string }>>({});

  const requestSeq = useRef(0);

  useEffect(() => {
    listCompanies('PROCESSOR')
      .then((cs) => {
        setProcessors(cs);
        setProcessorId((prev) => prev ?? cs[0]?.id ?? null);
      })
      .catch(setLoadError);
  }, []);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const [vs, ds, us] = await Promise.all([
        listVehicles(),
        listDispatches({ date }),
        processorId === null ? Promise.resolve([]) : listUnassigned(processorId, date),
      ]);
      if (seq !== requestSeq.current) return;
      setVehicles(vs);
      setDispatches(ds);
      setUnassigned(us);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setLoadError(err);
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [date, processorId]);

  useEffect(() => {
    load();
  }, [load]);

  // 조회 중에는 수정 버튼도 막는다. 조회 응답이 늦게 와서 방금 수정한 결과를 덮지 않게 한다.
  const locked = busy || loading;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  // 창이 다시 보이면 자동으로 다시 불러온다. 이미 조회·수정 중이면 건너뛴다.
  // focus는 확정 확인창을 닫을 때도 올 수 있어 visibilitychange만 듣는다.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !lockedRef.current) load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  // 날짜가 바뀌면 이전 날짜의 결과·선택은 버린다
  useEffect(() => {
    setPlanResult(null);
    setSelectedId(null);
    setNotice(null);
    setActionError(null);
  }, [date]);

  const reload = () => {
    setActionError(null);
    load();
  };

  const vehicleIds = useMemo(() => vehicles.map((v) => v.id), [vehicles]);
  const dispatchByVehicle = useMemo(() => {
    const m = new Map<number, Dispatch>();
    dispatches.forEach((d) => m.set(d.vehicle.id, d));
    return m;
  }, [dispatches]);

  const routes: RouteLine[] = useMemo(
    () =>
      dispatches
        .filter((d) => d.stops.length > 0)
        .map((d) => ({
          dispatch: d,
          depot: d.vehicle.depot ?? vehicles.find((v) => v.id === d.vehicle.id)?.depot ?? null,
          color: routeColor(d.vehicle.id, vehicleIds),
        })),
    [dispatches, vehicles, vehicleIds],
  );

  const timelineRows: TimelineRow[] = useMemo(
    () =>
      vehicles.flatMap((v) => {
        const d = dispatchByVehicle.get(v.id);
        return d && d.stops.length > 0 ? [{ vehicle: v, dispatch: d, color: routeColor(v.id, vehicleIds) }] : [];
      }),
    [vehicles, dispatchByVehicle, vehicleIds],
  );

  // 액션 공통: 성공하면 응답(바뀐 Dispatch)으로 바꾸고 미배정 목록을 다시 받는다.
  const run = async (fn: () => Promise<Dispatch>, after?: (d: Dispatch) => void, isConfirm = false) => {
    setBusy(true);
    setActionError(null);
    setConfirmFailed(isConfirm);
    setNotice(null);
    try {
      const d = await fn();
      setDispatches((prev) => {
        const rest = prev.filter((x) => x.id !== d.id);
        return [...rest, d].sort((a, b) => a.vehicle.id - b.vehicle.id);
      });
      if (processorId !== null) setUnassigned(await listUnassigned(processorId, date));
      after?.(d);
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  };

  const runPlan = async () => {
    if (processorId === null) return;
    setBusy(true);
    setActionError(null);
    setConfirmFailed(false);
    setNotice(null);
    try {
      const res = await planDispatches({ date, processorId, vehicleIds: planVehicleIds ?? undefined, timeWindows });
      setPlanResult({ ...res, usedTimeWindows: timeWindows });
      setSelectedId(null);
      await load();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  };

  const confirm = (d: Dispatch) => {
    if (!window.confirm(`배차 #${d.id}(${d.vehicle.plate})를 확정할까요? 인계서 ${d.stops.length}건이 배차 완료로 바뀝니다.`))
      return;
    run(
      () => confirmDispatch(d.id, { version: d.version }),
      (res) =>
        setNotice({
          text: `배차 #${res.id}를 확정했습니다. 인계서 ${res.stops.length}건이 배차 완료(ASSIGNED)가 되었습니다.`,
          manifestIds: res.stops.map((s) => s.manifestId),
        }),
      true,
    );
  };

  const editableDispatches = dispatches.filter((d) => d.status === 'PLANNED' && d.processor.id === processorId);
  const summaryById = useMemo(() => new Map(unassigned.map((m) => [m.id, m])), [unassigned]);
  const processorName = processors.find((p) => p.id === processorId)?.name ?? null;

  const improvement =
    planResult && planResult.stats.savingsOnlyMeters > 0
      ? ((planResult.stats.savingsOnlyMeters - planResult.stats.totalMeters) / planResult.stats.savingsOnlyMeters) * 100
      : null;

  return (
    <div className="space-y-5">
      {/* 날짜 · 처리 회사 */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex flex-wrap items-end gap-4">
        <label className="text-sm">
          <span className="flex items-center gap-1 font-medium text-gray-700 mb-1">
            <CalendarDays className="w-4 h-4" /> 운행 날짜
          </span>
          <input
            type="date"
            value={date}
            onChange={(e) => {
              if (!e.target.value) return;
              setDate(e.target.value);
              onSelectionChange({ ...selection, date: e.target.value });
            }}
            className="px-3 py-2 border-2 border-gray-200 rounded-xl focus:border-green-500 outline-none"
          />
        </label>
        <label className="text-sm">
          <span className="block font-medium text-gray-700 mb-1">처리 회사 (하차지)</span>
          <select
            value={processorId ?? ''}
            onChange={(e) => {
              const id = Number(e.target.value);
              setProcessorId(id);
              onSelectionChange({ ...selection, processorId: id });
            }}
            className="px-3 py-2 border-2 border-gray-200 rounded-xl focus:border-green-500 outline-none bg-white"
          >
            {processors.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.district})
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={reload}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border-2 border-gray-200 text-sm font-semibold text-gray-700 hover:border-gray-400 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          다시 불러오기
        </button>
        <p className="text-xs text-gray-500 basis-full">
          {isAdmin
            ? '모든 운반 회사의 차량입니다. 자동 배차 후 미배정 건을 직접 넣거나 정지점을 빼고, 확정하세요.'
            : '우리 회사 차량의 배차입니다. 미배정 건을 넣거나 정지점을 뺄 수 있습니다. 확정은 관리자가 합니다.'}
        </p>
      </div>

      {/* 자동 배차 (ADMIN) */}
      {isAdmin && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Route className="w-5 h-5 text-green-600" />
            <h2 className="font-bold text-gray-900">자동 배차</h2>
            <div className="flex flex-wrap gap-2 text-sm">
              {vehicles.map((v) => {
                const checked = planVehicleIds === null || planVehicleIds.includes(v.id);
                const locked = dispatchByVehicle.get(v.id)?.status && dispatchByVehicle.get(v.id)?.status !== 'PLANNED';
                return (
                  <label
                    key={v.id}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border ${locked ? 'text-gray-400 border-gray-100' : 'border-gray-200'}`}
                    title={locked ? '확정된 차량은 자동 배차에서 제외됩니다' : undefined}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const base = planVehicleIds ?? vehicleIds;
                        const next = e.target.checked ? [...base, v.id] : base.filter((x) => x !== v.id);
                        setPlanVehicleIds(next.length === vehicleIds.length ? null : next);
                      }}
                    />
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: routeColor(v.id, vehicleIds) }} />
                    {v.plate}
                  </label>
                );
              })}
            </div>
            <label className="ml-auto inline-flex items-center gap-2 text-sm font-semibold text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                role="switch"
                checked={timeWindows}
                onChange={(e) => setTimeWindows(e.target.checked)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="relative w-9 h-5 rounded-full bg-gray-300 peer-checked:bg-green-600 peer-focus-visible:ring-2 ring-green-400 ring-offset-1 transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-4"
              />
              시간창 적용
            </label>
            <button
              onClick={runPlan}
              disabled={locked || processorId === null || planVehicleIds?.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-bold rounded-xl shadow hover:shadow-lg disabled:opacity-50"
            >
              <Play className="w-4 h-4" />
              {busy ? '실행 중...' : '자동 배차 실행'}
            </button>
          </div>
          <p className="text-xs text-gray-500">
            {processorName ?? '처리 회사'}(으)로 가는 미배정 수거 요청을 고른 차량에 나눕니다. 이 날짜의 기존 '계획' 배차는 새로
            짜고, '확정' 차량은 건드리지 않습니다. 수거 희망일이 다른 날인 요청은 빠집니다.
            {!timeWindows && ' 시간창을 끄면 수거 가능 시간과 차량 근무 시간을 보지 않습니다(비교용).'}
          </p>

          {planResult && (
            <div className="space-y-3" aria-label="자동 배차 결과">
              <dl className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Stat label="총거리" value={formatKm(planResult.stats.totalMeters)} />
                <Stat label="차량 수" value={`${planResult.stats.vehicleCount}대`} />
                <Stat label="실행 시간" value={`${planResult.stats.elapsedMs.toLocaleString()} ms`} />
                <Stat
                  label="지역 탐색 개선"
                  value={improvement === null ? '-' : `${improvement.toFixed(1)}%`}
                  sub={`Savings만 ${formatKm(planResult.stats.savingsOnlyMeters)}`}
                />
              </dl>
              {planResult.usedTimeWindows ? (
                <TimeWindowCost result={planResult} />
              ) : (
                <p className="text-sm text-gray-600">
                  시간창을 적용하지 않은 결과입니다. 늦게 도착하는 정지점이 있을 수 있으니 타임라인에서 확인하세요.
                </p>
              )}
              {planResult.unassigned.length > 0 ? (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
                  <p className="font-bold">
                    {planResult.usedTimeWindows ? '용량이나 시간창 때문에' : '용량이 모자라'} {planResult.unassigned.length}건이
                    남았습니다.
                  </p>
                  <ul className="mt-1 flex flex-wrap gap-2">
                    {planResult.unassigned.map((id) => {
                      const m = summaryById.get(id);
                      return (
                        <li key={id}>
                          <button onClick={() => onOpenManifest(id)} className="underline hover:text-amber-950">
                            #{id}
                            {m ? ` ${m.emitter.name} ${formatKg(m.declaredKg)}` : ''}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : (
                <p className="text-sm text-green-700 font-semibold">모든 수거 요청을 실었습니다.</p>
              )}
            </div>
          )}
        </div>
      )}

      <ErrorNotice error={loadError} onReload={reload} describe={describeDispatchError} reloadLabel="보드 다시 불러오기" />
      <ErrorNotice
        error={actionError}
        onReload={reload}
        describe={confirmFailed ? describeConfirmError : describeDispatchError}
        reloadLabel="보드 다시 불러오기"
      />
      {notice && (
        <div role="status" className="rounded-xl bg-indigo-50 border-2 border-indigo-200 p-4 text-sm text-indigo-800 flex gap-3">
          <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
          <div>
            <p className="font-bold">{notice.text}</p>
            <p className="mt-1 flex flex-wrap gap-2">
              {notice.manifestIds.map((id) => (
                <button key={id} onClick={() => onOpenManifest(id)} className="underline hover:text-indigo-950">
                  인계서 #{id}
                </button>
              ))}
            </p>
          </div>
        </div>
      )}

      {loading && vehicles.length === 0 ? (
        <div className="flex justify-center items-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-500"></div>
        </div>
      ) : (
        <>
          {/* 차량별 열 */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {vehicles.map((v) => {
              const d = dispatchByVehicle.get(v.id) ?? null;
              return (
                <VehicleCard
                  key={v.id}
                  vehicle={v}
                  dispatch={d}
                  color={routeColor(v.id, vehicleIds)}
                  isAdmin={isAdmin}
                  selected={d !== null && selectedId === d.id}
                  busy={locked}
                  processorName={processorName}
                  onSelect={() => d && setSelectedId((cur) => (cur === d.id ? null : d.id))}
                  onCreate={() =>
                    processorId !== null && run(() => createDispatch({ date, vehicleId: v.id, processorId }))
                  }
                  onRemoveStop={(mid) => d && run(() => removeStop(d.id, mid, d.version))}
                  onConfirm={() => d && confirm(d)}
                  onOpenManifest={onOpenManifest}
                  onSimulateConcurrent={() => d && dispatchMock.simulateConcurrentEdit(d.id)}
                />
              );
            })}
            {vehicles.length === 0 && !loadError && (
              <p className="text-sm text-gray-500 col-span-full text-center py-10">볼 수 있는 차량이 없습니다.</p>
            )}
          </div>

          <RouteTimeline rows={timelineRows} selectedId={selectedId} />

          {/* 경로 지도 */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold text-gray-900">경로 지도</h2>
              <span className="text-xs text-gray-500">■ 차고 → ● 정지점(순서) → ★ 처리시설</span>
              <div className="ml-auto flex flex-wrap gap-1.5">
                <button
                  onClick={() => setSelectedId(null)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${selectedId === null ? 'bg-gray-900 text-white border-gray-900' : 'border-gray-200'}`}
                >
                  전체
                </button>
                {routes.map((r) => (
                  <button
                    key={r.dispatch.id}
                    onClick={() => setSelectedId(r.dispatch.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                      selectedId === r.dispatch.id ? 'bg-gray-900 text-white border-gray-900' : 'border-gray-200'
                    }`}
                  >
                    <span className="w-2.5 h-2.5 rounded-full" style={{ background: r.color }} />
                    {r.dispatch.vehicle.plate}
                  </button>
                ))}
              </div>
            </div>
            {routes.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-10">이 날짜에 그릴 경로가 없습니다.</p>
            ) : (
              <RouteMap routes={routes} selectedId={selectedId} />
            )}
          </div>

          {/* 미배정 인계서 (§4b-1) */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Inbox className="w-5 h-5 text-sky-600" />
              <h2 className="font-bold text-gray-900">미배정 수거 요청</h2>
              <span className="text-xs text-gray-500">
                {processorName ?? ''} · {unassigned.length}건 · 합계 {formatKg(unassigned.reduce((s, m) => s + m.declaredKg, 0))}
              </span>
            </div>
            {unassigned.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-6">미배정 수거 요청이 없습니다.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {unassigned.map((m) => {
                  const t = targets[m.id] ?? { dispatchId: '', seq: '' };
                  const target = editableDispatches.find((d) => String(d.id) === t.dispatchId);
                  return (
                    <li key={m.id} className="py-2.5 flex flex-wrap items-center gap-3 text-sm">
                      <button onClick={() => onOpenManifest(m.id)} className="text-xs text-gray-400 font-mono underline">
                        #{m.id}
                      </button>
                      <span className="font-semibold text-gray-800">{m.emitter.name}</span>
                      <span className="text-gray-500">{m.wasteType.name}</span>
                      <span className="text-gray-700">{formatKg(m.declaredKg)}</span>
                      <span className="text-xs text-gray-500">
                        {formatPickupDate(m.pickupDate)} · {formatWindow(m.window)}
                      </span>
                      <div className="ml-auto flex items-center gap-2">
                        <select
                          aria-label={`#${m.id} 넣을 차량`}
                          value={t.dispatchId}
                          onChange={(e) => setTargets((p) => ({ ...p, [m.id]: { dispatchId: e.target.value, seq: '' } }))}
                          className="px-2 py-1.5 border border-gray-200 rounded-lg bg-white"
                        >
                          <option value="">차량 선택</option>
                          {editableDispatches.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.vehicle.plate} (남은 {formatKg(d.vehicle.capacityKg - d.assignedKg)})
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={`#${m.id} 넣을 위치`}
                          value={t.seq}
                          disabled={!target}
                          onChange={(e) => setTargets((p) => ({ ...p, [m.id]: { ...t, seq: e.target.value } }))}
                          className="px-2 py-1.5 border border-gray-200 rounded-lg bg-white disabled:opacity-50"
                        >
                          <option value="">자동 위치</option>
                          {target &&
                            Array.from({ length: target.stops.length + 1 }, (_, i) => (
                              <option key={i + 1} value={i + 1}>
                                {i + 1}번째
                              </option>
                            ))}
                        </select>
                        <button
                          disabled={locked || !target}
                          onClick={() =>
                            target &&
                            run(
                              () =>
                                addStop(target.id, {
                                  manifestId: m.id,
                                  seq: t.seq ? Number(t.seq) : null,
                                  version: target.version,
                                }),
                              () => setTargets((p) => ({ ...p, [m.id]: { dispatchId: '', seq: '' } })),
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-gray-900 text-white font-semibold disabled:opacity-40"
                        >
                          넣기
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {editableDispatches.length === 0 && unassigned.length > 0 && (
              <p className="text-xs text-gray-500">
                넣을 수 있는 '계획' 배차가 없습니다. 차량 카드의 "배차 만들기"로 {processorName ?? '이 처리 회사'}행 빈 배차를 먼저
                만드세요.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// §4e "시간 제약의 비용": 같은 입력을 시간창 없이 돌린 값과 나란히
function TimeWindowCost({ result }: { result: PlanResponse }) {
  const s = result.stats;
  const signed = (n: number, text: string) => (n === 0 ? '같음' : `${n > 0 ? '+' : '-'}${text}`);
  const cars = s.vehicleCount - s.vehicleCountWithoutTw;
  const meters = s.totalMeters - s.totalMetersWithoutTw;
  const left = s.unassignedCount - s.unassignedCountWithoutTw; // §4f-5
  return (
    <div className="rounded-xl border border-gray-100 p-3 text-sm" aria-label="시간 제약의 비용">
      <h3 className="font-bold text-gray-900 mb-2">시간 제약의 비용</h3>
      <div className="overflow-x-auto">
        <table className="w-full max-w-xl text-left tabular-nums">
          <thead>
            <tr className="text-xs text-gray-500">
              <th className="font-normal py-1 pr-4"></th>
              <th className="font-normal py-1 pr-4">시간창 적용</th>
              <th className="font-normal py-1 pr-4">시간창 없이</th>
              <th className="font-normal py-1">차이</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th className="font-normal text-gray-600 py-1 pr-4">차량 수</th>
              <td className="font-bold pr-4">{s.vehicleCount}대</td>
              <td className="pr-4">{s.vehicleCountWithoutTw}대</td>
              <td>{signed(cars, `${Math.abs(cars)}대`)}</td>
            </tr>
            <tr>
              <th className="font-normal text-gray-600 py-1 pr-4">총거리</th>
              <td className="font-bold pr-4">{formatKm(s.totalMeters)}</td>
              <td className="pr-4">{formatKm(s.totalMetersWithoutTw)}</td>
              <td>{signed(meters, formatKm(Math.abs(meters)))}</td>
            </tr>
            <tr>
              <th className="font-normal text-gray-600 py-1 pr-4">총 대기 시간</th>
              <td className="font-bold pr-4">{formatMinutes(s.waitMinutes)}</td>
              <td className="pr-4 text-gray-400">-</td>
              <td className="text-gray-400">-</td>
            </tr>
            <tr>
              <th className="font-normal text-gray-600 py-1 pr-4">못 실은 건수</th>
              <td className="font-bold pr-4">{s.unassignedCount}건</td>
              <td className="pr-4">{s.unassignedCountWithoutTw}건</td>
              <td>{signed(left, `${Math.abs(left)}건`)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {left !== 0 && (
        <p className="mt-2 text-xs font-semibold text-amber-700">
          실은 건수가 달라 차량 수와 총거리를 그대로 비교하면 공정하지 않습니다. 시간창을 적용한 쪽이 {Math.abs(left)}건{' '}
          {left > 0 ? '덜' : '더'} 실었습니다.
        </p>
      )}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-gray-50 border border-gray-100 p-3">
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="text-lg font-bold text-gray-900">{value}</dd>
      {sub && <dd className="text-xs text-gray-500">{sub}</dd>}
    </div>
  );
}
