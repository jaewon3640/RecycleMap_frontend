// 전자인계서 API 모듈. VITE_USE_MOCK 하나로 목과 실제 호출을 바꾼다.
//   VITE_USE_MOCK=true  → src/manifest/mock/mockServer.ts (브라우저 안에서 흉내)
//   그 외(미설정 포함)   → 실제 백엔드 (src/api.ts 인스턴스, 401 인터셉터 그대로)
import api from '../api';
import { mockServer } from './mock/mockServer';
import type {
  Company,
  CompanyRole,
  CreateManifestRequest,
  ListManifestsParams,
  LoginResponse,
  ManifestDetail,
  ManifestPage,
  TransitionRequest,
  WasteType,
  WeighingRequest,
} from './types';

export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';

// 로그인: 목 모드에서는 데모 계정(MOCK_ACCOUNTS)만 목으로 처리하고, 나머지는 실제 백엔드로 보낸다.
export async function login(email: string, password: string): Promise<LoginResponse> {
  if (USE_MOCK) {
    const mocked = mockServer.login(email);
    if (mocked) return mocked;
  }
  const { data } = await api.post<LoginResponse>('/api/auth/login', { email, password });
  return data;
}

export async function listManifests(params: ListManifestsParams): Promise<ManifestPage> {
  if (USE_MOCK) return mockServer.listManifests(params);
  const { data } = await api.get<ManifestPage>('/api/manifests', {
    params: {
      status: params.status || undefined,
      cursor: params.cursor || undefined,
      size: params.size,
    },
  });
  return { items: data.items ?? [], nextCursor: data.nextCursor ?? null };
}

export async function getManifest(id: number): Promise<ManifestDetail> {
  if (USE_MOCK) return mockServer.getManifest(id);
  const { data } = await api.get<ManifestDetail>(`/api/manifests/${id}`);
  return data;
}

export async function createManifest(body: CreateManifestRequest): Promise<ManifestDetail> {
  if (USE_MOCK) return mockServer.createManifest(body);
  const { data } = await api.post<ManifestDetail>('/api/manifests', body);
  return data;
}

export async function transitionManifest(id: number, body: TransitionRequest): Promise<ManifestDetail> {
  if (USE_MOCK) return mockServer.transition(id, body);
  const { data } = await api.post<ManifestDetail>(`/api/manifests/${id}/transitions`, body);
  return data;
}

export async function weighManifest(id: number, body: WeighingRequest): Promise<ManifestDetail> {
  if (USE_MOCK) return mockServer.weigh(id, body);
  const { data } = await api.post<ManifestDetail>(`/api/manifests/${id}/weighing`, body);
  return data;
}

export async function listWasteTypes(): Promise<WasteType[]> {
  if (USE_MOCK) return mockServer.listWasteTypes();
  const { data } = await api.get<WasteType[]>('/api/waste-types');
  return data ?? [];
}

// role을 생략하면 전체 회사(이름순)
export async function listCompanies(role?: Extract<CompanyRole, 'PROCESSOR' | 'TRANSPORTER'>): Promise<Company[]> {
  if (USE_MOCK) return mockServer.listCompanies(role);
  const { data } = await api.get<Company[]>('/api/companies', { params: { role } });
  return data ?? [];
}
