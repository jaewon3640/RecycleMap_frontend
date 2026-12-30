import { useEffect } from 'react';

export interface PollContext {
  signal: AbortSignal; // 화면을 떠났거나 task가 바뀌면 끊긴다. 응답을 쓰기 전에 확인한다
  resumed: boolean; // 숨겨졌다가 다시 보여서 부른 것인지
}

// 끝났을 때 다음 조회를 예약할지 돌려준다. false면 탭이 다시 보일 때만 다시 부른다.
export type PollTask = (ctx: PollContext) => Promise<boolean>;

/**
 * 시작 시각 기준 intervalMs마다 task를 부른다.
 *  - setInterval 대신 끝난 뒤 다음을 예약해서, 응답이 늦어도 두 번 겹쳐 부르지 않는다
 *  - 탭이 숨겨지면 예약을 지우고, 다시 보이면 바로 한 번 부른 뒤 이어 간다
 *  - 언마운트하거나 task가 바뀌면 예약·리스너·진행 중 요청을 모두 정리한다
 */
export function usePolling(task: PollTask, intervalMs: number): void {
  useEffect(() => {
    const abort = new AbortController();
    let timer: number | undefined;
    let running = false;

    // 비교를 함수로 감싼다. await 앞의 검사로 TypeScript가 값을 좁혀 두면 뒤의 검사를 틀렸다고 본다
    const isHidden = () => document.visibilityState === 'hidden';

    const run = async (resumed: boolean) => {
      if (running || abort.signal.aborted || isHidden()) return;
      window.clearTimeout(timer);
      running = true;
      const startedAt = Date.now();
      let again = true;
      try {
        again = await task({ signal: abort.signal, resumed });
      } finally {
        running = false;
        if (again && !abort.signal.aborted && !isHidden()) {
          // 응답이 주기보다 오래 걸려도 쉬지 않고 두드리지는 않는다
          const wait = Math.max(1000, intervalMs - (Date.now() - startedAt));
          timer = window.setTimeout(() => run(false), wait);
        }
      }
    };

    const onVisibility = () => {
      if (isHidden()) window.clearTimeout(timer);
      else run(true);
    };

    run(false);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      abort.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [task, intervalMs]);
}
