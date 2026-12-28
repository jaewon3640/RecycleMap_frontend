// 계근 연동 API 모듈. 다른 모듈과 같이 VITE_USE_MOCK 하나로 목과 실제 호출을 바꾼다.
//   VITE_USE_MOCK=true → src/weighing/mock/weighingMock.ts
//   그 외              → 실제 백엔드 (src/api.ts 인스턴스, 401 인터셉터 그대로)
import api from '../api';
import { USE_MOCK } from '../manifest/manifestApi';
import type { ManifestDetail } from '../manifest/types';
import { weighingMock } from './mock/weighingMock';
import type {
  DiscardRequest,
  FeedPage,
  ListFeedParams,
  ListPendingParams,
  PendingPage,
  ResolveRequest,
  WeighingScale,
} from './types';

export async function listScales(processorId: number): Promise<WeighingScale[]> {
  if (USE_MOCK) return weighingMock.listScales(processorId);
  const { data } = await api.get<WeighingScale[]>('/api/scales', { params: { processorId } });
  return data ?? [];
}

export async function listFeed(params: ListFeedParams): Promise<FeedPage> {
  if (USE_MOCK) return weighingMock.listFeed(params);
  const { data } = await api.get<FeedPage>('/api/weighing-feed', {
    params: {
      processorId: params.processorId,
      scaleId: params.scaleId,
      result: params.result,
      cursor: params.cursor || undefined,
      size: params.size,
    },
  });
  // 매칭되지 않은 행의 allocations는 []다 (§5d-2). 빠져 있어도 화면이 깨지지 않게 맞춘다
  const items = (data.items ?? []).map((f) => ({ ...f, allocations: f.allocations ?? [] }));
  return { items, nextCursor: data.nextCursor ?? null };
}

export async function listPendingReadings(params: ListPendingParams): Promise<PendingPage> {
  if (USE_MOCK) return weighingMock.listPending(params);
  const { data } = await api.get<PendingPage>('/api/pending-readings', {
    params: {
      processorId: params.processorId,
      status: params.status ?? 'PENDING',
      reason: params.reason,
      cursor: params.cursor || undefined,
      size: params.size,
    },
  });
  // 매칭하지 않은 행의 resolvedManifestIds는 []다 (§5d-7). 빠져 있어도 화면이 깨지지 않게 맞춘다
  const items = (data.items ?? []).map((p) => ({ ...p, resolvedManifestIds: p.resolvedManifestIds ?? [] }));
  return { items, nextCursor: data.nextCursor ?? null };
}

export async function resolvePending(id: number, body: ResolveRequest): Promise<ManifestDetail[]> {
  if (USE_MOCK) return weighingMock.resolve(id, body);
  const { data } = await api.post<ManifestDetail[]>(`/api/pending-readings/${id}/resolve`, body);
  return data;
}

// 실제 백엔드는 폐기한 보류 건을 돌려준다. 화면은 목록을 다시 불러오므로 쓰지 않는다
export async function discardPending(id: number, body: DiscardRequest): Promise<void> {
  if (USE_MOCK) return weighingMock.discard(id, body);
  await api.post(`/api/pending-readings/${id}/discard`, body);
}
