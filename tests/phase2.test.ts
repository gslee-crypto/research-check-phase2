import { describe, it, expect } from 'vitest';
import { executeComparison, solveOptimalBipartite, type CompareInput } from '../src/core/matcher';
import { RCMS_DEFAULT_PRESET } from '../src/presets/rcms';

function makeInput(
  rowsA: Record<string, unknown>[],
  rowsB: Record<string, unknown>[],
  enableSubset = true
): CompareInput {
  return {
    filesA: [{ name: '원장.xlsx', headerRowIdx: 1, headers: [], rows: rowsA.map((r, i) => ({ __rowNum: i + 2, ...r })) }],
    filesB: [{ name: '외부.xlsx', headerRowIdx: 1, headers: [], rows: rowsB.map((r, i) => ({ __rowNum: i + 2, ...r })) }],
    cols: {
      A: { date: '발의일자', cat: '종비용', desc: '적요', debit: '차변', credit: '대변', voucher: '발의번호' },
      B: { date: '사용일자', regDate: '등록일자', cat: '세부항목', desc: '품목', amt: '사용금액', status: '이체상태', restore: '복원공급금액' }
    },
    catsA: ['사무용품비', '회의비', '국내출장비', '연구재료 구입비'],
    activeCatMap: { '사무용품비': '연구실운영비', '회의비': '회의비', '국내출장비': '출장비', '연구재료 구입비': '연구재료 구입비' },
    excludedCatsA: new Set(),
    preset: RCMS_DEFAULT_PRESET,
    dateFrom: '',
    dateTo: '',
    opts: { prefixLen: 4, refundDays: 30, looseDesc: true, enableSubset },
    manualPairs: [],
    approvedCross: [],
    undoneKeys: []
  };
}

