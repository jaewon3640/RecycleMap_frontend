import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { USE_MOCK } from '../../manifest/manifestApi';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { Amount, Card, Empty, Field, MOCK_TOOL, PRIMARY, SECONDARY, SIGN_HINT, Spinner } from '../../settlement/components/shared';
import { formatPeriod, formatSigned } from '../../settlement/labels';
import { acceptClaim, getDiscrepancy, listClaims, rejectClaim } from '../discrepancyApi';
import { discrepancyMock } from '../mock/discrepancyMock';
import type { Claim } from '../types';
import { CLAIM_STATUS_LABEL, describeDiscrepancyError, describeSubmitError, settleFirst } from '../labels';
import { DoneNotice, FilterSelect, PAGE_SIZE, Pager, TextInput, usePagedList } from './shared';
import { ClaimSummary } from './ClaimSummary';
import type { ScreenProps } from './DiscrepancyHome';

type Decision = 'accept' | 'reject';

function doneText(c: Claim): string {
  if (c.status === 'REJECTED') return `클레임 #${c.id}을(를) 거절했습니다. 배출사는 다시 클레임을 낼 수 있습니다.`;
  if (c.adjustLedgerId === null) return `클레임 #${c.id}을(를) 수락했습니다. 조정액이 0원이라 조정 원장은 만들지 않았습니다.`;
  const amount = c.expectedAdjustAmount === null ? '' : ` ${formatSigned(c.expectedAdjustAmount)}`;
  return `클레임 #${c.id}을(를) 수락했습니다. 조정${amount} · 원장 #${c.adjustLedgerId}`;
}

