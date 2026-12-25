import { useCallback, useEffect, useRef, useState } from 'react';
import type { CompanyRef } from '../../manifest/types';
import { COMPANY_ROLE_LABEL, formatDateTime } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { listBalances, listLedger } from '../settlementApi';
import type { LedgerEntry, LedgerType } from '../types';
import { LEDGER_TYPES } from '../types';
import { LEDGER_TYPE_LABEL, describeSettlementError } from '../labels';
import type { SettlementSelection } from './SettlementHome';
import { Amount, Card, Empty, FIELD, Field, PeriodSelect, SECONDARY, SIGN_HINT, Spinner } from './shared';

const PAGE_SIZE = 20;

interface LedgerScreenProps {
  isAdmin: boolean;
  selection: SettlementSelection;
  onSelectionChange: (patch: SettlementSelection) => void;
  onOpenManifest: (id: number) => void;
}

// 원장: ADMIN은 전체, 다른 역할은 자기 회사만(서버가 거른다)
export function LedgerScreen({ isAdmin, selection, onSelectionChange, onOpenManifest }: LedgerScreenProps) {
  const { ledgerPeriod: period, ledgerType: type } = selection;
  const companyId = isAdmin ? selection.ledgerCompanyId : undefined;
  const [companies, setCompanies] = useState<CompanyRef[]>([]);
  const [items, setItems] = useState<LedgerEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    if (!isAdmin) return;
    // 회사 필터는 부가 기능이라 실패해도 원장은 그대로 보여 준다
    listBalances()
      .then((bs) => setCompanies(bs.map((b) => b.company)))
      .catch(() => setCompanies([]));
  }, [isAdmin]);

  const load = useCallback(
    async (cursor: string | null) => {
      const seq = ++requestSeq.current;
      if (cursor) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const page = await listLedger({ companyId, period, type, cursor, size: PAGE_SIZE });
        if (seq !== requestSeq.current) return;
        setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
      } catch (err) {
        if (seq !== requestSeq.current) return;
        if (!cursor) {
          setItems([]);
          setNextCursor(null);
        }
        setError(err);
      } finally {
        if (seq === requestSeq.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [companyId, period, type],
  );

  useEffect(() => {
    load(null);
  }, [load]);

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="기간">
            <PeriodSelect allowAll value={period ?? ''} onChange={(p) => onSelectionChange({ ledgerPeriod: p || undefined })} />
          </Field>
          <Field label="종류">
            <select
              value={type ?? ''}
              onChange={(e) => onSelectionChange({ ledgerType: (e.target.value || undefined) as LedgerType | undefined })}
              className={FIELD}
            >
              <option value="">전체 종류</option>
              {LEDGER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {LEDGER_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </Field>
          {isAdmin && (
            <Field label="회사">
              <select
                value={companyId ?? ''}
                onChange={(e) => onSelectionChange({ ledgerCompanyId: e.target.value ? Number(e.target.value) : undefined })}
                className={FIELD}
              >
                <option value="">전체 회사</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({COMPANY_ROLE_LABEL[c.role]})
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <p className="text-xs text-gray-500">{SIGN_HINT} 원장은 고치지 않고 추가만 합니다.</p>
      </Card>

      <ErrorNotice error={error} describe={describeSettlementError} />

      {loading ? (
        <Spinner />
      ) : (
        !(error && items.length === 0) && (
          <Card title="원장">
            {items.length === 0 ? (
              <Empty>조건에 맞는 원장이 없습니다.</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="ledger-table">
                  <thead>
                    <tr className="text-xs text-gray-500 border-b border-gray-100 text-left whitespace-nowrap">
                      <th className="font-medium py-2 pr-3">번호</th>
                      <th className="font-medium py-2 pr-3">기간</th>
                      <th className="font-medium py-2 pr-3">회사</th>
                      <th className="font-medium py-2 pr-3">종류</th>
                      <th className="font-medium py-2 pr-3 text-right">금액</th>
                      <th className="font-medium py-2 pr-3">근거</th>
                      <th className="font-medium py-2">기록 시각</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((l) => (
                      <tr key={l.id} className="border-b border-gray-50 whitespace-nowrap">
                        <td className="py-2 pr-3 text-xs text-gray-500 font-mono">#{l.id}</td>
                        <td className="py-2 pr-3 tabular-nums">{l.period}</td>
                        <td className="py-2 pr-3 font-semibold">{l.company.name}</td>
                        <td className="py-2 pr-3">{LEDGER_TYPE_LABEL[l.type] ?? l.type}</td>
                        <td className="py-2 pr-3 text-right font-bold">
                          <Amount value={l.amount} />
                        </td>
                        <td className="py-2 pr-3 text-gray-600">
                          {l.manifestId !== null && (
                            <button onClick={() => onOpenManifest(l.manifestId!)} className="underline">
                              인계서 #{l.manifestId}
                            </button>
                          )}
                          {l.memo && <span className="ml-1">{l.memo}</span>}
                        </td>
                        <td className="py-2 text-xs text-gray-500">{formatDateTime(l.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {nextCursor && (
              <div className="flex justify-center">
                <button onClick={() => load(nextCursor)} disabled={loadingMore} className={SECONDARY}>
                  {loadingMore ? '불러오는 중...' : '더 보기'}
                </button>
              </div>
            )}
          </Card>
        )
      )}
    </>
  );
}
