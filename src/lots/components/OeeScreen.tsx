import { useEffect, useState, type ReactElement } from 'react';
import { Play } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DoneNotice } from '../../discrepancy/components/shared';
import { ErrorNotice } from '../../manifest/components/ErrorNotice';
import { Card, Empty, FIELD, Field, SECONDARY, Spinner } from '../../settlement/components/shared';
import { shiftDate, todayKst } from '../../tracking/labels';
import { describeLotError, formatKg2, formatPercent } from '../labels';
import { getOee, listLots, runOee } from '../lotApi';
import type { OeeDay, OeeRunResult } from '../types';
import type { ScreenProps } from './LotHome';
import { useLines } from './useLines';

const MAX_DAYS = 366; // 서버의 조회 상한(§3c-16)

export function OeeScreen({ processorId, isAdmin, selection, onSelectionChange }: ScreenProps & { processorId: number; isAdmin: boolean }) {
  const { lines, error: linesError, load: loadLines } = useLines(processorId);
  const lineId = lines?.find((l) => l.id === selection.lineId)?.id ?? lines?.[0]?.id;
  const to = selection.to ?? todayKst();
  const from = selection.from ?? shiftDate(to, -29);
  const badRange = from > to || (Date.parse(to) - Date.parse(from)) / 86_400_000 >= MAX_DAYS;

  const [rows, setRows] = useState<OeeDay[] | null>(null);
  const [warningRate, setWarningRate] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [epoch, setEpoch] = useState(0);
  useEffect(() => {
    setRows(null);
    setError(null);
    if (lineId === undefined || badRange) return;
    let stale = false;
    // 가동률 응답에는 손실률 경고 기준이 없어 이 라인의 로트 항목에서 읽는다(§3d-3). 로트가 없으면 손실률도 없다
    Promise.all([getOee(lineId, from, to), listLots({ lineId, size: 1 })]).then(
      ([days, lots]) => {
        if (stale) return;
        setRows(days);
        setWarningRate(lots.items[0]?.lossWarningRate ?? null);
      },
      (err) => !stale && setError(err),
    );
    return () => {
      stale = true;
    };
  }, [lineId, from, to, badRange, epoch]);

  if (!lines) return linesError ? <ErrorNotice error={linesError} describe={describeLotError} onReload={loadLines} reloadLabel="다시 불러오기" /> : <Spinner />;
  if (lines.length === 0)
    return (
      <Card>
        <Empty>등록한 라인이 없습니다. 라인·로트 작업에서 라인을 먼저 추가하세요.</Empty>
      </Card>
    );

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="라인">
            <select value={lineId} onChange={(e) => onSelectionChange({ lineId: Number(e.target.value), lotId: undefined })} className={FIELD}>
              {lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                  {l.active ? '' : ' (사용 멈춤)'}
                </option>
              ))}
            </select>
          </Field>
          <Field label="시작일">
            <input type="date" value={from} max={to} onChange={(e) => e.target.value && onSelectionChange({ from: e.target.value, to })} className={FIELD} />
          </Field>
          <Field label="종료일">
            <input type="date" value={to} max={todayKst()} onChange={(e) => e.target.value && onSelectionChange({ from, to: e.target.value })} className={FIELD} />
          </Field>
        </div>
        {badRange && <p className="text-sm text-red-700">시작일은 종료일보다 늦을 수 없고, 한 번에 {MAX_DAYS}일까지 볼 수 있습니다.</p>}
        {isAdmin && <RunForm onDone={() => setEpoch((n) => n + 1)} />}
      </Card>

      <ErrorNotice error={error} describe={describeLotError} reloadLabel="다시 불러오기" onReload={() => setEpoch((n) => n + 1)} />
      {badRange || error ? null : !rows ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <Card>
          <Empty>이 기간에는 집계한 가동률이 없습니다. 하루치는 다음 날 새벽에 집계합니다.</Empty>
        </Card>
      ) : (
        <>
          <Card title="일별 가동률 · 성능 · 손실률">
            <OeeChart rows={rows} from={from} to={to} />
          </Card>
          <Card title="일별 값">
            <OeeTable rows={rows} warningRate={warningRate} />
          </Card>
        </>
      )}
    </>
  );
}

