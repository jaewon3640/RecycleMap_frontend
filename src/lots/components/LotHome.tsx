import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { USE_MOCK, listCompanies } from '../../manifest/manifestApi';
import type { Company, ManifestUser } from '../../manifest/types';
import { Card, Empty, FIELD, Field } from '../../settlement/components/shared';
import { MOCK_LOT_ERRORS, lotMock } from '../mock/lotMock';
import type { LotErrorCode } from '../types';
import { OeeScreen } from './OeeScreen';
import { TraceScreen } from './TraceScreen';
import { WorkScreen } from './WorkScreen';

export type LotTab = 'work' | 'trace' | 'oee';
export interface TraceTarget {
  kind: 'OUTPUT' | 'MANIFEST'; // OUTPUT이면 역방향, MANIFEST면 정방향
  id: number;
}

// 고른 메뉴와 대상. 인계서 상세에 갔다 와도 유지되도록 App이 들고 있는다. 고르지 않은 값은 비어 있다.
export interface LotSelection {
  tab?: LotTab;
  processorId?: number; // ADMIN만
  lineId?: number; // 작업과 가동률이 같이 쓴다
  lotId?: number; // 펼쳐 본 지난 로트
  trace?: TraceTarget;
  from?: string;
  to?: string;
}

export interface ScreenProps {
  selection: LotSelection;
  onSelectionChange: (patch: LotSelection) => void;
}

const TABS: Array<{ id: LotTab; label: string }> = [
  { id: 'work', label: '라인·로트 작업' },
  { id: 'trace', label: '로트 추적' },
  { id: 'oee', label: '라인 가동률' },
];

interface LotHomeProps {
  user: ManifestUser;
  selection: LotSelection;
  onSelectionChange: Dispatch<SetStateAction<LotSelection>>;
  onOpenManifest: (id: number) => void;
}

// 처리자는 자기 회사, ADMIN은 처리 회사를 골라서 본다. 배출자는 추적만 본다(§3c-12·13)
export default function LotHome({ user, selection, onSelectionChange, onOpenManifest }: LotHomeProps) {
  const isAdmin = user.role === 'ADMIN';
  const isEmitter = user.role === 'EMITTER_STAFF';
  const tab = isEmitter ? 'trace' : (selection.tab ?? 'work');
  const processorId = isAdmin ? selection.processorId : isEmitter ? undefined : user.company?.id;
  // 함수형 갱신: 응답을 기다리는 사이에 바꾼 메뉴를 옛 값으로 되돌리지 않는다
  const update = useCallback(
    (patch: LotSelection) => onSelectionChange((prev) => ({ ...prev, ...patch })),
    [onSelectionChange],
  );

  const [processors, setProcessors] = useState<Company[]>([]);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (isAdmin) listCompanies('PROCESSOR').then(setProcessors, setError);
  }, [isAdmin]);

  const screen: ScreenProps = { selection, onSelectionChange: update };

  return (
    <div className="space-y-5">
      <div className={isEmitter ? 'hidden' : 'flex flex-wrap items-center gap-2'}>
        {!isEmitter && (
          <nav aria-label="로트 메뉴" className="flex flex-wrap gap-2">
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
        )}
        {USE_MOCK && !isEmitter && (
          <label className="ml-auto flex items-center gap-2 text-xs text-amber-800">
            목: 다음 저장을 오류로
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) lotMock.failNext(e.target.value as LotErrorCode);
                e.target.value = '';
              }}
              className="px-2 py-1 rounded-md border border-amber-200 bg-amber-50"
            >
              <option value="">고르기</option>
              {MOCK_LOT_ERRORS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {isAdmin && (
        <Card>
          <Field label="처리 회사">
            <select
              value={processorId ?? ''}
              onChange={(e) =>
                update({ processorId: e.target.value ? Number(e.target.value) : undefined, lineId: undefined, lotId: undefined })
              }
              className={FIELD}
            >
              <option value="">처리 회사 선택</option>
              {processors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.district}
                </option>
              ))}
            </select>
          </Field>
          <ErrorNotice error={error} />
        </Card>
      )}

      {/* 추적은 번호만 알면 처리 회사를 고르지 않아도 된다 */}
      {tab === 'trace' ? (
        <TraceScreen {...screen} processorId={processorId} onOpenManifest={onOpenManifest} />
      ) : processorId === undefined ? (
        <Card>
          <Empty>처리 회사를 고르면 라인을 보여 줍니다.</Empty>
        </Card>
      ) : tab === 'work' ? (
        <WorkScreen key={processorId} {...screen} processorId={processorId} onOpenManifest={onOpenManifest} />
      ) : (
        <OeeScreen key={processorId} {...screen} processorId={processorId} isAdmin={isAdmin} />
      )}
    </div>
  );
}