// 클레임 처리 (ADMIN)
export function ClaimDecisionScreen({ selection, onSelectionChange, onOpenManifest, onChanged }: ScreenProps & { onChanged: () => void }) {
  const status = selection.claimStatus ?? 'OPEN'; // 처리할 것부터 보여 준다
  const page = selection.claimPage ?? 0;
  const [open, setOpen] = useState<{ id: number; decision: Decision } | null>(null);
  const [done, setDone] = useState<Claim | null>(null);

  const fetchPage = useCallback(
    (p: number) => listClaims({ status: status === 'ALL' ? undefined : status, page: p, size: PAGE_SIZE }),
    [status],
  );
  const list = usePagedList(fetchPage, page, (p) => onSelectionChange({ claimPage: p }));

  useEffect(() => setOpen(null), [fetchPage, page]);

  const reload = () => {
    setOpen(null);
    list.load();
    onChanged();
  };

  return (
    <>
      {done && <DoneNotice>{doneText(done)}</DoneNotice>}
      <Card title={list.data ? `클레임 ${list.data.totalElements}건` : '클레임'}>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="상태">
            <FilterSelect
              value={status === 'ALL' ? undefined : status}
              labels={CLAIM_STATUS_LABEL}
              onChange={(s) => {
                setDone(null);
                onSelectionChange({ claimStatus: s ?? 'ALL', claimPage: 0 });
              }}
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
          <Empty>{status === 'OPEN' ? '검토할 클레임이 없습니다.' : '조건에 맞는 클레임이 없습니다.'}</Empty>
        )}
        {list.data && list.data.items.length > 0 && (
          <>
            <ul className="divide-y divide-gray-100" data-testid="claim-list">
              {list.data.items.map((c) => (
                <li key={c.id} className="py-4 space-y-3" data-claim={c.id}>
                  <ClaimSummary claim={c} showGenerator onOpenManifest={onOpenManifest} />
                  {c.status === 'OPEN' && (
                    <div className="flex flex-wrap gap-2">
                      {(['accept', 'reject'] as const).map((decision) => {
                        const active = open?.id === c.id && open.decision === decision;
                        return (
                          <button
                            key={decision}
                            aria-expanded={active}
                            onClick={() => {
                              setDone(null);
                              setOpen(active ? null : { id: c.id, decision });
                            }}
                            className={SECONDARY}
                          >
                            {decision === 'accept' ? '수락' : '거절'}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {open?.id === c.id && c.status === 'OPEN' && (
                    <DecisionForm
                      key={open.decision}
                      claim={c}
                      decision={open.decision}
                      onCancel={() => setOpen(null)}
                      onReload={reload}
                      onDone={(result) => {
                        setDone(result);
                        reload();
                        window.scrollTo({ top: 0 });
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
            <Pager data={list.data} disabled={list.loading} onPageChange={(p) => onSelectionChange({ claimPage: p })} />
          </>
        )}
      </Card>
    </>
  );
}

interface DecisionFormProps {
  claim: Claim;
  decision: Decision;
  onCancel: () => void;
  onReload: () => void;
  onDone: (claim: Claim) => void;
}

function DecisionForm({ claim, decision, onCancel, onReload, onDone }: DecisionFormProps) {
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const accepting = decision === 'accept';
  const amount = claim.expectedAdjustAmount;

  // 정산 전이면 몇 월 정산이 필요한지 알려 준다. 클레임에는 계근한 달이 없어 불일치에서 읽는다. 못 받으면 달 없이 안내한다
  const needsPeriod = accepting && claim.settlementPeriod === null;
  const [measuredPeriod, setMeasuredPeriod] = useState<string>();
  useEffect(() => {
    if (!needsPeriod) return;
    let stale = false;
    getDiscrepancy(claim.discrepancyId)
      .then((d) => !stale && setMeasuredPeriod(d.period))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [needsPeriod, claim.discrepancyId]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const text = memo.trim();
      onDone(await (accepting ? acceptClaim(claim.id, text || undefined) : rejectClaim(claim.id, text)));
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
    >
      {accepting ? (
        <div data-testid="expected-adjust">
          <p className="text-sm font-bold text-gray-900">수락하면 배출사 원장에 조정을 넣습니다</p>
          {amount === null ? (
            <p className="mt-2 rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900 break-keep">
              <strong>정산 전</strong>이라 예상 조정액이 없습니다.{' '}
              {measuredPeriod ? settleFirst(measuredPeriod) : '이 인계서의 정산을 먼저 실행해야 수락할 수 있습니다.'}
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm">
                예상 조정액 <Amount value={amount} className="text-xl font-bold ml-1" />
                {claim.settlementPeriod && <span className="ml-2 text-gray-600">{formatPeriod(claim.settlementPeriod)} 정산에 반영</span>}
              </p>
              <p className="text-xs text-gray-600 mt-1">
                {amount === 0 ? '조정액이 0원이면 조정 원장을 만들지 않습니다.' : SIGN_HINT}
              </p>
            </>
          )}
        </div>
      ) : (
        <p className="text-sm font-bold text-gray-900">거절하면 불일치가 미처리로 돌아가고, 배출사가 다시 클레임을 낼 수 있습니다</p>
      )}
      <TextInput
        label={accepting ? '메모' : '거절 사유'}
        required={!accepting}
        value={memo}
        onChange={setMemo}
        placeholder="배출사에게 보입니다"
      />
      <ErrorNotice
        error={error}
        describe={(err) => describeSubmitError(err, measuredPeriod)}
        onReload={onReload}
        reloadLabel="목록 다시 불러오기"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy || (!accepting && !memo.trim())} className={PRIMARY}>
          {busy ? '처리 중...' : accepting ? '수락하기' : '거절하기'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className={SECONDARY}>
          취소
        </button>
        {USE_MOCK && (
          <button type="button" onClick={() => discrepancyMock.simulateDecidedElsewhere(claim.id)} className={MOCK_TOOL}>
            목: 다른 관리자가 먼저 처리한 흉내
          </button>
        )}
        {USE_MOCK && (
          <button type="button" onClick={() => discrepancyMock.simulateConflict()} className={MOCK_TOOL}>
            목: 동시 결정 흉내
          </button>
        )}
      </div>
    </form>
  );
}
