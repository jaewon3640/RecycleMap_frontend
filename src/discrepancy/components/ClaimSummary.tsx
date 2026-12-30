import { formatDateTime } from '../../manifest/labels';
import { Amount } from '../../settlement/components/shared';
import { formatPeriod } from '../../settlement/labels';
import { CLAIM_STATUS_LABEL, CLAIM_STATUS_STYLE, formatKg3, formatRate } from '../labels';
import type { Claim } from '../types';
import { Badge, LINK, MethodBadge, Stat } from './shared';

// 클레임 한 건의 내용과 결정. 관리자 목록과 배출사 목록이 같이 쓴다
export function ClaimSummary({
  claim: c,
  showGenerator = false,
  onOpenManifest,
}: {
  claim: Claim;
  showGenerator?: boolean;
  onOpenManifest: (id: number) => void;
}) {
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold text-gray-900">클레임 #{c.id}</span>
        <Badge className={CLAIM_STATUS_STYLE[c.status]}>{CLAIM_STATUS_LABEL[c.status]}</Badge>
        {showGenerator && <span className="font-semibold">{c.generatorName}</span>}
        <button onClick={() => onOpenManifest(c.manifestId)} className={LINK}>
          인계서 #{c.manifestId}
        </button>
        <MethodBadge method={c.method} />
        <span className="ml-auto text-xs text-gray-500">{formatDateTime(c.createdAt)} 접수</span>
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-6 gap-3">
        <Stat label="신고량">{formatKg3(c.declaredKg)}</Stat>
        <Stat label="계근 무게">{formatKg3(c.netKg)}</Stat>
        <Stat label="오차율">{formatRate(c.errorRate)}</Stat>
        <Stat label="배출사 주장 무게">{formatKg3(c.claimedKg)}</Stat>
        <Stat label="정산 기간">{c.settlementPeriod ? formatPeriod(c.settlementPeriod) : '정산 전'}</Stat>
        {c.status !== 'REJECTED' && (
          <Stat label={c.status === 'ACCEPTED' ? '조정액' : '예상 조정액'}>
            {c.expectedAdjustAmount === null ? '-' : <Amount value={c.expectedAdjustAmount} />}
          </Stat>
        )}
      </dl>
      <p className="whitespace-pre-wrap break-words text-gray-700">
        <span className="text-xs text-gray-500">사유 </span>
        {c.reason}
      </p>
      {c.status !== 'OPEN' && (
        <p className="rounded-lg bg-gray-50 px-3 py-2 text-gray-700 whitespace-pre-wrap break-words">
          <span className="text-xs text-gray-500">
            {formatDateTime(c.decidedAt)} {CLAIM_STATUS_LABEL[c.status]}
            {showGenerator && c.decidedBy !== null && ` · 사용자 #${c.decidedBy}`}
            {c.status === 'ACCEPTED' && (c.adjustLedgerId === null ? ' · 조정 원장 없음 (0원)' : ` · 조정 원장 #${c.adjustLedgerId}`)}
          </span>
          {c.decisionMemo && <span className="block mt-0.5">{c.decisionMemo}</span>}
        </p>
      )}
    </div>
  );
}
