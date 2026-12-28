// MQTT 계근 연동 계약(mqtt-api-contract.md) 타입 정의.
// 계약을 바꿔야 하면 이 파일보다 계약 문서를 먼저 고친다.
import type { ManifestSummary } from '../manifest/types';

// ───────────── 계근기 (§3 GET /api/scales) ─────────────
export interface WeighingScale {
  id: number;
  processorId: number;
  name: string;
  status: string; // 계약에는 "ACTIVE"만 적혀 있다
}

// ───────────── 수신 현황 (§3 GET /api/weighing-feed) ─────────────
export type FeedResult = 'MATCHED' | 'PENDING' | 'DUPLICATE_IGNORED' | 'LATE_IGNORED';
export type PendingReason = 'UNKNOWN_SCALE' | 'NO_CANDIDATE' | 'MULTIPLE_CANDIDATES' | 'INVALID_PAYLOAD';

export const FEED_RESULTS: FeedResult[] = ['MATCHED', 'PENDING', 'DUPLICATE_IGNORED', 'LATE_IGNORED'];

export const PENDING_REASONS: PendingReason[] = [
  'UNKNOWN_SCALE',
  'NO_CANDIDATE',
  'MULTIPLE_CANDIDATES',
  'INVALID_PAYLOAD',
];

// messageId는 유일하지 않다: 중복 수신(DUPLICATE_IGNORED) 행은 처음 받은 행과 같은 값을 갖는다.
// 값 오류(INVALID_PAYLOAD)로 읽지 못한 필드는 null이다. JSON이 깨졌으면 messageId는 "invalid-…"(§5b-5).
export interface FeedItem {
  messageId: string;
  scaleId: number | null;
  plate: string | null;
  netKg: number | null; // 계근기가 보낸 트럭 전체 순중량. 수동 매칭에서 고친 무게는 allocations에만 있다
  measuredAt: string | null;
  receivedAt: string;
  result: FeedResult;
  // LATE_IGNORED는 경고를 남긴 인계서(allocations는 []), DUPLICATE_IGNORED는 [] (§5e-2, 백엔드 016942c)
  manifestIds: number[]; // §5b-1. MATCHED인데 2건 이상이면 비례 배분된 것(§5b-2)
  allocations: FeedAllocation[]; // §5c-9. 계근이 기록된 인계서와 그 몫. SINGLE이면 1개
  pendingId: number | null;
  pendingStatus: PendingStatus | null; // §5d-3. 보류로 받은 행의 지금 처리 상태. 보류가 아니면 null
  reason: PendingReason | null;
}

export interface FeedAllocation {
  manifestId: number;
  netKg: number;
}

export interface FeedPage {
  items: FeedItem[];
  nextCursor: string | null;
}

export interface ListFeedParams {
  processorId: number;
  scaleId?: number;
  result?: FeedResult;
  cursor?: string | null;
  size?: number;
}

// ───────────── 보류 큐 (§2 pending_reading + candidates) ─────────────
export type PendingStatus = 'PENDING' | 'RESOLVED' | 'DISCARDED';

export interface PendingReading {
  id: number;
  messageId: string;
  processorId: number;
  scaleId: number | null;
  plate: string | null;
  grossKg: number | null;
  tareKg: number | null;
  measuredAt: string | null;
  reason: PendingReason;
  rawPayload: string;
  status: PendingStatus;
  resolvedManifestIds: number[]; // §5d-1. 매칭한 인계서 전부
  resolvedBy: number | null;
  resolvedAt: string | null;
  memo: string | null; // 폐기 사유 (§5b-4)
  createdAt: string;
  candidates: ManifestSummary[]; // 그 처리 회사의 IN_TRANSIT 인계서. PENDING이 아니면 [] (§5e-2)
}

export interface PendingPage {
  items: PendingReading[];
  nextCursor: string | null;
}

export interface ListPendingParams {
  processorId: number;
  status?: PendingStatus; // 계약 기본 PENDING
  reason?: PendingReason;
  cursor?: string | null;
  size?: number;
}

export interface ResolveRequest {
  manifestIds: number[]; // §5c-7. 2건 이상이면 신고량 비율로 나눈다
  grossKg: number | null; // 트럭 값. null이면 보류 행의 값. INVALID_PAYLOAD는 필수
  tareKg: number | null;
}

export interface DiscardRequest {
  memo: string; // 필수
}

// ───────────── 오류 (§4 추가분. 나머지는 W3와 같다) ─────────────
export type WeighingErrorCode = 'PENDING_READING_NOT_FOUND' | 'ALREADY_RESOLVED';
