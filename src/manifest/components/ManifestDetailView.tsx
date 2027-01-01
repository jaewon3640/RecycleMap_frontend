import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Building2, CalendarClock, Clock, FlaskConical, Package, RefreshCw, Scale, Truck } from 'lucide-react';
import type { Company, ManifestDetail, ManifestStatus, ManifestUser, WeighingRequest, WeighingSource } from '../types';
import {
  STATUS_LABEL,
  TRANSITION_LABEL,
  formatDateTime,
  formatKg,
  formatPickupDate,
  formatShare,
  formatWindow,
  isWarning,
} from '../labels';
import { USE_MOCK, getManifest, listCompanies, transitionManifest, weighManifest } from '../manifestApi';
import { MOCK_MISSING_MANIFEST_ID, mockServer } from '../mock/mockServer';
import { StatusBadge } from './StatusBadge';
import { ErrorNotice } from './ErrorNotice';
import { LotProgress } from '../../lots/components/LotProgress';
import { REJECT_BLOCK_REASON, describeRejectError, lotBlockReason } from '../../lots/labels';
import { getLotAvailability } from '../../lots/lotApi';
import type { LotAvailability } from '../../lots/types';
import { WeighingForm } from './WeighingForm';

interface ManifestDetailViewProps {
  id: number;
  user: ManifestUser;
  onOpenTrace: (manifestId: number) => void; // 로트 정방향 추적
}

const DANGER: ManifestStatus[] = ['CANCELLED', 'REJECTED'];

