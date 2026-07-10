import api from './api';
import type { Region } from './App';

// 백엔드 GET /api/regions 응답 형태
export interface ApiRegion {
  id: number;
  city: string;
  district: string;
  dong?: string | null;
}

// 백엔드 지역 목록 → 프론트 Region 매핑.
//   하드코딩 dbId(과거 3곳 제각각·EC2와 불일치 버그)를 제거하고
//   백엔드 PK(region.id)를 그대로 dbId 로 사용한다.
export async function fetchRegions(): Promise<Region[]> {
  const { data } = await api.get<ApiRegion[]>('/api/regions');
  return data.map((r) => ({
    id: `region-${r.id}`,
    dbId: r.id,
    city: r.city,
    district: r.district,
  }));
}
