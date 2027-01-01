// 로트·가동률 API 모듈. 다른 모듈과 같이 VITE_USE_MOCK 하나로 목과 실제 호출을 바꾼다.
//   VITE_USE_MOCK=true → src/lots/mock/lotMock.ts
//   그 외              → 실제 백엔드 (src/api.ts 인스턴스, 401 인터셉터 그대로)
import api from '../api';
import type { Page } from '../discrepancy/types';
import { USE_MOCK } from '../manifest/manifestApi';
import { lotMock } from './mock/lotMock';
import type {
  InputManifest,
  LinePatch,
  LineRequest,
  LineState,
  ListLotsParams,
  ListOutputsParams,
  LotAvailability,
  LotDetail,
  LotInputRequest,
  LotOutputRequest,
  LotSummary,
  OeeDay,
  OeeRunResult,
  OutputItem,
  ProcessLine,
  StartedLot,
  TraceResponse,
} from './types';

// ───────────── 라인 ─────────────
export async function listLines(processorId: number): Promise<ProcessLine[]> {
  if (USE_MOCK) return lotMock.listLines(processorId);
  const { data } = await api.get<ProcessLine[]>(`/api/processors/${processorId}/lines`);
  return data ?? [];
}

// 라인 쓰기의 응답 본문은 계약에 없어서 쓰지 않는다. 화면은 끝난 뒤 목록을 다시 부른다.
export async function createLine(processorId: number, body: LineRequest): Promise<void> {
  if (USE_MOCK) return lotMock.createLine(processorId, body);
  await api.post(`/api/processors/${processorId}/lines`, body);
}

export async function updateLine(lineId: number, patch: LinePatch): Promise<void> {
  if (USE_MOCK) return lotMock.updateLine(lineId, patch);
  await api.patch(`/api/lines/${lineId}`, patch);
}

// at을 보내지 않으면 서버 시각으로 기록한다
export async function addLineEvent(lineId: number, type: LineState): Promise<void> {
  if (USE_MOCK) return lotMock.addEvent(lineId, type);
  await api.post(`/api/lines/${lineId}/events`, { type });
}

// ───────────── 로트 ─────────────
export async function startLot(lineId: number): Promise<StartedLot> {
  if (USE_MOCK) return lotMock.startLot(lineId);
  const { data } = await api.post<StartedLot>(`/api/lines/${lineId}/lots`);
  return data;
}

export async function listLots(params: ListLotsParams): Promise<Page<LotSummary>> {
  if (USE_MOCK) return lotMock.listLots(params);
  const { data } = await api.get<Page<LotSummary>>('/api/lots', { params });
  return data;
}

export async function getLot(lotId: number): Promise<LotDetail> {
  if (USE_MOCK) return lotMock.getLot(lotId);
  const { data } = await api.get<LotDetail>(`/api/lots/${lotId}`);
  return data;
}

export async function addLotInput(lotId: number, body: LotInputRequest): Promise<LotDetail> {
  if (USE_MOCK) return lotMock.addInput(lotId, body);
  const { data } = await api.post<LotDetail>(`/api/lots/${lotId}/inputs`, body);
  return data;
}

export async function removeLotInput(lotId: number, inputId: number): Promise<LotDetail> {
  if (USE_MOCK) return lotMock.removeInput(lotId, inputId);
  const { data } = await api.delete<LotDetail>(`/api/lots/${lotId}/inputs/${inputId}`);
  return data;
}

export async function addLotOutput(lotId: number, body: LotOutputRequest): Promise<LotDetail> {
  if (USE_MOCK) return lotMock.addOutput(lotId, body);
  const { data } = await api.post<LotDetail>(`/api/lots/${lotId}/outputs`, body);
  return data;
}

export async function removeLotOutput(lotId: number, outputId: number): Promise<LotDetail> {
  if (USE_MOCK) return lotMock.removeOutput(lotId, outputId);
  const { data } = await api.delete<LotDetail>(`/api/lots/${lotId}/outputs/${outputId}`);
  return data;
}

export async function closeLot(lotId: number): Promise<LotDetail> {
  if (USE_MOCK) return lotMock.closeLot(lotId);
  const { data } = await api.post<LotDetail>(`/api/lots/${lotId}/close`);
  return data;
}

export async function listOutputs(processorId: number, params: ListOutputsParams): Promise<Page<OutputItem>> {
  if (USE_MOCK) return lotMock.listOutputs(processorId, params);
  const { data } = await api.get<Page<OutputItem>>(`/api/processors/${processorId}/outputs`, { params });
  return data;
}

export async function getLotAvailability(manifestId: number): Promise<LotAvailability> {
  if (USE_MOCK) return lotMock.availability(manifestId);
  const { data } = await api.get<LotAvailability>(`/api/manifests/${manifestId}/lot-availability`);
  return data;
}

// 투입할 수 있는 인계서 전체. 선택 목록에 모두 보여야 해서 끝 쪽까지 이어 받는다
export async function listInputManifests(processorId: number): Promise<InputManifest[]> {
  const rows: InputManifest[] = [];
  for (let page = 0; ; page++) {
    const data = await getInputManifestPage(processorId, page);
    rows.push(...data.items);
    if (page + 1 >= data.totalPages) return rows;
  }
}

async function getInputManifestPage(processorId: number, page: number): Promise<Page<InputManifest>> {
  const params = { page, size: 100 };
  if (USE_MOCK) return lotMock.inputManifests(processorId, params);
  const { data } = await api.get<Page<InputManifest>>(`/api/processors/${processorId}/input-manifests`, { params });
  return data;
}

// ───────────── 추적 ─────────────
export async function traceBackward(outputId: number): Promise<TraceResponse> {
  if (USE_MOCK) return lotMock.backward(outputId);
  const { data } = await api.get<TraceResponse>(`/api/trace/outputs/${outputId}/backward`);
  return data;
}

export async function traceForward(manifestId: number): Promise<TraceResponse> {
  if (USE_MOCK) return lotMock.forward(manifestId);
  const { data } = await api.get<TraceResponse>(`/api/trace/manifests/${manifestId}/forward`);
  return data;
}

// ───────────── 가동률 ─────────────
// from, to는 YYYY-MM-DD이고 둘 다 포함한다
export async function getOee(lineId: number, from: string, to: string): Promise<OeeDay[]> {
  if (USE_MOCK) return lotMock.oee(lineId, from, to);
  const { data } = await api.get<OeeDay[]>(`/api/lines/${lineId}/oee`, { params: { from, to } });
  return data ?? [];
}

export async function runOee(day: string): Promise<OeeRunResult> {
  if (USE_MOCK) return lotMock.runOee(day);
  const { data } = await api.post<OeeRunResult>('/api/admin/oee/runs', null, { params: { day } });
  return data;
}
