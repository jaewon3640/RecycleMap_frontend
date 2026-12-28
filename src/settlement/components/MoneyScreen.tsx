import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Plus, Send, X } from 'lucide-react';
import { USE_MOCK, listCompanies } from '../../manifest/manifestApi';
import type { Company } from '../../manifest/types';
import { COMPANY_ROLE_LABEL } from '../../manifest/labels';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { listBalances, sendAdjustment, sendPayments, sendReceipts } from '../settlementApi';
import { settlementMock } from '../mock/settlementMock';
import type { CompanyBalance, MoneyResponse } from '../types';
import { useIdempotentSubmit } from '../idempotency';
import { MAX_MEMO, MAX_WON, describeMoneyError, describeSettlementError, formatSigned, formatWon } from '../labels';
import { Card, FIELD, Field, MOCK_TOOL, PRIMARY, PeriodSelect, SECONDARY, SIGN_HINT } from './shared';

type Kind = 'payment' | 'receipt' | 'adjust';
const KINDS: Array<{ id: Kind; label: string }> = [
  { id: 'payment', label: '지급' },
  { id: 'receipt', label: '입금 확인' },
  { id: 'adjust', label: '조정' },
];

interface MoneyScreenProps {
  period: string;
  onPeriodChange: (period: string) => void;
}