// 일별 집계 수동 실행(ADMIN). 같은 날을 다시 돌려도 덮어쓴다
function RunForm({ onDone }: { onDone: () => void }) {
  const [day, setDay] = useState(() => shiftDate(todayKst(), -1));
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<OeeRunResult | null>(null);
  return (
    <form
      aria-label="집계 실행"
      onSubmit={async (e) => {
        e.preventDefault();
        setRunning(true);
        setError(null);
        setResult(null);
        try {
          setResult(await runOee(day));
          onDone();
        } catch (err) {
          setError(err);
        } finally {
          setRunning(false);
        }
      }}
      className="border-t border-gray-100 pt-3 space-y-3"
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field label="집계할 날짜">
          <input type="date" value={day} max={todayKst()} onChange={(e) => e.target.value && setDay(e.target.value)} className={FIELD} />
        </Field>
        <button type="submit" disabled={running} className={SECONDARY}>
          <Play className="w-4 h-4" />
          {running ? '집계 중...' : '집계 실행'}
        </button>
        <p className="text-xs text-gray-500 pb-2 break-keep">
          모든 처리시설의 라인을 그날 기준으로 다시 계산합니다. 오늘을 고르면 지금까지의 값이고 밤에 다시 계산합니다.
        </p>
      </div>
      <ErrorNotice error={error} describe={describeLotError} />
      {result && (
        <DoneNotice>
          {result.day} 집계를 마쳤습니다. 라인 {result.lineCount}개
        </DoneNotice>
      )}
    </form>
  );
}

// ───────────── 그래프 ─────────────
// 색만으로 구분하지 않도록 점 모양도 다르게 한다
const SERIES = [
  { key: 'availability', name: '가동률', color: '#257de0', shape: 'circle' },
  { key: 'performance', name: '성능', color: '#f47230', shape: 'square' },
  { key: 'lossRate', name: '손실률', color: '#00b894', shape: 'diamond' },
] as const;
type Series = (typeof SERIES)[number];

function Mark({ cx, cy, s }: { cx: number; cy: number; s: Series }) {
  const common = { fill: s.color, stroke: '#ffffff', strokeWidth: 1.5 };
  if (s.shape === 'square') return <rect x={cx - 4} y={cy - 4} width={8} height={8} {...common} />;
  if (s.shape === 'diamond') return <path d={`M${cx},${cy - 5.5}L${cx + 5.5},${cy}L${cx},${cy + 5.5}L${cx - 5.5},${cy}Z`} {...common} />;
  return <circle cx={cx} cy={cy} r={4.5} {...common} />;
}

type ChartRow = { day: string } & Partial<OeeDay>;

function DayTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: ChartRow }> }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="rounded-lg border border-gray-200 bg-white shadow p-2 text-xs text-gray-700 space-y-0.5">
      <p className="font-bold text-gray-900">{r.day}</p>
      {r.availability === undefined ? (
        <p>집계 없음</p>
      ) : (
        <>
          {SERIES.map((s) => (
            <p key={s.key} className="flex items-center gap-1.5">
              <MarkIcon s={s} />
              {s.name} {formatPercent(r[s.key] ?? null)}
            </p>
          ))}
          <p>
            가동 {r.runningMin!.toLocaleString()}분 · 처리 {formatKg2(r.processedKg!)}
          </p>
        </>
      )}
    </div>
  );
}

const MarkIcon = ({ s }: { s: Series }) => (
  <svg width={16} height={16} aria-hidden="true">
    <Mark cx={8} cy={8} s={s} />
  </svg>
);

