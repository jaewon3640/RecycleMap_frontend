import { useCallback, useRef, useState } from 'react';
import type { MoneyResponse } from './types';

// UUID v4. crypto.randomUUID는 https·localhost에서만 있어서, http로 연 화면에서는 직접 만든다.
export function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// 돈을 옮기는 폼의 멱등 키 수명
//   화면을 열 때 만든다 → 실패하면 그대로 둔다 → 성공하면(replayed 포함) 새로 만든다.
// 실패 뒤에 입력을 고쳐도 키는 바꾸지 않는다. 응답만 잃어버린 경우라면 앞 요청이 이미 처리됐을 수 있어서,
// 키를 바꾸면 두 번 지급된다. 같은 키면 서버가 409 IDEMPOTENCY_KEY_REUSED로 막아 준다.
export function useIdempotentSubmit() {
  const [key, setKey] = useState(newIdempotencyKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<MoneyResponse | null>(null);
  const inFlight = useRef(false); // 버튼이 막히기 전의 두 번째 클릭도 거른다

  const submit = useCallback(
    async (send: (key: string) => Promise<MoneyResponse>): Promise<boolean> => {
      if (inFlight.current) return false;
      inFlight.current = true;
      setBusy(true);
      setError(null);
      setResult(null);
      try {
        setResult(await send(key));
        setKey(newIdempotencyKey());
        return true;
      } catch (err) {
        setError(err);
        return false;
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [key],
  );

  // IDEMPOTENCY_KEY_REUSED 뒤 사용자가 원장을 확인하고 직접 새 요청을 시작할 때만 쓴다
  const startNew = useCallback(() => {
    setKey(newIdempotencyKey());
    setError(null);
    setResult(null);
  }, []);

  return { key, busy, error, result, submit, startNew };
}
