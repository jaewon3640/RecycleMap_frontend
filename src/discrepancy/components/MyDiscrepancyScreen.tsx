import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { USE_MOCK } from '../../manifest/manifestApi';
import { formatDateTime } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { Card, Empty, FIELD, Field, MOCK_TOOL, PRIMARY, SECONDARY, Spinner } from '../../settlement/components/shared';
import { createClaim, listClaims, listDiscrepancies } from '../discrepancyApi';
import { discrepancyMock } from '../mock/discrepancyMock';
import type { Claim, Discrepancy } from '../types';
import {
  DISCREPANCY_STATUS_LABEL,
  DISCREPANCY_STATUS_STYLE,
  METHOD_HINT,
  describeDiscrepancyError,
  describeSubmitError,
  formatKg3,
  formatRate,
  parseClaimedKg,
} from '../labels';
import { Badge, DoneNotice, FilterSelect, LINK, MethodBadge, PAGE_SIZE, Pager, Stat, TextInput, usePagedList } from './shared';
import type { ScreenProps } from './DiscrepancyHome';

// 내 불일치 (배출사): 목록과 클레임 작성
export function MyDiscrepancyScreen({ selection, onSelectionChange, onOpenManifest }: ScreenProps) {
  const { status, page = 0 } = selection;
  const [formId, setFormId] = useState<number | null>(null);
  const [created, setCreated] = useState<Claim | null>(null);
  const [claimedManifests, setClaimedManifests] = useState<Set<number>>(new Set());

  const fetchPage = useCallback((p: number) => listDiscrepancies({ status, page: p, size: PAGE_SIZE }), [status]);
  const list = usePagedList(fetchPage, page, (p) => onSelectionChange({ page: p }));

  // 한 인계서가 여러 방식에 걸리면 행도 여러 개지만 열린 클레임은 인계서당 1개다(§4b-4).
  // 이미 낸 인계서의 다른 행에서 사유를 다 쓴 뒤에 거절당하지 않도록 먼저 알려 준다. 못 받으면 서버의 CLAIM_EXISTS로 안내한다.
  const loadOpenClaims = useCallback(() => {
    listClaims({ status: 'OPEN', size: 100 })
      .then((p) => setClaimedManifests(new Set(p.items.map((c) => c.manifestId))))
      .catch(() => {});
  }, []);
  useEffect(loadOpenClaims, [loadOpenClaims]);
  useEffect(() => setFormId(null), [fetchPage, page]);

  const reload = () => {
    setFormId(null);
    list.load();
    loadOpenClaims();
  };
  const openClaims = () => onSelectionChange({ tab: 'my-claims', claimStatus: undefined, claimPage: 0 });

  return (
    <>
      {created && (
        <DoneNotice>
          인계서 #{created.manifestId}의 클레임 #{created.id}을(를) 접수했습니다.{' '}
          <button onClick={openClaims} className="underline">
            내 클레임 보기
          </button>
        </DoneNotice>
      )}
      <Card title={list.data ? `내 불일치 ${list.data.totalElements}건` : '내 불일치'}>
        <p className="text-sm text-gray-600 break-keep">
          신고량과 처리장 계근 무게가 허용오차보다 많이 다르거나, 평소와 달라 확인이 필요한 인계서입니다. 계근 무게가
          잘못됐다고 생각하면 클레임을 내세요. 클레임은 인계서마다 하나씩 검토합니다.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="상태">
            <FilterSelect
              value={status}
              labels={DISCREPANCY_STATUS_LABEL}
              onChange={(s) => onSelectionChange({ status: s, page: 0 })}
            />
          </Field>
          <button onClick={reload} disabled={list.loading} className={SECONDARY}>
            <RefreshCw className={`w-4 h-4 ${list.loading ? 'animate-spin' : ''}`} />
            다시 불러오기
          </button>
        </div>
        <ErrorNotice error={list.error} describe={describeDiscrepancyError} onReload={reload} reloadLabel="다시 불러오기" />
        {list.loading && !list.data && <Spinner />}
        {list.data && list.data.items.length === 0 && (
          <Empty>{status ? '조건에 맞는 불일치가 없습니다.' : '불일치가 없습니다.'}</Empty>
        )}
        {list.data && list.data.items.length > 0 && (
          <>
            <ul className="divide-y divide-gray-100" data-testid="my-discrepancies">
              {list.data.items.map((d) => (
                <li key={d.id} className="py-4 space-y-3 text-sm" data-discrepancy={d.id}>
                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => onOpenManifest(d.manifestId)} className={`${LINK} font-bold`}>
                      인계서 #{d.manifestId}
                    </button>
                    <MethodBadge method={d.method} />
                    <Badge className={DISCREPANCY_STATUS_STYLE[d.status]}>{DISCREPANCY_STATUS_LABEL[d.status]}</Badge>
                    <span className="text-gray-700 tabular-nums">
                      신고 {formatKg3(d.declaredKg)} → 계근 {formatKg3(d.netKg)} <strong>({formatRate(d.errorRate)})</strong>
                    </span>
                    <span className="ml-auto text-xs text-gray-500">{formatDateTime(d.detectedAt)} 감지</span>
                  </div>
                  <p className="text-xs text-gray-600">
                    {METHOD_HINT[d.method]}
                    {d.dismissMemo && ` 종결 사유: ${d.dismissMemo}`}
                  </p>
                  {d.status === 'OPEN' &&
                    (claimedManifests.has(d.manifestId) ? (
                      <p className="text-xs text-sky-800">
                        이 인계서의 다른 불일치로 낸 클레임을 검토하고 있습니다.{' '}
                        <button onClick={openClaims} className="underline">
                          내 클레임 보기
                        </button>
                      </p>
                    ) : (
                      formId !== d.id && (
                        <button
                          onClick={() => {
                            setCreated(null);
                            setFormId(d.id);
                          }}
                          className={SECONDARY}
                        >
                          클레임 작성
                        </button>
                      )
                    ))}
                  {formId === d.id && (
                    <ClaimForm
                      row={d}
                      onCancel={() => setFormId(null)}
                      onReload={reload}
                      onDone={(claim) => {
                        setCreated(claim);
                        reload();
                        window.scrollTo({ top: 0 });
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
            <Pager data={list.data} disabled={list.loading} onPageChange={(p) => onSelectionChange({ page: p })} />
          </>
        )}
      </Card>
    </>
  );
}

interface ClaimFormProps {
  row: Discrepancy;
  onCancel: () => void;
  onReload: () => void;
  onDone: (claim: Claim) => void;
}

function ClaimForm({ row, onCancel, onReload, onDone }: ClaimFormProps) {
  const [kgText, setKgText] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const claimedKg = parseClaimedKg(kgText);
  const kgInvalid = kgText.trim() !== '' && claimedKg === null;

  const submit = async () => {
    if (claimedKg === null) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await createClaim({ discrepancyId: row.id, claimedKg, reason: reason.trim() }));
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="rounded-xl bg-gray-50 border border-gray-200 p-4 space-y-3 max-w-2xl"
      aria-label="클레임 작성"
    >
      <dl className="grid grid-cols-3 gap-3" data-testid="claim-facts">
        <Stat label="계근 무게">{formatKg3(row.netKg)}</Stat>
        <Stat label="신고량">{formatKg3(row.declaredKg)}</Stat>
        <Stat label="오차율">{formatRate(row.errorRate)}</Stat>
      </dl>
      <label className="block text-sm">
        <span className="block font-medium text-gray-700 mb-1">맞다고 생각하는 무게 (kg)</span>
        <input
          inputMode="decimal"
          value={kgText}
          onChange={(e) => setKgText(e.target.value)}
          aria-invalid={kgInvalid}
          className={`${FIELD} w-48 tabular-nums`}
        />
        {claimedKg !== null && (
          <span className="ml-2 text-xs text-gray-600">계근 무게와의 차이 {formatDiff(claimedKg - row.netKg)}</span>
        )}
      </label>
      {kgInvalid && (
        <p role="alert" className="text-xs text-red-700">
          0보다 크고 999,999,999.999 이하인 숫자를 소수 3자리까지 입력하세요.
        </p>
      )}
      <TextInput label="사유" required value={reason} onChange={setReason} placeholder="계근 무게가 잘못됐다고 보는 이유" />
      <ErrorNotice error={error} describe={describeSubmitError} onReload={onReload} reloadLabel="목록 다시 불러오기" />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy || claimedKg === null || !reason.trim()} className={PRIMARY}>
          {busy ? '보내는 중...' : '클레임 내기'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={SECONDARY}>
          취소
        </button>
        {USE_MOCK && (
          <button type="button" onClick={() => discrepancyMock.simulateClaimElsewhere(row.id)} className={MOCK_TOOL}>
            목: 다른 담당자가 먼저 클레임 흉내
          </button>
        )}
      </div>
    </form>
  );
}

function formatDiff(kg: number): string {
  const rounded = Math.round(kg * 1000) / 1000;
  if (rounded === 0) return '없음';
  return `${rounded > 0 ? '+' : '−'}${formatKg3(Math.abs(rounded))}`;
}
