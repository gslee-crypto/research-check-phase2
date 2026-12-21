import type { WorkSheet } from 'xlsx';
import type { AppState } from '../types';
import { fmtWon } from '../utils/format';
import { copyTextSafe, showToast, triggerDownload } from '../utils/dom';
import { getMemo, isChecked } from '../state/store';

export async function downloadExcel(state: AppState): Promise<void> {
  if (!state.result) { showToast('먼저 대조를 실행해 주세요.', 'warn'); return; }
  const XLSX = await import('xlsx');
  const res = state.result;
  const t = res.totals;
  const wb = XLSX.utils.book_new();

  const fmtNumCols = (ws: WorkSheet, cols: number[]) => {
    const range = XLSX.utils.decode_range(String(ws['!ref'] || 'A1:A1'));
    for (let R = 1; R <= range.e.r; R++) {
      cols.forEach((C) => {
        const addr = XLSX.utils.encode_cell({ r: R, c: C });
        const cell = ws[addr] as { v?: unknown; z?: string } | undefined;
        if (cell && typeof cell.v === 'number') cell.z = '#,##0';
      });
    }
  };

  const checkedCnt = res.checkList.filter((x) => isChecked(x.key)).length;
  const s1 = XLSX.utils.aoa_to_sheet([
    ['항목', '내용'],
    ['점검 일시', new Date().toLocaleString('ko-KR')],
    ['적용 프리셋', state.currentPreset],
    ['내부 원장 파일', state.session.filesA.map((f) => f.name).join(', ')],
    ['외부 시스템 파일', state.session.filesB.map((f) => f.name).join(', ')],
    ['내부 차변 합계', t.debitA], ['내부 대변 합계', t.creditA], ['내부 순집행액', t.netA],
    ['외부 집행액', t.extB], ['총 차액 (내부 - 외부)', t.diff],
    ['확인 필요 건수', `${checkedCnt} / ${res.checkList.length}건 확인`],
    ['일치 내역 건수', `${res.matchedList.length}건`],
    ['외부 0원·취소·복원 건수', `${res.zeroListB.length}건`]
  ]);
  fmtNumCols(s1, [1]);
  s1['!cols'] = [{ wch: 24 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, s1, '점검 요약');

  const sumRows: unknown[][] = [['세세세목', '외부 항목', '내부 차변', '내부 대변', '내부 순집행', '외부 집행(그룹)', '차액(그룹)', '상태']];
  res.summaryGroups.forEach((g) => {
    g.rows.forEach((r, idx) => {
      sumRows.push([r.catA, g.extCat || '(외부 미연결)', r.debit, r.credit, r.netA, idx === 0 ? g.extAmt : '', idx === 0 ? g.diff : '', idx === 0 ? (g.diff === 0 ? '일치' : '차액 발생') : '']);
    });
  });
  sumRows.push(['총합계', '', t.debitA, t.creditA, t.netA, t.extB, t.diff, t.diff === 0 ? '전체 일치' : '차액 존재']);
  const s2 = XLSX.utils.aoa_to_sheet(sumRows);
  fmtNumCols(s2, [2, 3, 4, 5, 6]);
  XLSX.utils.book_append_sheet(wb, s2, '비목별 비교표');

  const chkRows: unknown[][] = [['확인', '구분', '집행일자', '등록일자', '세세세목', '외부 항목', '발의번호', '적요/품목', '금액', '복원금액', '검토 메모']];
  res.checkList.forEach((x) => {
    chkRows.push([isChecked(x.key) ? '확인' : '미확인', x.type, x.date || '', x.regDateB || '', x.catA || '', x.catB || '', x.voucher || '', x.descB && x.descB !== x.desc ? `${x.desc} / 외부: ${x.descB}` : x.desc, x.amt, x.restoreAmt || 0, getMemo(x.key)]);
  });
  const s3 = XLSX.utils.aoa_to_sheet(chkRows);
  fmtNumCols(s3, [8, 9]);
  XLSX.utils.book_append_sheet(wb, s3, '확인 필요');

  const mRows: unknown[][] = [['매칭 단계', '내부일자', '외부일자', '세세세목', '외부 항목', '발의번호', '내부 적요', '외부 품목', '내부 금액', '외부 금액', '복원금액']];
  res.matchedList.forEach((m) => {
    mRows.push([m.stage, m.date || '', m.dateB || m.regDateB || '', m.catA || '', m.catB || '', m.voucher || '', m.descATitle || m.descA, m.descBTitle || m.descB, m.amt, m.isInternalOffset ? 0 : m.amtB, m.restoreAmtB || 0]);
  });
  const s4 = XLSX.utils.aoa_to_sheet(mRows);
  fmtNumCols(s4, [8, 9, 10]);
  XLSX.utils.book_append_sheet(wb, s4, '일치 내역');

  const zRows: unknown[][] = [['집행일자', '등록일자', '외부 항목', '적요/품목', '집행금액', '복원공급금액', '집행 반영 여부', '원본 상태']];
  res.zeroListB.forEach((z) => {
    zRows.push([z.date || '', z.regDate || '', z.catB, z.desc, z.amt, z.restoreAmt || 0, z.isExcluded ? '제외(취소·0원)' : '포함(부분복원)', z.status || '']);
  });
  const s5 = XLSX.utils.aoa_to_sheet(zRows);
  fmtNumCols(s5, [4, 5]);
  XLSX.utils.book_append_sheet(wb, s5, '외부 0원·취소·복원');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  triggerDownload(
    new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `연구비집행점검_보고서_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
  showToast('엑셀 보고서(5개 시트 · 전체 대조 결과 기준) 저장 완료', 'success');
}

export function buildDiffSummaryText(state: AppState): string {
  if (!state.result) return '';
  const res = state.result;
  const t = res.totals;
  const diffGroups = res.summaryGroups.filter((g) => g.diff !== 0);
  const lines = [
    `[연구비 집행내역 점검 차액 요약] (${new Date().toISOString().slice(0, 10)} · ${state.currentPreset})`,
    `- 내부 순집행: ${fmtWon(t.netA)} / 외부 집행: ${fmtWon(t.extB)} / 총 차액: ${fmtWon(t.diff)}`,
    `- 미확인 건수: ${res.checkList.filter((x) => !isChecked(x.key)).length}건 (전체 확인 필요 ${res.checkList.length}건)`
  ];
  if (diffGroups.length) {
    lines.push(`- 차액 발생 비목 (${diffGroups.length}개):`);
    diffGroups.forEach((g) => {
      const name = g.rows.length > 1 ? `${g.extCat || g.rows[0].catA} (${g.rows.map((r) => r.catA).join(', ')})` : g.rows[0].catA;
      lines.push(`  · ${name}: 차액 ${fmtWon(g.diff)} (내부 ${fmtWon(g.netA)} / 외부 ${fmtWon(g.extAmt)})`);
    });
  } else {
    lines.push('- 차액 발생 비목 없음 (전 비목 금액 일치)');
  }
  return lines.join('\n');
}

export function copyDiffSummary(state: AppState): void {
  if (!state.result) { showToast('먼저 대조를 실행해 주세요.', 'warn'); return; }
  copyTextSafe(buildDiffSummaryText(state));
  showToast('차액 요약 텍스트가 클립보드에 복사되었습니다.', 'success');
}
