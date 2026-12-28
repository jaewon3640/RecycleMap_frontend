import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Plus } from 'lucide-react';
import type { CompanyRole, WasteType } from '../../manifest/types';
import { COMPANY_ROLE_LABEL } from '../../manifest/labels';
import { listWasteTypes } from '../../manifest/manifestApi';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { createUnitPrice, listUnitPrices } from '../settlementApi';
import type { UnitPrice } from '../types';
import { MAX_WON, describeSettlementError, formatWon, kstDate } from '../labels';
import { Card, FIELD, Field, PRIMARY, Spinner } from './shared';

const ROLES: CompanyRole[] = ['EMITTER', 'TRANSPORTER', 'PROCESSOR'];

// 단가 (ADMIN): 종류×역할 표. 기존 단가는 고치지 않고 새 적용 시작일로 추가한다.
export function PriceScreen() {
  const [prices, setPrices] = useState<UnitPrice[]>([]);
  const [wasteTypes, setWasteTypes] = useState<WasteType[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [wasteTypeId, setWasteTypeId] = useState('');
  const [partyRole, setPartyRole] = useState<CompanyRole>('EMITTER');
  const [pricePerTon, setPricePerTon] = useState('');
  const [validFrom, setValidFrom] = useState(() => kstDate());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [added, setAdded] = useState<UnitPrice | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [ps, ws] = await Promise.all([listUnitPrices(), listWasteTypes()]);
      setPrices(ps);
      setWasteTypes(ws);
    } catch (err) {
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const byCell = useMemo(() => {
    const m = new Map<string, UnitPrice[]>();
    [...prices]
      .sort((a, b) => b.validFrom.localeCompare(a.validFrom))
      .forEach((p) => {
        const k = `${p.wasteType.id}-${p.partyRole}`;
        m.set(k, [...(m.get(k) ?? []), p]);
      });
    return m;
  }, [prices]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setAdded(null);
    try {
      setAdded(
        await createUnitPrice({ wasteTypeId: Number(wasteTypeId), partyRole, pricePerTon: Number(pricePerTon), validFrom }),
      );
      setPricePerTon('');
      await load();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Spinner />;
  return (
    <>
      <Card title="새 단가 추가">
        <form onSubmit={onSubmit} aria-label="단가 추가" className="flex flex-wrap items-end gap-3">
          <Field label="폐기물 종류">
            <select required value={wasteTypeId} onChange={(e) => setWasteTypeId(e.target.value)} className={FIELD}>
              <option value="">종류 선택</option>
              {wasteTypes.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="역할">
            <select value={partyRole} onChange={(e) => setPartyRole(e.target.value as CompanyRole)} className={FIELD}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {COMPANY_ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="단가 (원/톤)">
            <input
              type="number"
              required
              min={0}
              max={MAX_WON}
              step={1}
              inputMode="numeric"
              value={pricePerTon}
              onChange={(e) => setPricePerTon(e.target.value)}
              className={`${FIELD} w-36 text-right tabular-nums`}
            />
          </Field>
          <Field label="적용 시작일">
            <input type="date" required value={validFrom} onChange={(e) => setValidFrom(e.target.value)} className={FIELD} />
          </Field>
          <button type="submit" disabled={busy} className={PRIMARY}>
            <Plus className="w-4 h-4" />
            {busy ? '추가 중...' : '단가 추가'}
          </button>
        </form>
        <p className="text-xs text-gray-500">
          기존 단가는 고치지 않습니다. 인계서가 처리된 날에 적용되던 단가로 정산하며, 이미 정산된 원장은 바뀌지 않습니다.
        </p>
      </Card>

      <ErrorNotice error={error} describe={describeSettlementError} />
      {added && (
        <div role="status" className="rounded-xl bg-green-50 border-2 border-green-200 p-4 text-sm text-green-900 flex gap-3">
          <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
          <p className="font-bold">
            {added.wasteType.name} {COMPANY_ROLE_LABEL[added.partyRole]} 단가 {formatWon(added.pricePerTon)}/톤을 {added.validFrom}
            부터 적용합니다.
          </p>
        </div>
      )}
      <ErrorNotice error={loadError} describe={describeSettlementError} />

      {!loadError && (
        <Card title="종류별 단가 (원/톤)">
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="price-table">
              <thead>
                <tr className="text-xs text-gray-500 border-b border-gray-100 text-left">
                  <th className="font-medium py-2 pr-3">폐기물 종류</th>
                  {ROLES.map((r) => (
                    <th key={r} className="font-medium py-2 pr-3">
                      {COMPANY_ROLE_LABEL[r]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {wasteTypes.map((w) => (
                  <tr key={w.id} className="border-b border-gray-50 align-top">
                    <th className="text-left font-semibold py-3 pr-3 whitespace-nowrap">
                      {w.name} <span className="text-xs font-normal text-gray-500">{w.code}</span>
                    </th>
                    {ROLES.map((r) => (
                      <td key={r} className="py-3 pr-3 whitespace-nowrap">
                        <PriceCell prices={byCell.get(`${w.id}-${r}`) ?? []} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}

// 지금 적용되는 단가를 크게, 예정과 지난 단가를 아래에 작게. prices는 적용 시작일이 늦은 것부터.
function PriceCell({ prices }: { prices: UnitPrice[] }) {
  const today = kstDate();
  const current = prices.find((p) => p.validFrom <= today);
  const others = prices.filter((p) => p !== current);
  return (
    <>
      {current ? (
        <p className="tabular-nums">
          <span className="font-bold text-gray-900">{current.pricePerTon.toLocaleString('ko-KR')}</span>{' '}
          <span className="text-xs text-gray-500">{current.validFrom}~</span>
        </p>
      ) : (
        <p className="font-semibold text-amber-700">단가 없음</p>
      )}
      {others.map((p) => (
        <p key={p.id} className="text-xs text-gray-500 tabular-nums">
          {p.validFrom > today ? '예정' : '이전'} {p.pricePerTon.toLocaleString('ko-KR')} ({p.validFrom}~)
        </p>
      ))}
    </>
  );
}
