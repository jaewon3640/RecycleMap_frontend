import type { ManifestStatus } from '../types';
import { STATUS_LABEL, STATUS_STYLE } from '../labels';

export function StatusBadge({ status }: { status: ManifestStatus }) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border whitespace-nowrap ${STATUS_STYLE[status]}`}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}