// 지급·입금·조정 (ADMIN). 세 폼은 멱등 키를 따로 갖는다. 탭을 오가도 입력과 키가 남도록 숨기기만 한다.
export function MoneyScreen({ period, onPeriodChange }: MoneyScreenProps) {
  const [kind, setKind] = useState<Kind>('payment');
  const [balances, setBalances] = useState<CompanyBalance[] | null>(null); // 받기 전에는 null
  const [companies, setCompanies] = useState<Company[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [companiesError, setCompaniesError] = useState<unknown>(null);

  const loadBalances = useCallback(async () => {
    try {
      setBalances(await listBalances());
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    loadBalances();
  }, [loadBalances]);

  // 잔액 목록에는 원장이 있는 회사만 있다. 조정은 모든 회사가 대상이라 회사 목록을 따로 받는다 (§2d-5)
  useEffect(() => {
    listCompanies().then(setCompanies).catch(setCompaniesError);
  }, []);

  const common = { period, onPeriodChange, onSettled: loadBalances };
  return (
    <>
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="돈의 종류">
        {KINDS.map((k) => (
          <button
            key={k.id}
            role="tab"
            aria-selected={kind === k.id}
            onClick={() => setKind(k.id)}
            className={`px-4 py-2 rounded-xl text-sm font-bold border-2 ${
              kind === k.id ? 'border-green-500 bg-green-50 text-green-800' : 'border-gray-200 bg-white text-gray-600'
            }`}
          >
            {k.label}
          </button>
        ))}
        {USE_MOCK && (
          <button onClick={() => settlementMock.simulateLostResponse()} className={MOCK_TOOL}>
            목: 다음 요청의 응답 유실 흉내
          </button>
        )}
      </div>
      <ErrorNotice error={error} describe={describeSettlementError} />
      <div hidden={kind !== 'payment'}>
        <TransferForm kind="payment" balances={balances ?? []} {...common} />
      </div>
      <div hidden={kind !== 'receipt'}>
        <TransferForm kind="receipt" balances={balances ?? []} {...common} />
      </div>
      <div hidden={kind !== 'adjust'}>
        <ErrorNotice error={companiesError} describe={describeSettlementError} className="mb-4" />
        <AdjustForm companies={companies} balances={balances} {...common} />
      </div>
    </>
  );
}

interface FormProps extends MoneyScreenProps {
  onSettled: () => void;
}

interface Row {
  companyId: string;
  amount: string;
  memo: string;
}
const EMPTY_ROW: Row = { companyId: '', amount: '', memo: '' };

// 지급(운반·처리 회사에 보냄)과 입금 확인(배출 회사가 냄)은 대상과 부호만 다르다
function TransferForm({
  kind,
  period,
  onPeriodChange,
  balances,
  onSettled,
}: FormProps & { kind: 'payment' | 'receipt'; balances: CompanyBalance[] }) {
  const isPayment = kind === 'payment';
  const verb = isPayment ? '지급' : '입금 확인';
  const [rows, setRows] = useState<Row[]>([EMPTY_ROW]);
  const { key, busy, error, result, submit, startNew } = useIdempotentSubmit();

  const targets = balances.filter((b) => (b.company.role === 'EMITTER') !== isPayment);
  const dueOf = (companyId: string) => {
    const b = targets.find((x) => String(x.company.id) === companyId);
    return b ? Math.max(0, isPayment ? -b.balance : b.balance) : null;
  };
  const edit = (i: number, patch: Partial<Row>) => setRows((prev) => prev.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const total = rows.reduce((s, r) => s + (Number(r.amount) || 0), 0);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const items = rows.map((r) => ({
      companyId: Number(r.companyId),
      amount: Number(r.amount),
      memo: r.memo.trim() || null,
    }));
    const ok = await submit((k) => (isPayment ? sendPayments(period, { items }, k) : sendReceipts(period, { items }, k)));
    if (ok) setRows([EMPTY_ROW]);
    onSettled(); // 실패해도 잔액이 바뀌었을 수 있어 다시 조회한다
  };

  return (
    <Card title={isPayment ? '운반·처리 회사에 지급' : '배출 회사 입금 확인'}>
      <form onSubmit={onSubmit} aria-label={verb} className="space-y-4">
        {/* 보내는 동안 입력을 막는다: 성공하면 폼을 비우므로 그 사이에 쓴 내용이 사라진다 */}
        <fieldset disabled={busy} className="space-y-4">
          <Field label="정산 기간">
            <PeriodSelect value={period} onChange={onPeriodChange} />
          </Field>
          {rows.map((r, i) => {
            const due = dueOf(r.companyId);
            return (
              <div key={i} className="flex flex-wrap items-end gap-3 border-t border-gray-100 pt-3">
                <Field label="회사">
                  <select required value={r.companyId} onChange={(e) => edit(i, { companyId: e.target.value })} className={FIELD}>
                    <option value="">회사 선택</option>
                    {targets.map((b) => (
                      <option key={b.company.id} value={b.company.id}>
                        {b.company.name} ({COMPANY_ROLE_LABEL[b.company.role]})
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="금액 (원)">
                  <input
                    type="number"
                    required
                    min={1}
                    max={MAX_WON}
                    step={1}
                    inputMode="numeric"
                    value={r.amount}
                    onChange={(e) => edit(i, { amount: e.target.value })}
                    className={`${FIELD} w-36 text-right tabular-nums`}
                  />
                </Field>
                <Field label="메모 (선택)">
                  <input maxLength={MAX_MEMO} value={r.memo} onChange={(e) => edit(i, { memo: e.target.value })} className={`${FIELD} w-48`} />
                </Field>
                {due !== null && (
                  <span className="text-xs text-gray-600 pb-2.5">
                    {isPayment ? '줄 돈' : '낼 돈'} {formatWon(due)}{' '}
                    {due > 0 && (
                      <button type="button" onClick={() => edit(i, { amount: String(due) })} className="underline font-semibold">
                        전액 입력
                      </button>
                    )}
                  </span>
                )}
                {rows.length > 1 && (
                  <button
                    type="button"
                    aria-label={`${i + 1}번째 줄 삭제`}
                    onClick={() => setRows((prev) => prev.filter((_, k) => k !== i))}
                    className="p-2 text-gray-500 hover:text-red-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => setRows((prev) => [...prev, EMPTY_ROW])} className={SECONDARY}>
              <Plus className="w-4 h-4" />
              회사 추가
            </button>
            <button type="submit" className={PRIMARY}>
              <Send className="w-4 h-4" />
              {busy ? '보내는 중...' : `${formatWon(total)} ${verb}`}
            </button>
          </div>
        </fieldset>
        <Outcome verb={verb} idempotencyKey={key} error={error} result={result} onStartNew={startNew} />
      </form>
    </Card>
  );
}

function AdjustForm({
  period,
  onPeriodChange,
  companies,
  balances,
  onSettled,
}: FormProps & { companies: Company[]; balances: CompanyBalance[] | null }) {
  const [companyId, setCompanyId] = useState('');
  const [sign, setSign] = useState<1 | -1>(1);
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const { key, busy, error, result, submit, startNew } = useIdempotentSubmit();
  const signed = sign * (Number(amount) || 0);
  const balanceLabel = (id: number) => {
    if (!balances) return ''; // 잔액을 모를 때 "원장 없음"이라고 하지 않는다
    const b = balances.find((x) => x.company.id === id);
    return b ? `, 잔액 ${formatSigned(b.balance)}` : ', 원장 없음';
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await submit((k) =>
      sendAdjustment({ companyId: Number(companyId), amount: signed, period, memo: memo.trim() }, k),
    );
    if (ok) {
      setCompanyId('');
      setAmount('');
      setMemo('');
    }
    onSettled();
  };

  return (
    <Card title="수동 조정">
      <form onSubmit={onSubmit} aria-label="조정" className="space-y-4">
        <fieldset disabled={busy} className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="정산 기간">
              <PeriodSelect value={period} onChange={onPeriodChange} />
            </Field>
            <Field label="회사">
              <select required value={companyId} onChange={(e) => setCompanyId(e.target.value)} className={FIELD}>
                <option value="">회사 선택</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({COMPANY_ROLE_LABEL[c.role]}
                    {balanceLabel(c.id)})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="방향">
              <select value={sign} onChange={(e) => setSign(Number(e.target.value) as 1 | -1)} className={FIELD}>
                <option value={1}>+ 회사가 낼 돈 늘리기</option>
                <option value={-1}>− 회사에 줄 돈 늘리기</option>
              </select>
            </Field>
            <Field label="금액 (원)">
              <input
                type="number"
                required
                min={1}
                max={MAX_WON}
                step={1}
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={`${FIELD} w-36 text-right tabular-nums`}
              />
            </Field>
            <Field label="사유 (필수)">
              <input
                required
                pattern=".*\S.*"
                title="조정 사유를 입력하세요"
                maxLength={MAX_MEMO}
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                className={`${FIELD} w-60`}
              />
            </Field>
          </div>
          <button type="submit" className={PRIMARY}>
            <Send className="w-4 h-4" />
            {busy ? '보내는 중...' : `${formatSigned(signed)} 조정`}
          </button>
        </fieldset>
        <p className="text-xs text-gray-500">{SIGN_HINT}</p>
        <Outcome verb="조정" idempotencyKey={key} error={error} result={result} onStartNew={startNew} />
      </form>
    </Card>
  );
}

function Outcome({
  verb,
  idempotencyKey,
  error,
  result,
  onStartNew,
}: {
  verb: string;
  idempotencyKey: string;
  error: unknown;
  result: MoneyResponse | null;
  onStartNew: () => void;
}) {
  return (
    <>
      <ErrorNotice error={error} describe={describeMoneyError} onReload={onStartNew} reloadLabel="원장을 확인했습니다. 새 요청으로 시작" />
      {result && (
        <div
          role="status"
          className={`rounded-xl border-2 p-4 text-sm flex gap-3 ${
            result.replayed ? 'bg-sky-50 border-sky-200 text-sky-900' : 'bg-green-50 border-green-200 text-green-900'
          }`}
        >
          <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
          <div>
            <p className="font-bold">{result.replayed ? '이미 처리됨' : `${verb}을 기록했습니다`}</p>
            <p>
              {result.replayed && '앞서 보낸 요청이 이미 반영되어 있어 원장에 다시 쓰지 않았습니다. '}
              {result.ledgerIds.length > 0 && `원장 ${result.ledgerIds.map((id) => `#${id}`).join(', ')}`}
            </p>
          </div>
        </div>
      )}
      {USE_MOCK && (
        <p className="text-xs text-gray-400 font-mono break-all" data-testid="idempotency-key">
          Idempotency-Key {idempotencyKey}
        </p>
      )}
    </>
  );
}
