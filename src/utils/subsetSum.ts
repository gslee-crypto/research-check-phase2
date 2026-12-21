/**
 * 단일 공용 부분합(Subset Sum) 탐색기 (4단계 대조 · Phase 2 품목 합산 추론 공용)
 * - suffixSum 가지치기 + 연산 상한(maxSteps)으로 대용량에서도 수 ms 내 완료 보장
 */
export function findSubsetSum<T extends { amt: number }>(
  pool: T[],
  target: number,
  maxItems = 4,
  maxPool = 25,
  maxSteps = 5000
): T[] | null {
  const items = pool.slice(0, maxPool);
  if (items.length < 2 || target <= 0) return null;

  const suffixSum = new Array<number>(items.length + 1).fill(0);
  for (let i = items.length - 1; i >= 0; i--) {
    suffixSum[i] = suffixSum[i + 1] + items[i].amt;
  }
  if (suffixSum[0] < target) return null;

  const result: T[] = [];
  let steps = 0;

  function dfs(startIdx: number, remain: number, picked: T[]): boolean {
    if (++steps > maxSteps) return false;
    if (remain === 0 && picked.length >= 2) {
      result.push(...picked);
      return true;
    }
    if (remain <= 0 || picked.length >= maxItems || startIdx >= items.length) return false;
    if (suffixSum[startIdx] < remain) return false;

    for (let i = startIdx; i < items.length; i++) {
      if (items[i].amt > remain) continue;
      picked.push(items[i]);
      if (dfs(i + 1, remain - items[i].amt, picked)) return true;
      picked.pop();
    }
    return false;
  }

  return dfs(0, target, []) ? result : null;
}
