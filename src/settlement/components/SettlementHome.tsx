import type { ManifestUser } from '../../manifest/types';
import type { LedgerType } from '../types';
import { currentPeriod } from '../labels';
import { SummaryScreen } from './SummaryScreen';
import { LedgerScreen } from './LedgerScreen';
import { BalanceScreen } from './BalanceScreen';
import { MoneyScreen } from './MoneyScreen';
import { PriceScreen } from './PriceScreen';
import { ReconcileScreen } from './ReconcileScreen';

export type SettlementTab = 'summary' | 'ledger' | 'balance' | 'money' | 'price' | 'reconcile';

// 고른 메뉴와 필터. 인계서 상세에 갔다 와도 유지되도록 App이 들고 있는다. 고르지 않은 값은 비어 있다.
export interface SettlementSelection {
  tab?: SettlementTab;
  period?: string; // 요약·지급 화면의 기간
  ledgerPeriod?: string;
  ledgerType?: LedgerType;
  ledgerCompanyId?: number; // ADMIN만
  balanceCompanyId?: number; // ADMIN만
}

// 계약 §4: 원장·잔액은 모든 역할, 나머지는 ADMIN
const TABS: Array<{ id: SettlementTab; label: string; adminOnly: boolean }> = [
  { id: 'summary', label: '정산 요약', adminOnly: true },
  { id: 'ledger', label: '원장', adminOnly: false },
  { id: 'balance', label: '잔액', adminOnly: false },
  { id: 'money', label: '지급·입금·조정', adminOnly: true },
  { id: 'price', label: '단가', adminOnly: true },
  { id: 'reconcile', label: '대사', adminOnly: true },
];

interface SettlementHomeProps {
  user: ManifestUser;
  selection: SettlementSelection;
  onSelectionChange: (selection: SettlementSelection) => void;
  onOpenManifest: (id: number) => void;
}

export default function SettlementHome({ user, selection, onSelectionChange, onOpenManifest }: SettlementHomeProps) {
  const isAdmin = user.role === 'ADMIN';
  const tabs = TABS.filter((t) => isAdmin || !t.adminOnly);
  const tab = tabs.find((t) => t.id === selection.tab)?.id ?? tabs[0].id;
  const period = selection.period ?? currentPeriod();
  const update = (patch: SettlementSelection) => onSelectionChange({ ...selection, ...patch });

  return (
    <div className="space-y-5">
      <nav aria-label="정산 메뉴" className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => update({ tab: t.id })}
            className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
              tab === t.id
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === 'summary' && (
        <SummaryScreen
          period={period}
          onPeriodChange={(p) => update({ period: p })}
          onOpenManifest={onOpenManifest}
          onOpenLedger={(companyId) =>
            update({ tab: 'ledger', ledgerCompanyId: companyId, ledgerPeriod: period, ledgerType: undefined })
          }
        />
      )}
      {tab === 'ledger' && (
        <LedgerScreen isAdmin={isAdmin} selection={selection} onSelectionChange={update} onOpenManifest={onOpenManifest} />
      )}
      {tab === 'balance' && (
        <BalanceScreen
          isAdmin={isAdmin}
          companyId={selection.balanceCompanyId}
          onCompanyChange={(id) => update({ balanceCompanyId: id })}
        />
      )}
      {tab === 'money' && <MoneyScreen period={period} onPeriodChange={(p) => update({ period: p })} />}
      {tab === 'price' && <PriceScreen />}
      {tab === 'reconcile' && <ReconcileScreen />}
    </div>
  );
}