describe('Phase 2 지능화 엔진 (P2-1 · P2-3 · P2-4 · P2-6) 검증', () => {
  it('P2-1: 사무용품비 품목별 3건(5천+1만+2만=3만5천) 및 동일 발의번호 6건 합산 → 외부 1건 양방향 추론', () => {
    const res3 = executeComparison(
      makeInput(
        [
          { 발의일자: '2026-04-02', 종비용: '사무용품비', 적요: '노트 1권', 차변: 5000, 대변: 0, 발의번호: 'V-100' },
          { 발의일자: '2026-04-02', 종비용: '사무용품비', 적요: '볼펜 10자루', 차변: 10000, 대변: 0, 발의번호: 'V-100' },
          { 발의일자: '2026-04-02', 종비용: '사무용품비', 적요: 'A4용지 2박스', 차변: 20000, 대변: 0, 발의번호: 'V-100' }
        ],
        [
          { 사용일자: '2026-04-02', 등록일자: '2026-04-02', 세부항목: '연구실운영비', 품목: '사무용품 일괄 구매', 사용금액: 35000, 이체상태: '완료', 복원공급금액: 0 }
        ],
        false
      )
    );
    const extItem = res3.checkList.find((x) => x.type === 'ONLY_B');
    const intItem = res3.checkList.find((x) => x.type === 'ONLY_A');
    expect(extItem?.diagnostics?.[0]?.code).toBe('ITEMIZED_BUNDLE');
    expect(extItem?.diagnostics?.[0]?.preselectKeys).toHaveLength(3);
    expect(intItem?.diagnostics?.[0]?.code).toBe('ITEMIZED_BUNDLE');
    expect(intItem?.diagnostics?.[0]?.baseCheckKey).toBe(extItem?.key);

    const sixItems = [1000, 2000, 3000, 4000, 5000, 6000].map((amt, i) => ({
      발의일자: '2026-04-05', 종비용: '사무용품비', 적요: `품목_${i + 1}`, 차변: amt, 대변: 0, 발의번호: 'V-200'
    }));
    const res6 = executeComparison(
      makeInput(sixItems, [
        { 사용일자: '2026-04-05', 등록일자: '2026-04-05', 세부항목: '연구실운영비', 품목: '문구 6종 일괄', 사용금액: 21000, 이체상태: '완료', 복원공급금액: 0 }
      ])
    );
    const ext6 = res6.checkList.find((x) => x.type === 'ONLY_B');
    expect(ext6?.diagnostics?.[0]?.code).toBe('ITEMIZED_BUNDLE');
    expect(ext6?.diagnostics?.[0]?.preselectKeys).toHaveLength(6);
  });

  it('P2-1: 부가세(10%) 차이 의심(내부 110,000원 ↔ 외부 100,000원)을 정확히 진단한다', () => {
    const res = executeComparison(
      makeInput(
        [{ 발의일자: '2026-05-01', 종비용: '연구재료 구입비', 적요: '시약 구매', 차변: 110000, 대변: 0, 발의번호: 'V-301' }],
        [{ 사용일자: '2026-05-02', 등록일자: '2026-05-02', 세부항목: '연구재료 구입비', 품목: '시약 구매', 사용금액: 100000, 이체상태: '완료', 복원공급금액: 0 }]
      )
    );
    const a = res.checkList.find((x) => x.type === 'ONLY_A');
    expect(a?.diagnostics?.[0]?.code).toBe('VAT_10');
  });

  it('P2-4: 동일 금액 경합 구간에서 순서 의존 오매칭 없이 전역 최적 매칭(2건 전체 일치)을 수행한다', () => {
    const res = executeComparison(
      makeInput(
        [
          { 발의일자: '2026-01-10', 종비용: '국내출장비', 적요: '[출장] 홍길동 대전', 차변: 50000, 대변: 0, 발의번호: 'V1' },
          { 발의일자: '2026-01-12', 종비용: '국내출장비', 적요: '[출장] 김철수 서울', 차변: 50000, 대변: 0, 발의번호: 'V2' }
        ],
        [
          { 사용일자: '2026-01-12', 등록일자: '2026-01-12', 세부항목: '출장비', 품목: '출장 여비 지급', 사용금액: 50000, 이체상태: '완료', 복원공급금액: 0 },
          { 사용일자: '2026-01-25', 등록일자: '2026-01-25', 세부항목: '출장비', 품목: '[출장] 홍길동 대전', 사용금액: 50000, 이체상태: '완료', 복원공급금액: 0 }
        ]
      )
    );
    expect(res.checkList).toHaveLength(0);
    expect(res.matchedList).toHaveLength(2);
    expect(solveOptimalBipartite(['a', 'b'], [1, 2], () => 10)).toHaveLength(2);
  });

  it('P2-3 & P2-6: 적요 상이·날짜 큰 차이는 재확인 권장으로 분류되고, 동일 발의번호 이중 기표만 중복 탐지한다', () => {
    const res = executeComparison(
      makeInput(
        [
          { 발의일자: '2026-01-02', 종비용: '회의비', 적요: '자문회의 다과', 차변: 42000, 대변: 0, 발의번호: 'V10' },
          // 동일 발의번호(V11) 2건 -> 중복 의심 탐지 대상
          { 발의일자: '2026-02-10', 종비용: '회의비', 적요: '점심 식대', 차변: 33000, 대변: 0, 발의번호: 'V11' },
          { 발의일자: '2026-02-10', 종비용: '회의비', 적요: '점심 식대', 차변: 33000, 대변: 0, 발의번호: 'V11' },
          // 날짜·금액·적요 같아도 발의번호(V21 vs V22)가 다르면 별도 건(정상)
          { 발의일자: '2026-06-29', 종비용: '회의비', 적요: 'Anaconda Business Subscription', 차변: 999900, 대변: 0, 발의번호: 'V21' },
          { 발의일자: '2026-06-29', 종비용: '회의비', 적요: 'Anaconda Business Subscription', 차변: 999900, 대변: 0, 발의번호: 'V22' }
        ],
        [
          { 사용일자: '2026-02-05', 등록일자: '2026-02-05', 세부항목: '회의비', 품목: '외부 회의 식사', 사용금액: 42000, 이체상태: '완료', 복원공급금액: 0 }
        ]
      )
    );
    const matched = res.matchedList[0];
    expect(matched?.confidence?.level).toBe('REVIEW');
    const dupItems = res.checkList.filter((x) => (x.duplicateCount || 0) >= 2);
    expect(dupItems).toHaveLength(2);
    expect(dupItems.every((x) => x.voucher === 'V11')).toBe(true);
  });

  it('P2-6: 출장비 적요에 "외 N명"이 있으면 (1 + N)건까지 정상으로 인정하고 초과 시에만 중복 의심 표시', () => {
    const trip2Desc = '[국내출장] 정다혜 외 1명 / 대전-대전 / 공공데이터 분석';
    const trip3Desc = '[국내출장] 홍길동 외 2명 / 대전-서울 / 공동연구 협의';
    const tripOverDesc = '[국내출장] 김철수 외 2명 / 대전-부산 / 현장 점검';

    const rowsA = [
      // 외 1명 -> 2건 (정상)
      { 발의일자: '2026-03-10', 종비용: '국내출장비', 적요: trip2Desc, 차변: 20000, 대변: 0, 발의번호: 'C1' },
      { 발의일자: '2026-03-10', 종비용: '국내출장비', 적요: trip2Desc, 차변: 20000, 대변: 0, 발의번호: 'C2' },
      // 외 2명 -> 3건 (정상)
      { 발의일자: '2026-03-11', 종비용: '국내출장비', 적요: trip3Desc, 차변: 30000, 대변: 0, 발의번호: 'C3' },
      { 발의일자: '2026-03-11', 종비용: '국내출장비', 적요: trip3Desc, 차변: 30000, 대변: 0, 발의번호: 'C4' },
      { 발의일자: '2026-03-11', 종비용: '국내출장비', 적요: trip3Desc, 차변: 30000, 대변: 0, 발의번호: 'C5' },
      // 외 2명 -> 4건 (3건 초과이므로 중복 의심!)
      { 발의일자: '2026-03-12', 종비용: '국내출장비', 적요: tripOverDesc, 차변: 25000, 대변: 0, 발의번호: 'C6' },
      { 발의일자: '2026-03-12', 종비용: '국내출장비', 적요: tripOverDesc, 차변: 25000, 대변: 0, 발의번호: 'C7' },
      { 발의일자: '2026-03-12', 종비용: '국내출장비', 적요: tripOverDesc, 차변: 25000, 대변: 0, 발의번호: 'C8' },
      { 발의일자: '2026-03-12', 종비용: '국내출장비', 적요: tripOverDesc, 차변: 25000, 대변: 0, 발의번호: 'C9' }
    ];
    const rowsB = rowsA.map((r) => ({
      사용일자: r.발의일자, 등록일자: r.발의일자, 세부항목: '출장비', 품목: r.적요,
      사용금액: r.차변, 이체상태: '완료', 복원공급금액: 0
    }));

    const res = executeComparison(makeInput(rowsA, rowsB));
    const dupMatches = res.matchedList.filter((m) => (m.duplicateCount || 0) >= 2);
    expect(res.matchedList).toHaveLength(9);
    expect(dupMatches).toHaveLength(4);
    expect(dupMatches.every((m) => m.descA === tripOverDesc && m.duplicateCount === 4)).toBe(true);
  });

  it('Step R1 [H-1]: 일반 비목에서 발의번호가 다른 2건이 외부와 1:1 매칭되어도 일치 내역 dupB 오탐이 발생하지 않는다', () => {
    const rowsA = [
      { 발의일자: '2026-06-29', 종비용: '회의비', 적요: 'Anaconda Business Subscription', 차변: 999900, 대변: 0, 발의번호: 'C20260907-01321' },
      { 발의일자: '2026-06-29', 종비용: '회의비', 적요: 'Anaconda Business Subscription', 차변: 999900, 대변: 0, 발의번호: 'C20260907-01325' }
    ];
    const rowsB = [
      { 사용일자: '2026-06-29', 등록일자: '2026-06-29', 세부항목: '회의비', 품목: 'Anaconda Business Subscription', 사용금액: 999900, 이체상태: '완료', 복원공급금액: 0 },
      { 사용일자: '2026-06-29', 등록일자: '2026-06-29', 세부항목: '회의비', 품목: 'Anaconda Business Subscription', 사용금액: 999900, 이체상태: '완료', 복원공급금액: 0 }
    ];
    const res = executeComparison(makeInput(rowsA, rowsB));
    expect(res.matchedList).toHaveLength(2);
    expect(res.matchedList.filter((m) => (m.duplicateCount || 0) >= 2)).toHaveLength(0);
  });

  it('Step R1 [H-3]: 자동 내부 상쇄는 비활성화되어 있고, 수동 내부 상쇄(OFFSET) 지정 시에만 상쇄·인덱싱된다', () => {
    const rowsA = [
      { 발의일자: '2026-07-28', 종비용: '국내출장비', 적요: '[국내출장] 정다혜 외 0명', 차변: 20000, 대변: 0, 발의번호: 'V-A1' },
      { 발의일자: '2026-08-04', 종비용: '국내출장비', 적요: '[대변] 정다혜 출장취소', 차변: 0, 대변: 20000, 발의번호: 'V-C1' }
    ];
    const baseInput = makeInput(rowsA, []);
    const autoRes = executeComparison(baseInput);
    expect(autoRes.matchedList).toHaveLength(0);
    expect(autoRes.checkList).toHaveLength(2);
    expect(autoRes.checkList.find((x) => x.type === 'ONLY_A')?.diagnostics?.[0]?.actionType).toBe('MANUAL_OFFSET');

    const debitKey = autoRes.debitsA[0].key;
    const creditKey = autoRes.creditsA[0].key;
    const manualRes = executeComparison({
      ...baseInput,
      manualPairs: [{ id: 'mp_off_1', keysA: [debitKey], keysB: [creditKey], kind: 'OFFSET' }]
    });
    expect(manualRes.checkList).toHaveLength(0);
    expect(manualRes.matchedList).toHaveLength(1);
    expect(manualRes.matchedList[0].isInternalOffset).toBe(true);
    expect(manualRes.matchedList[0].amtB).toBe(0);
    expect(manualRes.index.matchByItemAKey.get(debitKey)).toBe(manualRes.matchedList[0]);
    expect(manualRes.index.matchByItemAKey.get(creditKey)).toBe(manualRes.matchedList[0]);
  });
});
