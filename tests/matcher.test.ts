import { describe, it, expect } from 'vitest';
import { executeComparison, type CompareInput } from '../src/core/matcher';
import { RCMS_DEFAULT_PRESET } from '../src/presets/rcms';

function makeBaseInput(rowsA: Record<string, unknown>[], rowsB: Record<string, unknown>[]): CompareInput {
  return {
    filesA: [{ name: '원장.xlsx', headerRowIdx: 1, headers: [], rows: rowsA.map((r, i) => ({ __rowNum: i + 2, ...r })) }],
    filesB: [{ name: '외부.xlsx', headerRowIdx: 1, headers: [], rows: rowsB.map((r, i) => ({ __rowNum: i + 2, ...r })) }],
    cols: {
      A: { date: '발의일자', cat: '종비용', desc: '적요', debit: '차변', credit: '대변', voucher: '발의번호' },
      B: { date: '사용일자', regDate: '등록일자', cat: '세부항목', desc: '품목', amt: '사용금액', status: '이체상태', restore: '복원공급금액' }
    },
    catsA: ['회의비', '국내출장비', '연구재료 구입비'],
    activeCatMap: { '회의비': '회의비', '국내출장비': '출장비', '연구재료 구입비': '연구재료 구입비' },
    excludedCatsA: new Set(),
    preset: RCMS_DEFAULT_PRESET,
    dateFrom: '',
    dateTo: '',
    opts: { prefixLen: 4, refundDays: 30, looseDesc: true, enableSubset: true },
    manualPairs: [],
    approvedCross: [],
    undoneKeys: []
  };
}

describe('0~5단계 자동 정밀 대조 엔진 검증', () => {
  it('1단계 내부 상쇄 시 대변 일자가 4일 이상 앞선 역전 건(적요 상이)은 오상쇄하지 않는다', () => {
    const input = makeBaseInput(
      [
        { 발의일자: '2026-01-05', 종비용: '회의비', 적요: '전년도 오집행 반납', 차변: 0, 대변: 100000, 발의번호: 'V1' },
        { 발의일자: '2026-01-20', 종비용: '회의비', 적요: '신규 세미나 다과', 차변: 100000, 대변: 0, 발의번호: 'V2' }
      ],
      [
        { 사용일자: '2026-01-20', 등록일자: '2026-01-20', 세부항목: '회의비', 품목: '신규 세미나 다과', 사용금액: 100000, 이체상태: '완료', 복원공급금액: 0 }
      ]
    );
    const res = executeComparison(input);
    expect(res.matchedList.some((m) => m.stageCode === 'STAGE2')).toBe(true);
    expect(res.matchedList.some((m) => m.stageCode === 'STAGE1')).toBe(false);
    expect(res.checkList.some((c) => c.type === 'CREDIT_A')).toBe(true);
  });

  it('3단계 RCMS 복원공급금액 반납 차감 일치 및 4단계 1:2 분할 일치를 정확히 수행한다', () => {
    const input = makeBaseInput(
      [
        { 발의일자: '2026-03-01', 종비용: '국내출장비', 적요: '홍길동 서울 출장', 차변: 150000, 대변: 0, 발의번호: 'V10' },
        { 발의일자: '2026-03-05', 종비용: '국내출장비', 적요: '홍길동 출장비 일부반납', 차변: 0, 대변: 30000, 발의번호: 'V11' },
        { 발의일자: '2026-03-10', 종비용: '연구재료 구입비', 적요: '시약 일괄 구매', 차변: 200000, 대변: 0, 발의번호: 'V12' }
      ],
      [
        { 사용일자: '2026-03-02', 등록일자: '2026-03-02', 세부항목: '출장비', 품목: '홍길동 서울 출장', 사용금액: 120000, 이체상태: '완료', 복원공급금액: 30000 },
        { 사용일자: '2026-03-10', 등록일자: '2026-03-10', 세부항목: '연구재료 구입비', 품목: '시약 A', 사용금액: 80000, 이체상태: '완료', 복원공급금액: 0 },
        { 사용일자: '2026-03-10', 등록일자: '2026-03-10', 세부항목: '연구재료 구입비', 품목: '시약 B', 사용금액: 120000, 이체상태: '완료', 복원공급금액: 0 }
      ]
    );
    const res = executeComparison(input);
    expect(res.totals.diff).toBe(0);
    expect(res.checkList).toHaveLength(0);
    expect(res.matchedList.some((m) => m.stageCode === 'STAGE3' && Boolean(m.keyC))).toBe(true);
    expect(res.matchedList.some((m) => m.stageCode === 'STAGE4')).toBe(true);
  });
});
