import type { ReactElement } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDateTime } from '../../manifest/labels';
import { kstDate } from '../../settlement/labels';
import { METHOD_LABEL, POINT_COLOR, RULE1_COLOR, RULE2_COLOR, formatRate } from '../labels';
import type { SpcChartData, SpcPoint } from '../types';

type Row = SpcPoint & { x: number };

// 색만으로 구분하지 않도록 모양도 다르게 한다: Rule 1 마름모, Rule 2 네모, 정상 원.
// 둘 다 걸린 점은 빨간 마름모에 주황 테두리를 두른다.
function Mark({ cx, cy, rule1, rule2 }: { cx: number; cy: number; rule1: boolean; rule2: boolean }) {
  if (rule1)
    return (
      <path
        d={`M${cx},${cy - 7}L${cx + 7},${cy}L${cx},${cy + 7}L${cx - 7},${cy}Z`}
        fill={RULE1_COLOR}
        stroke={rule2 ? RULE2_COLOR : '#ffffff'}
        strokeWidth={2}
      />
    );
  if (rule2) return <rect x={cx - 5} y={cy - 5} width={10} height={10} fill={RULE2_COLOR} stroke="#ffffff" strokeWidth={1.5} />;
  return <circle cx={cx} cy={cy} r={4} fill={POINT_COLOR} stroke="#ffffff" strokeWidth={1.5} />;
}

function PointTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: Row }> }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-gray-200 bg-white shadow p-2 text-xs text-gray-700">
      <p className="font-bold text-gray-900">
        인계서 #{p.manifestId} · {formatRate(p.errorRate)}
      </p>
      <p>{formatDateTime(p.measuredAt)}</p>
      {p.inBaseline && <p>기준 구간</p>}
      {p.rule1 && <p className="font-semibold">{METHOD_LABEL.SPC_RULE1}</p>}
      {p.rule2 && <p className="font-semibold">{METHOD_LABEL.SPC_RULE2}</p>}
    </div>
  );
}

// 가로축은 시간이 아니라 계근한 순서다. 연속 8점을 눈으로 셀 수 있어야 해서 간격을 같게 둔다.
export function ControlChart({ data }: { data: SpcChartData }) {
  const { baseline } = data;
  const rows: Row[] = data.points.map((p, i) => ({ ...p, x: i + 1 }));
  const inBase = rows.filter((r) => r.inBaseline);
  const values = rows.map((r) => r.errorRate).concat(baseline ? [baseline.ucl, baseline.lcl] : []);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const pad = Math.max((max - min) * 0.1, 0.01);
  const step = [0.02, 0.05, 0.1, 0.2, 0.5, 1].find((s) => (max - min + 2 * pad) / s <= 8) ?? Math.ceil((max - min) / 8);
  const low = Math.floor((min - pad) / step);
  const high = Math.ceil((max + pad) / step);
  const ticks = Array.from({ length: high - low + 1 }, (_, i) => (low + i) * step);

  const line = (y: number, name: string, dash?: string) => (
    <ReferenceLine
      y={y}
      stroke="#555555"
      strokeWidth={1.5}
      strokeDasharray={dash}
      label={{ value: `${name} ${formatRate(y, 1)}`, position: 'right', fontSize: 11, fill: '#333333' }}
    />
  );

  return (
    <figure className="space-y-2">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-700" aria-label="범례">
        <Legend mark={<Mark cx={8} cy={8} rule1={false} rule2={false} />}>{baseline ? '신호 없음' : '오차율'}</Legend>
        {baseline && (
          <>
            <Legend mark={<Mark cx={8} cy={8} rule1 rule2={false} />}>확인할 신호: 관리한계 이탈 (Rule 1)</Legend>
            <Legend mark={<Mark cx={8} cy={8} rule1={false} rule2 />}>확인할 신호: 같은 쪽 연속 8점 이상 (Rule 2)</Legend>
            <Legend mark={<Mark cx={8} cy={8} rule1 rule2 />}>둘 다</Legend>
            <Legend mark={<rect x={1} y={2} width={14} height={12} fill="#e2e8f0" />}>기준 구간</Legend>
          </>
        )}
      </ul>
      <div style={{ height: 340 }} role="img" aria-label="계근 순서에 따른 오차율 관리도. 표시된 점은 아래 표에도 있습니다.">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 12, right: baseline ? 76 : 16, bottom: 4, left: 0 }}>
            {baseline && inBase.length > 0 && (
              <ReferenceArea x1={inBase[0].x - 0.5} x2={inBase[inBase.length - 1].x + 0.5} fill="#e2e8f0" fillOpacity={0.6} />
            )}
            <CartesianGrid vertical={false} stroke="#eeeeee" />
            <XAxis
              dataKey="x"
              type="number"
              domain={[0.5, rows.length + 0.5]}
              ticks={dateTicks(rows)}
              tickFormatter={(x: number) => (rows[x - 1] ? kstDate(rows[x - 1].measuredAt).slice(2).replaceAll('-', '.') : '')}
              tick={{ fontSize: 11, fill: '#666666' }}
              stroke="#d4d4d4"
            />
            <YAxis
              domain={[low * step, high * step]}
              ticks={ticks}
              tickFormatter={(v: number) => formatRate(v, 0)}
              width={48}
              tick={{ fontSize: 11, fill: '#666666' }}
              stroke="#d4d4d4"
            />
            <Tooltip content={<PointTooltip />} cursor={{ stroke: '#999999', strokeDasharray: '3 3' }} />
            {baseline && line(baseline.ucl, 'UCL', '6 4')}
            {baseline && line(baseline.centerLine, 'CL')}
            {baseline && line(baseline.lcl, 'LCL', '6 4')}
            <Line
              dataKey="errorRate"
              stroke="#8fb8ea"
              strokeWidth={2}
              isAnimationActive={false}
              activeDot={false}
              dot={(props: { cx: number; cy: number; payload: Row }): ReactElement<SVGElement> => (
                <g
                  key={props.payload.manifestId}
                  data-rule={props.payload.rule1 ? 'rule1' : props.payload.rule2 ? 'rule2' : 'none'}
                  data-manifest={props.payload.manifestId}
                >
                  <Mark cx={props.cx} cy={props.cy} rule1={props.payload.rule1} rule2={props.payload.rule2} />
                </g>
              )}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="text-xs text-gray-500">
        오차율은 (계근 무게 − 신고량) ÷ 신고량입니다. 왼쪽부터 계근한 순서이고, 관리한계는 기준 구간으로만 계산합니다.
      </figcaption>
    </figure>
  );
}

function Legend({ mark, children }: { mark: ReactElement; children: string }) {
  return (
    <li className="inline-flex items-center gap-1.5">
      <svg width={16} height={16} aria-hidden="true">
        {mark}
      </svg>
      {children}
    </li>
  );
}

// 날짜 눈금은 많아야 6개
function dateTicks(rows: Row[]): number[] {
  const step = Math.max(1, Math.ceil(rows.length / 6));
  return rows.filter((_, i) => i % step === 0).map((r) => r.x);
}
