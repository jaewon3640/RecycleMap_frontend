import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type { Company, ManifestUser } from '../../manifest/types';
import type { PendingStatus } from '../types';
import { USE_MOCK, listCompanies } from '../../manifest/manifestApi';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { Card, Empty, FIELD, Field } from '../../settlement/components/shared';
import { FeedScreen } from './FeedScreen';
import { MockScalePanel } from './MockScalePanel';
import { PendingScreen } from './PendingScreen';

export type WeighingTab = 'feed' | 'pending';

// 고른 메뉴와 처리 회사. 인계서 상세에 갔다 와도 유지되도록 App이 들고 있는다.
export interface WeighingSelection {
  tab?: WeighingTab;
  processorId?: number; // ADMIN만
  pendingStatus?: PendingStatus; // 보류 큐의 처리 상태 필터
  openPendingId?: number; // 보류 큐에서 펼친 행
}

const TABS: Array<{ id: WeighingTab; label: string }> = [
  { id: 'feed', label: '계근 수신 현황' },
  { id: 'pending', label: '보류 큐' },
];

interface WeighingHomeProps {
  user: ManifestUser;
  selection: WeighingSelection;
  onSelectionChange: Dispatch<SetStateAction<WeighingSelection>>;
  onOpenManifest: (id: number) => void;
}

// 처리자는 자기 회사, ADMIN은 처리 회사를 고른 뒤 같은 화면을 본다 (계약 §3)
export function WeighingHome({ user, selection, onSelectionChange, onOpenManifest }: WeighingHomeProps) {
  const isAdmin = user.role === 'ADMIN';
  const [processors, setProcessors] = useState<Company[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [mockEpoch, setMockEpoch] = useState(0); // 목에서 메시지를 흉내 낸 뒤 목록을 바로 새로 고친다
  const tab = selection.tab ?? 'feed';
  const processorId = isAdmin ? selection.processorId : user.company?.id;
  // 함수형 갱신: 매칭 응답을 기다리는 사이에 바꾼 메뉴를 옛 값으로 되돌리지 않는다
  const update = (patch: WeighingSelection) => onSelectionChange((prev) => ({ ...prev, ...patch }));

  useEffect(() => {
    if (!isAdmin) return;
    listCompanies('PROCESSOR').then(setProcessors).catch(setError);
  }, [isAdmin]);

  return (
    <div className="space-y-5">
      <nav aria-label="계근 메뉴" className="flex flex-wrap gap-2">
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

      {isAdmin && (
        <Card>
          <Field label="처리 회사">
            <select
              value={processorId ?? ''}
              onChange={(e) =>
                update({
                  processorId: e.target.value ? Number(e.target.value) : undefined,
                  pendingStatus: undefined,
                  openPendingId: undefined,
                })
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

      {processorId === undefined ? (
        <Card>
          <Empty>처리 회사를 고르면 계근 정보를 보여 줍니다.</Empty>
        </Card>
      ) : (
        <>
          {USE_MOCK && <MockScalePanel processorId={processorId} onSent={() => setMockEpoch((n) => n + 1)} />}
          {/* key: 회사를 바꾸면 이전 회사의 목록과 필터를 버린다 */}
          {tab === 'feed' ? (
            <FeedScreen
              key={processorId}
              processorId={processorId}
              refreshKey={mockEpoch}
              onOpenManifest={onOpenManifest}
              onOpenPending={(id, status) => update({ tab: 'pending', pendingStatus: status, openPendingId: id })}
            />
          ) : (
            <PendingScreen
              key={processorId}
              processorId={processorId}
              refreshKey={mockEpoch}
              status={selection.pendingStatus ?? 'PENDING'}
              onStatusChange={(status) => update({ pendingStatus: status })}
              openId={selection.openPendingId}
              onOpenChange={(id) => update({ openPendingId: id })}
              onOpenManifest={onOpenManifest}
            />
          )}
        </>
      )}
    </div>
  );
}