// 셋 다 비율이라 축은 하나다. 집계가 없는 날과 null은 선을 끊는다
function OeeChart({ rows, from, to }: { rows: OeeDay[]; from: string; to: string }) {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const data: ChartRow[] = [];
  for (let d = from; d <= to; d = shiftDate(d, 1)) data.push(byDay.get(d) ?? { day: d });
  const max = Math.max(1, ...rows.map((r) => r.performance ?? 0));
  const step = max <= 1.5 ? 0.25 : max <= 3 ? 0.5 : Math.ceil(max / 6);
  const top = Math.ceil(max / step) * step;
  const dots = data.length <= 62; // 점이 너무 촘촘하면 선만 그린다
  return (
    <figure className="space-y-2">
      <ul aria-label="범례" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-700">
        {SERIES.map((s) => (
          <li key={s.key} className="inline-flex items-center gap-1.5">
            <MarkIcon s={s} />
            {s.name}
          </li>
        ))}
      </ul>
      <div style={{ height: 320 }} role="img" aria-label="일별 가동률, 성능, 손실률 선 그래프. 같은 값이 아래 표에 있습니다.">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 12, right: 16, bottom: 4, left: 0 }}>
            <CartesianGrid vertical={false} stroke="#eeeeee" />
            <XAxis
              dataKey="day"
              tickFormatter={(d: string) => d.slice(5).replace('-', '.')}
              minTickGap={24}
              tick={{ fontSize: 11, fill: '#666666' }}
              stroke="#d4d4d4"
            />
            <YAxis
              domain={[0, top]}
              ticks={Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step)}
              tickFormatter={(v: number) => formatPercent(v, 0)}
              width={48}
              tick={{ fontSize: 11, fill: '#666666' }}
              stroke="#d4d4d4"
            />
            <Tooltip content={<DayTooltip />} cursor={{ stroke: '#999999', strokeDasharray: '3 3' }} />
            <ReferenceLine y={1} stroke="#999999" strokeDasharray="6 4" />
            {SERIES.map((s) => (
              <Line
                key={s.key}
                dataKey={s.key}
                name={s.name}
                stroke={s.color}
                strokeWidth={2}
                isAnimationActive={false}
                activeDot={false}
                dot={(props: { cx: number; cy: number | null; index: number }): ReactElement<SVGElement> => (
                  <g key={props.index} data-series={s.key}>
                    {dots && typeof props.cy === 'number' && <Mark cx={props.cx} cy={props.cy} s={s} />}
                  </g>
                )}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="text-xs text-gray-500 break-keep">
        가동률은 계획 시간 중 가동한 비율, 성능은 가동한 시간에 정격으로 처리할 수 있는 양과 비교한 실제 처리량, 손실률은 그날 마감한 로트의 손실
        비율입니다. 집계가 없는 날은 선이 끊깁니다.
      </figcaption>
    </figure>
  );
}

function OeeTable({ rows, warningRate }: { rows: OeeDay[]; warningRate: number | null }) {
  return (
    <div className="overflow-x-auto">
      <table data-testid="oee-table" className="w-full text-sm text-right whitespace-nowrap">
        <thead>
          <tr className="text-xs text-gray-500 border-b border-gray-100">
            <th className="text-left font-medium py-2 pr-3">날짜</th>
            <th className="font-medium py-2 px-3">가동률</th>
            <th className="font-medium py-2 px-3">성능</th>
            <th className="font-medium py-2 px-3">손실률</th>
            <th className="font-medium py-2 px-3">가동 / 계획</th>
            <th className="font-medium py-2 pl-3">처리량</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {[...rows].reverse().map((r) => (
            <tr key={r.day} className="border-b border-gray-50">
              <th className="text-left font-semibold py-2 pr-3">{r.day}</th>
              <td className="px-3">{formatPercent(r.availability)}</td>
              <td className="px-3">
                {r.performance !== null && r.performance > 1 && <span className="text-xs text-amber-800 mr-1.5">정격 초과</span>}
                {formatPercent(r.performance)}
              </td>
              <td className="px-3">
                {r.lossRate !== null && warningRate !== null && r.lossRate > warningRate && <span className="text-xs text-amber-800 mr-1.5">기준 초과</span>}
                {formatPercent(r.lossRate)}
              </td>
              <td className="px-3">
                {r.runningMin.toLocaleString()} / {r.plannedMin.toLocaleString()}분
              </td>
              <td className="pl-3">{formatKg2(r.processedKg)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
