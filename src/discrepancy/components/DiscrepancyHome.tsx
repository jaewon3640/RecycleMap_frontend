import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { ManifestUser } from '../../manifest/types';
import { currentPeriod } from '../../settlement/labels';
import { listClaims, listDiscrepancies } from '../discrepancyApi';
import type { ClaimStatus, DiscrepancyMethod, DiscrepancyStatus } from '../types';
import { RunScreen } from './RunScreen';
import { SpcScreen } from './SpcScreen';
import { ClaimDecisionScreen } from './ClaimDecisionScreen';
import { MyDiscrepancyScreen } from './MyDiscrepancyScreen';
import { MyClaimsScreen } from './MyClaimsScreen';

export type DiscrepancyTab = 'runs' | 'spc' | 'decisions' | 'mine' | 'my-claims';

// 고른 메뉴와 필터. 인계서 상세에 갔다 와도 유지되도록 App이 들고 있는다. 고르지 않은 값은 비어 있다.
export interface DiscrepancySelection {
  tab?: DiscrepancyTab;
  period?: string; // 대사·SPC 화면의 기간
  method?: DiscrepancyMethod;
  status?: DiscrepancyStatus;
  page?: number;
  spcGeneratorId?: number;
  claimStatus?: ClaimStatus | 'ALL'; // 관리자 화면의 기본은 검토 중
  claimPage?: number;
}

export interface ScreenProps {
  selection: DiscrepancySelection;
  onSelectionChange: (patch: DiscrepancySelection) => void;
  onOpenManifest: (id: number) => void;
}

const ADMIN_TABS: Array<{ id: DiscrepancyTab; label: string }> = [
  { id: 'runs', label: '계근 대사' },
  { id: 'spc', label: 'SPC 관리도' },
  { id: 'decisions', label: '클레임 처리' },
];
const EMITTER_TABS: Array<{ id: DiscrepancyTab; label: string }> = [
  { id: 'mine', label: '내 불일치' },
  { id: 'my-claims', label: '내 클레임' },
];

interface DiscrepancyHomeProps {
  user: ManifestUser;
  selection: DiscrepancySelection;
  onSelectionChange: Dispatch<SetStateAction<DiscrepancySelection>>;
  onOpenManifest: (id: number) => void;
}

export default function DiscrepancyHome({ user, selection, onSelectionChange, onOpenManifest }: DiscrepancyHomeProps) {
  const isAdmin = user.role === 'ADMIN';
  const tabs = isAdmin ? ADMIN_TABS : EMITTER_TABS;
  const tab = tabs.find((t) => t.id === selection.tab)?.id ?? tabs[0].id;
  // 함수형 갱신: 응답을 기다리는 사이에 바꾼 메뉴를 옛 값으로 되돌리지 않는다
  const update = useCallback(
    (patch: DiscrepancySelection) => onSelectionChange((prev) => ({ ...prev, ...patch })),
    [onSelectionChange],
  );

  // 관리자 알림(계약 §3): 별도 알림 대신 메뉴에 남은 건수를 붙인다. 못 받으면 붙이지 않는다
  const [counts, setCounts] = useState<Partial<Record<DiscrepancyTab, number>>>({});
  const refreshCounts = useCallback(() => {
    if (!isAdmin) return;
    Promise.all([listDiscrepancies({ status: 'OPEN', size: 1 }), listClaims({ status: 'OPEN', size: 1 })])
      .then(([d, c]) => setCounts({ runs: d.totalElements, decisions: c.totalElements }))
      .catch(() => {});
  }, [isAdmin]);
  useEffect(refreshCounts, [refreshCounts]);

  const screen: ScreenProps = {
    selection: { ...selection, period: selection.period ?? currentPeriod() },
    onSelectionChange: update,
    onOpenManifest,
  };

  return (
    <div className="space-y-5">
      <nav aria-label="계근 대사 메뉴" className="flex flex-wrap gap-2">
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
            {!!counts[t.id] && (
              <span className="ml-1.5 px-1.5 rounded-full bg-amber-100 text-amber-900 text-xs tabular-nums" data-testid={`count-${t.id}`}>
                {counts[t.id]}
                <span className="sr-only">건 미처리</span>
              </span>
            )}
          </button>
        ))}
      </nav>

      {tab === 'runs' && <RunScreen {...screen} onChanged={refreshCounts} />}
      {tab === 'spc' && <SpcScreen {...screen} />}
      {tab === 'decisions' && <ClaimDecisionScreen {...screen} onChanged={refreshCounts} />}
      {tab === 'mine' && <MyDiscrepancyScreen {...screen} />}
      {tab === 'my-claims' && <MyClaimsScreen {...screen} />}
    </div>
  );
}