export function ManifestDetailView({ id, user, onOpenTrace }: ManifestDetailViewProps) {
  const [detail, setDetail] = useState<ManifestDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [pendingTo, setPendingTo] = useState<ManifestStatus | null>(null);
  const [memo, setMemo] = useState('');
  const [transporterId, setTransporterId] = useState('');
  const [transporters, setTransporters] = useState<Company[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);

  // 로트 투입 현황(W8). 계근한 뒤에만 의미가 있다. 못 받으면 버튼을 막지 않고 서버 판단에 맡긴다
  const [lots, setLots] = useState<LotAvailability | null>(null);
  const [lotsError, setLotsError] = useState<unknown>(null);
  useEffect(() => {
    setLots(null);
    setLotsError(null);
    if (!detail?.weighing || (detail.status !== 'RECEIVED' && detail.status !== 'PROCESSED')) return;
    let stale = false;
    getLotAvailability(detail.id).then(
      (a) => !stale && setLots(a),
      (err) => !stale && setLotsError(err),
    );
    return () => {
      stale = true;
    };
  }, [detail]);
  const blockReason = (to: ManifestStatus): string | null => {
    if (!lots) return null;
    if (to === 'PROCESSED') return lotBlockReason(lots);
    return to === 'REJECTED' && lots.inputKg > 0 ? REJECT_BLOCK_REASON : null;
  };

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setDetail(await getManifest(id));
    } catch (err) {
      setDetail(null);
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // 관리자 배차(ASSIGNED)에만 운반 회사 목록이 필요하다
  useEffect(() => {
    if (pendingTo !== 'ASSIGNED' || transporters.length > 0) return;
    listCompanies('TRANSPORTER').then(setTransporters).catch(setActionError);
  }, [pendingTo, transporters.length]);

  const reload = () => {
    setActionError(null);
    setPendingTo(null);
    load();
  };

  const openAction = (to: ManifestStatus) => {
    setActionError(null);
    setMemo('');
    setTransporterId('');
    setPendingTo(to);
  };

  const run = async (fn: () => Promise<ManifestDetail>) => {
    setSubmitting(true);
    setActionError(null);
    try {
      setDetail(await fn());
      setPendingTo(null);
    } catch (err) {
      setActionError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const submitTransition = (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !pendingTo) return;
    run(() =>
      transitionManifest(detail.id, {
        to: pendingTo,
        memo: memo.trim() || null,
        transporterId: pendingTo === 'ASSIGNED' ? Number(transporterId) : null,
        version: detail.version,
      }),
    );
  };

  const submitWeighing = (body: WeighingRequest) => {
    if (!detail) return;
    run(() => weighManifest(detail.id, body));
  };

  if (loading && !detail) {
    return (
      <div className="flex justify-center items-center py-20">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-500"></div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="space-y-4">
        <ErrorNotice error={loadError} />
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border-2 border-gray-200 rounded-xl text-sm font-semibold text-gray-700 hover:border-gray-300"
        >
          <RefreshCw className="w-4 h-4" />
          다시 시도
        </button>
      </div>
    );
  }

  const warningCount = detail.history.filter(isWarning).length;
  // 현재 상태를 만든 행. 경고는 상태를 바꾸지 않으므로 뺀다
  const currentIndex = detail.history.reduce((last, h, i) => (isWarning(h) ? last : i), -1);
  const proportional = detail.weighing?.allocation === 'PROPORTIONAL';
  const hasActions = detail.allowedTransitions.length > 0 || detail.canWeigh;

  return (
    <div className="space-y-5">
      {/* 머리 */}
      <section className="bg-white rounded-3xl shadow-sm border border-gray-100 p-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-400 font-mono">#{detail.id}</span>
              <StatusBadge status={detail.status} />
            </div>
            <h2 className="text-2xl font-bold text-gray-900">
              {detail.wasteType.name} <span className="text-base font-normal text-gray-400">{detail.wasteType.code}</span>
            </h2>
            <p className="text-sm text-gray-500">
              신고 {formatKg(detail.declaredKg)} · 요청 {formatDateTime(detail.createdAt)}
            </p>
            {detail.memo && <p className="text-sm text-gray-700 bg-gray-50 rounded-lg px-3 py-2">메모: {detail.memo}</p>}
          </div>
          <button
            onClick={reload}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            새로고침
          </button>
        </div>
      </section>

      {/* 당사자 */}
      <section className="grid sm:grid-cols-3 gap-3">
        <PartyCard icon={<Building2 className="w-4 h-4" />} label="배출" name={detail.emitter.name} />
        <PartyCard icon={<Truck className="w-4 h-4" />} label="운반" name={detail.transporter?.name ?? null} />
        <PartyCard icon={<Package className="w-4 h-4" />} label="처리" name={detail.processor.name} />
      </section>

      {/* 수거 일정 (W4 §4e). 시간창은 회사 기본값까지 적용한 실제 값 */}
      <section className="bg-white rounded-3xl shadow-sm border border-gray-100 p-6">
        <h3 className="font-bold text-gray-900 flex items-center gap-2 mb-4">
          <CalendarClock className="w-5 h-5 text-sky-600" />
          수거 일정
        </h3>
        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
          <Field label="수거 희망일" value={formatPickupDate(detail.pickupDate)} />
          <Field label="수거 가능 시간" value={formatWindow(detail.window)} />
          <Field label="상차 시간" value={`${detail.serviceMinutes}분`} />
        </dl>
      </section>

      {/* 작업 */}
      {hasActions && (
        <section className="bg-white rounded-3xl shadow-sm border border-gray-100 p-6 space-y-4">
          <h3 className="font-bold text-gray-900">할 수 있는 작업</h3>

          {detail.allowedTransitions.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {detail.allowedTransitions.map((to) => (
                <button
                  key={to}
                  onClick={() => openAction(to)}
                  disabled={blockReason(to) !== null}
                  aria-describedby={blockReason(to) ? `block-${to}` : undefined}
                  className={`disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2.5 rounded-xl font-bold text-sm border-2 transition-colors ${
                    pendingTo === to
                      ? 'bg-gray-900 text-white border-gray-900'
                      : DANGER.includes(to)
                        ? 'bg-white text-red-600 border-red-200 hover:bg-red-50'
                        : 'bg-white text-green-700 border-green-200 hover:bg-green-50'
                  }`}
                >
                  {TRANSITION_LABEL[to] ?? STATUS_LABEL[to]}
                </button>
              ))}
            </div>
          )}

          {detail.allowedTransitions.map((to) => {
            const reason = blockReason(to);
            return (
              reason && (
                <p
                  key={to}
                  id={`block-${to}`}
                  className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 break-keep"
                >
                  <b>{TRANSITION_LABEL[to]}:</b> {reason}
                </p>
              )
            );
          })}

          {pendingTo && (
            <form onSubmit={submitTransition} className="bg-gray-50 rounded-2xl p-4 space-y-3">
              <p className="text-sm text-gray-700">
                <b>{STATUS_LABEL[detail.status]}</b> → <b>{STATUS_LABEL[pendingTo]}</b>(으)로 바꿉니다.
              </p>
              {pendingTo === 'ASSIGNED' && (
                <div>
                  <label htmlFor="transporter" className="block text-sm font-medium text-gray-700 mb-1">
                    운반 회사
                  </label>
                  <select
                    id="transporter"
                    required
                    value={transporterId}
                    onChange={(e) => setTransporterId(e.target.value)}
                    className="w-full px-3 py-2.5 bg-white border-2 border-gray-200 rounded-xl focus:outline-none focus:border-green-500"
                  >
                    <option value="" disabled>
                      선택하세요
                    </option>
                    {transporters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.district}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {(pendingTo === 'REJECTED' || pendingTo === 'CANCELLED') && (
                <div>
                  <label htmlFor="transitionMemo" className="block text-sm font-medium text-gray-700 mb-1">
                    {pendingTo === 'REJECTED' ? '반려 사유 (필수)' : '취소 사유 (선택)'}
                  </label>
                  <textarea
                    id="transitionMemo"
                    rows={2}
                    required={pendingTo === 'REJECTED'}
                    value={memo}
                    onChange={(e) => setMemo(e.target.value)}
                    placeholder={pendingTo === 'REJECTED' ? '예: 이물질 혼입' : ''}
                    className="w-full px-3 py-2.5 bg-white border-2 border-gray-200 rounded-xl focus:outline-none focus:border-green-500"
                  />
                </div>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPendingTo(null)}
                  className="px-4 py-2 bg-white border-2 border-gray-200 rounded-xl text-sm font-semibold text-gray-600"
                >
                  닫기
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`px-5 py-2 rounded-xl text-sm font-bold text-white disabled:opacity-50 ${
                    DANGER.includes(pendingTo) ? 'bg-red-600 hover:bg-red-700' : 'bg-green-600 hover:bg-green-700'
                  }`}
                >
                  {submitting ? '처리 중...' : `${TRANSITION_LABEL[pendingTo] ?? STATUS_LABEL[pendingTo]} 확인`}
                </button>
              </div>
            </form>
          )}

          {detail.canWeigh && <WeighingForm version={detail.version} submitting={submitting} onSubmit={submitWeighing} />}

          <ErrorNotice
            error={actionError}
            onReload={reload}
            describe={pendingTo === 'REJECTED' ? describeRejectError : undefined}
          />
        </section>
      )}
      {!hasActions && actionError !== null && <ErrorNotice error={actionError} onReload={reload} />}

      {/* 계근 정보 */}
      <section className="bg-white rounded-3xl shadow-sm border border-gray-100 p-6">
        <h3 className="font-bold text-gray-900 flex items-center gap-2 mb-4">
          <Scale className="w-5 h-5 text-teal-600" />
          계근 정보
          {detail.weighing && <SourceBadge source={detail.weighing.source} />}
          {proportional && (
            <span className="px-2 py-0.5 rounded-full border text-xs font-bold bg-indigo-50 text-indigo-700 border-indigo-200">
              비례 배분
            </span>
          )}
        </h3>
        {detail.weighing && proportional && (
          <div
            data-testid="allocation"
            className="mb-4 rounded-xl bg-indigo-50 border border-indigo-200 px-4 py-3 text-sm text-indigo-900 space-y-1"
          >
            <p className="font-bold tabular-nums">
              트럭 전체 순중량 {formatKg(detail.weighing.truckNetKg)} → 이 인계서 몫 {formatKg(detail.weighing.netKg)}
              {detail.weighing.truckNetKg ? ` (${formatShare(detail.weighing.netKg, detail.weighing.truckNetKg)})` : ''}
            </p>
            <p className="text-xs">
              여러 인계서를 실은 트럭을 한 번 달고, 순중량을 신고량 비율로 나눴습니다. 총중량과 공차중량은 트럭 전체의 값입니다.
            </p>
          </div>
        )}
        {detail.weighing ? (
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
            <Field label={proportional ? '트럭 총중량 (gross)' : '총중량 (gross)'} value={formatKg(detail.weighing.grossKg)} />
            <Field label={proportional ? '트럭 공차중량 (tare)' : '공차중량 (tare)'} value={formatKg(detail.weighing.tareKg)} />
            <Field label={proportional ? '배분된 순중량 (net)' : '순중량 (net)'} value={formatKg(detail.weighing.netKg)} strong />
            <Field label="계근 시각" value={formatDateTime(detail.weighing.weighedAt)} />
            <Field label="출처" value={detail.weighing.source === 'MQTT' ? '계근기(MQTT)' : '수기 입력'} />
            <Field label="계근기" value={detail.weighing.scaleId === null ? '-' : `#${detail.weighing.scaleId}`} />
            <Field
              label="신고 대비"
              value={`${detail.weighing.netKg - detail.declaredKg >= 0 ? '+' : ''}${formatKg(
                Math.round((detail.weighing.netKg - detail.declaredKg) * 10) / 10,
              )}`}
            />
          </dl>
        ) : (
          <p className="text-sm text-gray-400">아직 계근 전입니다.</p>
        )}
        {warningCount > 0 && (
          <p className="mt-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            계근 경고가 {warningCount}건 있습니다. 위 무게와 상태는 바뀌지 않았습니다. 내용은 아래 이력에 있습니다.
          </p>
        )}
      </section>

      {(lots || lotsError !== null) && (
        <LotProgress
          availability={lots}
          processed={detail.status === 'PROCESSED'}
          onOpenTrace={user.role === 'TRANSPORTER_STAFF' ? undefined : () => onOpenTrace(detail.id)}
        />
      )}

      {/* 이력 타임라인 */}
      <section className="bg-white rounded-3xl shadow-sm border border-gray-100 p-6">
        <h3 className="font-bold text-gray-900 flex items-center gap-2 mb-4">
          <Clock className="w-5 h-5 text-gray-500" />
          이력
        </h3>
        <ol className="relative border-l-2 border-gray-100 ml-2 space-y-5">
          {detail.history.map((h, i) =>
            isWarning(h) ? (
              <li key={`${h.at}-${i}`} className="ml-5" data-testid="history-warning">
                <span className="absolute -left-[7px] w-3 h-3 rounded-full ring-4 ring-white bg-amber-400" />
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                  <p className="text-sm font-bold text-amber-800 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    경고 · 상태 변화 없음
                  </p>
                  <p className="text-xs text-amber-800 mt-1">
                    {formatDateTime(h.at)} · {h.actor.name}
                  </p>
                  <p className="text-xs text-amber-900 mt-1 break-all">{h.memo}</p>
                </div>
              </li>
            ) : (
              <li key={`${h.at}-${i}`} className="ml-5">
                <span
                  className={`absolute -left-[7px] w-3 h-3 rounded-full ring-4 ring-white ${
                    i === currentIndex ? 'bg-green-500' : 'bg-gray-300'
                  }`}
                />
                <div className="flex items-center gap-2 flex-wrap text-sm">
                  {h.from && (
                    <>
                      <span className="text-gray-400">{STATUS_LABEL[h.from]}</span>
                      <span className="text-gray-300">→</span>
                    </>
                  )}
                  <StatusBadge status={h.to} />
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  {formatDateTime(h.at)} · {h.actor.name}
                </p>
                {h.memo && <p className="text-sm text-gray-700 mt-1 bg-gray-50 rounded-lg px-3 py-1.5">{h.memo}</p>}
              </li>
            ),
          )}
        </ol>
      </section>

      {USE_MOCK && (
        <section className="border-2 border-dashed border-amber-200 rounded-2xl p-4 text-xs text-amber-800 space-y-2">
          <p className="font-bold flex items-center gap-1.5">
            <FlaskConical className="w-4 h-4" />
            목 확인용 도구 (실제 API에는 없음)
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="px-2 py-1 rounded-md border border-amber-200 bg-white hover:bg-amber-50"
              onClick={() => {
                mockServer.simulateConcurrentEdit(detail.id);
                window.alert('서버 쪽 version만 올렸습니다. 이 화면에서 작업하면 409 CONCURRENT_MODIFICATION이 납니다.');
              }}
            >
              다른 사용자의 동시 수정 흉내 (→ 409)
            </button>
            <button
              className="px-2 py-1 rounded-md border border-amber-200 bg-white hover:bg-amber-50"
              onClick={() =>
                run(() =>
                  transitionManifest(detail.id, { to: 'RECEIVED', memo: null, transporterId: null, version: detail.version }),
                )
              }
            >
              /transitions로 RECEIVED 보내기 (처리자 → 409 ILLEGAL_TRANSITION, 그 외 → 403)
            </button>
            {detail.canWeigh && (
              <button
                className="px-2 py-1 rounded-md border border-amber-200 bg-white hover:bg-amber-50"
                onClick={() => {
                  mockServer.simulateWeighedElsewhere(detail.id);
                  window.alert('서버 쪽에서 먼저 계근된 것으로 바꿨습니다. 이 화면에서 계근하면 409 ALREADY_WEIGHED가 납니다.');
                }}
              >
                다른 곳에서 먼저 계근 흉내 (→ 409 ALREADY_WEIGHED)
              </button>
            )}
            <button
              className="px-2 py-1 rounded-md border border-amber-200 bg-white hover:bg-amber-50"
              onClick={() =>
                run(() =>
                  transitionManifest(MOCK_MISSING_MANIFEST_ID, {
                    to: 'CANCELLED',
                    memo: null,
                    transporterId: null,
                    version: detail.version,
                  }),
                )
              }
            >
              없는 인계서에 전이 보내기 (→ 404 MANIFEST_NOT_FOUND)
            </button>
          </div>
          <p className="text-amber-700">
            현재 사용자: {user.name}. 403은 목록 아래 '다른 회사 인계서 열기'로, 400은 계근에서 tare &gt; gross로 확인합니다.
          </p>
        </section>
      )}
    </div>
  );
}

function SourceBadge({ source }: { source: WeighingSource }) {
  const mqtt = source === 'MQTT';
  return (
    <span
      className={`px-2 py-0.5 rounded-full border text-xs font-bold ${
        mqtt ? 'bg-teal-50 text-teal-700 border-teal-200' : 'bg-gray-100 text-gray-600 border-gray-200'
      }`}
    >
      {mqtt ? 'MQTT 계근기' : 'MANUAL 수기'}
    </span>
  );
}

function PartyCard({ icon, label, name }: { icon: React.ReactNode; label: string; name: string | null }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
      <p className="text-xs text-gray-400 flex items-center gap-1.5">
        {icon}
        {label}
      </p>
      <p className={`mt-1 font-bold ${name ? 'text-gray-900' : 'text-gray-300'}`}>{name ?? '배정 전'}</p>
    </div>
  );
}

function Field({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-gray-400">{label}</dt>
      <dd className={strong ? 'text-lg font-bold text-teal-700' : 'text-gray-800 font-medium'}>{value}</dd>
    </div>
  );
}
