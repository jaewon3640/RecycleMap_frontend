import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { listVehicles } from '../../dispatch/dispatchApi';
import type { Vehicle } from '../../dispatch/types';
import { ControlScreen } from './ControlScreen';
import { TrackScreen } from './TrackScreen';

type TrackingTab = 'control' | 'track';

// 고른 메뉴와 필터. 인계서 상세에 갔다 와도 유지되도록 App이 들고 있는다. 고르지 않은 값은 비어 있다.
export interface TrackingSelection {
  tab?: TrackingTab;
  date?: string; // 관제 날짜. 비어 있으면 오늘(자정이 지나면 따라간다)
  vehicleId?: number;
  trackDate?: string;
  trackVehicleId?: number;
}

export interface ScreenProps {
  selection: TrackingSelection;
  onSelectionChange: (patch: TrackingSelection) => void;
  vehicles: Vehicle[] | null; // 불러오기 전 null
}

const TABS: Array<{ id: TrackingTab; label: string }> = [
  { id: 'control', label: '실시간 관제' },
  { id: 'track', label: '과거 궤적' },
];

interface TrackingHomeProps {
  selection: TrackingSelection;
  onSelectionChange: Dispatch<SetStateAction<TrackingSelection>>;
  onOpenManifest: (id: number) => void;
}

export function TrackingHome({ selection, onSelectionChange, onOpenManifest }: TrackingHomeProps) {
  const tab = selection.tab ?? 'control';
  const update = useCallback(
    (patch: TrackingSelection) => onSelectionChange((prev) => ({ ...prev, ...patch })),
    [onSelectionChange],
  );

  // 차량 색(배차 보드와 같은 순서), 차고 위치, 과거 궤적의 차량 선택에 쓴다
  const [vehicles, setVehicles] = useState<Vehicle[] | null>(null);
  const [vehiclesError, setVehiclesError] = useState<unknown>(null);
  const loadVehicles = useCallback(() => {
    setVehiclesError(null);
    listVehicles().then(setVehicles, setVehiclesError);
  }, []);
  useEffect(loadVehicles, [loadVehicles]);

  const screen: ScreenProps = { selection, onSelectionChange: update, vehicles };

  return (
    <div className="space-y-5">
      <nav aria-label="관제 메뉴" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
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
      {tab === 'control' ? (
        <ControlScreen {...screen} onOpenManifest={onOpenManifest} />
      ) : (
        <TrackScreen {...screen} vehiclesError={vehiclesError} onReloadVehicles={loadVehicles} />
      )}
    </div>
  );
}
