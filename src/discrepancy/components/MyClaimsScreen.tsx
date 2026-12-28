import { useCallback } from 'react';
import { RefreshCw } from 'lucide-react';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { Card, Empty, Field, SECONDARY, SIGN_HINT, Spinner } from '../../settlement/components/shared';
import { listClaims } from '../discrepancyApi';
import { CLAIM_STATUS_LABEL, describeDiscrepancyError } from '../labels';
import { FilterSelect, PAGE_SIZE, Pager, usePagedList } from './shared';
import { ClaimSummary } from './ClaimSummary';
import type { ScreenProps } from './DiscrepancyHome';

// 내 클레임 (배출사): 낸 클레임의 상태와 결정
export function MyClaimsScreen({ selection, onSelectionChange, onOpenManifest }: ScreenProps) {
  const status = selection.claimStatus === 'ALL' ? undefined : selection.claimStatus;
  const page = selection.claimPage ?? 0;
  const fetchPage = useCallback((p: number) => listClaims({ status, page: p, size: PAGE_SIZE }), [status]);
  const list = usePagedList(fetchPage, page, (p) => onSelectionChange({ claimPage: p }));

  return (
    <Card title={list.data ? `내 클레임 ${list.data.totalElements}건` : '내 클레임'}>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="상태">
          <FilterSelect
            value={status}
            labels={CLAIM_STATUS_LABEL}
            onChange={(s) => onSelectionChange({ claimStatus: s, claimPage: 0 })}
          />
        </Field>
        <button onClick={list.load} disabled={list.loading} className={SECONDARY}>
          <RefreshCw className={`w-4 h-4 ${list.loading ? 'animate-spin' : ''}`} />
          다시 불러오기
        </button>
      </div>
      <ErrorNotice error={list.error} describe={describeDiscrepancyError} onReload={list.load} reloadLabel="다시 불러오기" />
      {list.loading && !list.data && <Spinner />}
      {list.data && list.data.items.length === 0 && (
        <Empty>{status ? '조건에 맞는 클레임이 없습니다.' : '낸 클레임이 없습니다. 내 불일치에서 클레임을 낼 수 있습니다.'}</Empty>
      )}
      {list.data && list.data.items.length > 0 && (
        <>
          <ul className="divide-y divide-gray-100" data-testid="claim-list">
            {list.data.items.map((c) => (
              <li key={c.id} className="py-4" data-claim={c.id}>
                <ClaimSummary claim={c} onOpenManifest={onOpenManifest} />
              </li>
            ))}
          </ul>
          <Pager data={list.data} disabled={list.loading} onPageChange={(p) => onSelectionChange({ claimPage: p })} />
          <p className="text-xs text-gray-500">조정액의 {SIGN_HINT}</p>
        </>
      )}
    </Card>
  );
}
