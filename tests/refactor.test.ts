import { describe, it, expect } from 'vitest';
import { executeComparison, type CompareInput } from '../src/core/matcher';
import { RCMS_DEFAULT_PRESET } from '../src/presets/rcms';
import { normalizeManualPairs, normalizeReviews } from '../src/state/store';

function makeInput(
  rowsA: Record<string, unknown>[],
  rowsB: Record<string, unknown>[],
  undoneKeys: string[] = []
): CompareInput {
  return {
    filesA: [{ name: '원장.xlsx', headerRowIdx: 1, headers: [], rows: rowsA.map((r, i) => ({ __rowNum: i + 2, ...r })) }],
    filesB: [{ name: '외부.xlsx', headerRowIdx: 1, headers: [], rows: rowsB.map((r, i) => ({ __rowNum: i + 2, ...r })) }],
    cols: {
      A: { date: '발의일자', cat: '종비용', desc: '적요', debit: '차변', credit: '대변', voucher: '발의번호' },
      B: { date: '사용일자', regDate: '등록일자', cat: '세부항목', desc: '품목', amt: '사용금액', status: '이체상태', restore: '복원공급금액' }
    },
    catsA: ['회의비', '국내출장비', '사무용품비'],
    activeCatMap: { '회의비': '회의비', '국내출장비': '출장비', '사무용품비': '연구실운영비' },
    excludedCatsA: new Set(),
    preset: RCMS_DEFAULT_PRESET,
    dateFrom: '',
    dateTo: '',
    opts: { prefixLen: 4, refundDays: 30, looseDesc: true, enableSubset: true },
    manualPairs: [],
    approvedCross: [],
    undoneKeys
  };
}

describe('v261221.3 리팩토링 정합성 · 충돌 해결 · 성능 검증', () => {
  it('입구 정규화: 구버전 boolean 리뷰와 { keyA, keyB } 수동 매칭을 표준 구조로 변환한다', () => {
    const rev = normalizeReviews({ k1: true, k2: false, k3: { checked: false, memo: '확인중' } });
    expect(rev).toEqual({ k1: { checked: true, memo: '' }, k3: { checked: false, memo: '확인중' } });

    const pairs = normalizeManualPairs([
      { keyA: 'A1', keyB: 'B1' },
      { keysA: ['A2', 'A3'], keysB: ['B2'], kind: 'RETURN' }
    ]);
    expect(pairs).toHaveLength(2);
    expect(pairs[0].keysA).toEqual(['A1']);
    expect(pairs[0].kind).toBe('NORMAL');
    expect(pairs[0].id).toBeTruthy();
    expect(pairs[1].kind).toBe('RETURN');
  });

  it('3단계 해제 시 keyC까지 undoneKeys에 기록하면 재대조 시 3단계/1단계로 재결합되지 않는다', () => {
    const rowsA = [
      { 발의일자: '2026-03-01', 종비용: '국내출장비', 적요: '김철수 출장', 차변: 150000, 대변: 0, 발의번호: 'V1' },
      { 발의일자: '2026-03-04', 종비용: '국내출장비', 적요: '김철수 일부반납', 차변: 0, 대변: 30000, 발의번호: 'V2' }
    ];
    const rowsB = [
      { 사용일자: '2026-03-02', 등록일자: '2026-03-02', 세부항목: '출장비', 품목: '김철수 출장', 사용금액: 120000, 이체상태: '완료', 복원공급금액: 30000 }
    ];
    const first = executeComparison(makeInput(rowsA, rowsB));
    const s3 = first.matchedList.find((m) => m.stageCode === 'STAGE3');
    expect(s3?.keyC).toBeTruthy();

    // O(1) CompareIndex 검증
    expect(first.index.matchByKey.get(s3!.key)).toBe(s3);
    expect(first.index.matchByItemAKey.get(s3!.keyC!)).toBe(s3);
    expect(first.index.matchByItemBKey.get(s3!.keyB)).toBe(s3);

    // keyA|keyB 와 keyA|keyC 모두 해제 기록 후 재대조
    const second = executeComparison(makeInput(rowsA, rowsB, [`${s3!.keyA}|${s3!.keyB}`, `${s3!.keyA}|${s3!.keyC}`]));
    expect(second.matchedList.some((m) => m.stageCode === 'STAGE3')).toBe(false);
    expect(second.checkList.some((c) => c.type === 'CREDIT_A')).toBe(true);
  });

  it('REFUND_NEAR 진단에 내부 상대 건 highlightKey가 포함된다', () => {
    const res = executeComparison(
      makeInput(
        [
          { 발의일자: '2026-01-05', 종비용: '회의비', 적요: '전년도 반납', 차변: 0, 대변: 88000, 발의번호: 'V1' },
          { 발의일자: '2026-02-25', 종비용: '회의비', 적요: '신규 간담회', 차변: 88000, 대변: 0, 발의번호: 'V2' }
        ],
        []
      )
    );
    const oa = res.checkList.find((c) => c.type === 'ONLY_A');
    const cr = res.checkList.find((c) => c.type === 'CREDIT_A');
    expect(oa?.diagnostics?.[0]?.code).toBe('REFUND_NEAR');
    expect(oa?.diagnostics?.[0]?.highlightKey).toBe(cr?.keyA);
    expect(cr?.diagnostics?.[0]?.highlightKey).toBe(oa?.keyA);
  });

  it('대용량(내부 1,500행 + 외부 1,500행 = 3,000행) 대조 및 인덱스 생성이 500ms 이내 완료된다', () => {
    const rowsA: Record<string, unknown>[] = [];
    const rowsB: Record<string, unknown>[] = [];
    for (let i = 0; i < 1500; i++) {
      const amt = 10000 + (i % 700) * 100;
      const day = String((i % 28) + 1).padStart(2, '0');
      const mon = String((i % 12) + 1).padStart(2, '0');
      rowsA.push({ 발의일자: `2026-${mon}-${day}`, 종비용: '회의비', 적요: `자문회의_${i}`, 차변: amt, 대변: 0, 발의번호: `V${i}` });
      rowsB.push({ 사용일자: `2026-${mon}-${day}`, 등록일자: `2026-${mon}-${day}`, 세부항목: '회의비', 품목: `자문회의_${i}`, 사용금액: amt, 이체상태: '완료', 복원공급금액: 0 });
    }
    const t0 = performance.now();
    const res = executeComparison(makeInput(rowsA, rowsB));
    const elapsed = performance.now() - t0;

    expect(res.totals.diff).toBe(0);
    expect(res.matchedList).toHaveLength(1500);
    expect(res.index.matchByKey.size).toBe(1500);
    expect(elapsed).toBeLessThan(500);
  });
});
