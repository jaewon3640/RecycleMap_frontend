import { useCallback, useEffect, useState } from 'react';
import { listLines } from '../lotApi';
import type { ProcessLine } from '../types';

// 처리시설의 라인 목록. 다시 부르는 동안과 실패했을 때는 마지막 목록을 그대로 둔다
export function useLines(processorId: number) {
  const [lines, setLines] = useState<ProcessLine[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    try {
      setLines(await listLines(processorId));
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, [processorId]);
  useEffect(() => {
    load();
  }, [load]);
  return { lines, error, load };
}
