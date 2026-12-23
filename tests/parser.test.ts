import { describe, it, expect } from 'vitest';
import { parseCsvLine, parseCsvText, parseSheetRows } from '../src/core/parser';

describe('엑셀/CSV 파서 검증', () => {
  it('RFC-4180 CSV 따옴표 내부 쉼표와 이스케이프 따옴표를 정확히 파싱한다', () => {
    const cells = parseCsvLine('2026-01-15,회의비,"회의비(식대, 다과) ""1차""","125,000"');
    expect(cells).toEqual(['2026-01-15', '회의비', '회의비(식대, 다과) "1차"', '125,000']);
  });

  it('Step R2 [M-2]: 따옴표 내부 줄바꿈(Alt+Enter)이 포함된 멀티라인 CSV를 행 파손 없이 파싱한다', () => {
    const csv = '\uFEFF발의일자,종비용,적요,차변\r\n2026-04-01,회의비,"1차 자문회의\n참석자: 홍길동, 김철수","55,000"\r\n2026-04-02,국내출장비,"대전 출장 ""당일""",20000';
    const aoa = parseCsvText(csv);
    expect(aoa).toHaveLength(3);
    expect(aoa[0]).toEqual(['발의일자', '종비용', '적요', '차변']);
    expect(aoa[1]).toEqual(['2026-04-01', '회의비', '1차 자문회의\n참석자: 홍길동, 김철수', '55,000']);
    expect(aoa[2]).toEqual(['2026-04-02', '국내출장비', '대전 출장 "당일"', '20000']);
  });

  it('RCMS 2단 병합 헤더(사용금액·복원공급금액)를 올바르게 감지한다', () => {
    const aoa = [
      ['과제 집행내역 보고서'],
      ['사용일자', '등록일자', '세부항목', '품목', '사용금액', '', '복원공급금액', '이체상태'],
      ['', '', '', '', '공급가액', '합계', '', ''],
      ['2026-02-01', '2026-02-01', '회의비', '자문회의 식대', 100000, 110000, 0, '이체완료']
    ];
    const parsed = parseSheetRows(aoa, 'B');
    expect(parsed.headerRowIdx).toBe(2);
    expect(parsed.headers.map((h) => h.name)).toContain('사용금액(합계)');
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]['사용금액(합계)']).toBe(110000);
  });
});
