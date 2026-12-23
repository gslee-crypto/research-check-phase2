export const SUMMARY_ROW_RE = /^(합계|소계|총계|총합계|월계|누계|계)$/;

const WON_FORMATTER = new Intl.NumberFormat('ko-KR');

const NON_NAME_WORDS = new Set([
  '대전시', '서울시', '부산시', '인천시', '광주시', '대구시', '울산시', '세종시', '유성구', '서구', '중구', '동구', '남구', '북구',
  '영수증', '법인카', '신용카', '항공권', '승차권', '철도청', '코레일', '식사비', '다과류', '다과비', '회의비', '출장비', '국내출', '국외출',
  '특허료', '게재료', '논문게', '수수료', '임차료', '인쇄비', '복사비', '사무용', '소모품', '시약재', '재료비', '외주용', '연구실',
  '간접비', '인건비', '학생인', '연구수', '교육훈', '학회참', '세미나', '등록비', '참가비', '숙박비', '일비식', '교통비', '주유비',
  '통행료', '주차비', '택시비', '버스비', '지하철', '기차표', '비행기', '부가세', '공급가', '합계금', '정산금', '반납금', '복원금',
  '취소건', '변경건', '추가건', '지급건', '이체완', '집행완', '결의서', '품의서', '검수조', '거래명', '세금계', '계산서', '견적서'
]);

/** 단일 표준 카테고리 정규화 함수 (유니코드 문자·숫자만 유지) */
export function normCat(str: string): string {
  return String(str || '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
}

export function fmtWon(num: number): string {
  return `${WON_FORMATTER.format(Math.round(Number(num) || 0))}원`;
}

export function parseAmount(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? Math.round(val) : 0;
  const s = String(val == null ? '' : val).trim();
  if (!s || s === '-') return 0;
  const isParenNeg = /^\(.*\)$/.test(s);
  const num = parseFloat(s.replace(/[^0-9.-]/g, ''));
  if (!Number.isFinite(num)) return 0;
  const res = Math.round(num);
  return isParenNeg && res > 0 ? -res : res;
}

export function normalizeDate(val: unknown): string {
  if (val == null || val === '') return '';
  if (typeof val === 'number' && val > 20000 && val < 80000) {
    const dt = new Date(Math.floor(val - 25569) * 86400 * 1000);
    if (!isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  }
  const s = String(val).trim();
  const m = s.match(/(\d{4})[-./년\s]+(\d{1,2})[-./월\s]+(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const m8 = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  return m8 ? `${m8[1]}-${m8[2]}-${m8[3]}` : '';
}

export function diffDays(d1: string, d2: string): number {
  if (!d1 || !d2) return 9999;
  const t1 = Date.parse(d1);
  const t2 = Date.parse(d2);
  return Number.isFinite(t1) && Number.isFinite(t2) ? Math.round(Math.abs(t1 - t2) / 86400000) : 9999;
}

export function getMinDateGap(a: { date?: string }, b: { date?: string; regDate?: string }): number {
  const gaps: number[] = [];
  if (a.date && b.date) gaps.push(diffDays(a.date, b.date));
  if (a.date && b.regDate) gaps.push(diffDays(a.date, b.regDate));
  return gaps.length ? Math.min(...gaps) : 9999;
}

export function extractPersonNames(text: string): string[] {
  const s = String(text || '');
  const names = new Set<string>();
  [
    /(?:출장자|참석자|수령인|지급대상|연구자|연구원|교수|박사|학생)[:\s]*([가-힣]{2,4})/g,
    /\[[^\]]*출장[^\]]*\]\s*([가-힣]{2,4})/g,
    /([가-힣]{2,4})\s*(?:외\s*\d+명|연구원|교수|박사|학생|씨|님)/g
  ].forEach((re) => {
    let m: RegExpExecArray | null;
    while ((m = re.exec(s)) !== null) {
      if (m[1] && !NON_NAME_WORDS.has(m[1])) names.add(m[1]);
    }
  });
  return Array.from(names);
}

export function hasConflictingNames(a: { desc: string }, b: { desc: string }): boolean {
  const nA = extractPersonNames(a.desc);
  const nB = extractPersonNames(b.desc);
  return nA.length > 0 && nB.length > 0 && !nA.some((x) => nB.includes(x));
}

export function extractEmbeddedDates(text: string): string[] {
  const s = String(text || '');
  const found: string[] = [];
  let m: RegExpExecArray | null;
  const reFull = /(\d{4})[-./](\d{1,2})[-./](\d{1,2})/g;
  while ((m = reFull.exec(s)) !== null) found.push(`${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`);
  const reMD = /(?:^|[\s([~])(\d{2})[-./](\d{2})(?:$|[\s)\]~])/g;
  while ((m = reMD.exec(s)) !== null) {
    const mo = parseInt(m[1], 10);
    const da = parseInt(m[2], 10);
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) found.push(`${m[1]}-${m[2]}`);
  }
  return found;
}

export function hasConflictingEmbeddedDates(a: { desc: string }, b: { desc: string }): boolean {
  const dA = extractEmbeddedDates(a.desc);
  const dB = extractEmbeddedDates(b.desc);
  return dA.length > 0 && dB.length > 0 && !dA.some((x) => dB.includes(x));
}

export function descPrefixMatch(descA: string, descB: string, len: number): boolean {
  const a = String(descA || '').replace(/\s+/g, '').toLowerCase();
  const b = String(descB || '').replace(/\s+/g, '').toLowerCase();
  if (!a || !b) return false;
  const n = Math.max(1, len || 4);
  const pa = a.slice(0, n);
  const pb = b.slice(0, n);
  return pa === pb || a.includes(pb) || b.includes(pa);
}

export function isSummaryRow(cat: unknown, dateRaw: unknown, desc: unknown): boolean {
  const clean = (v: unknown) => String(v == null ? '' : v).replace(/[\s[\]()]/g, '');
  return SUMMARY_ROW_RE.test(clean(cat)) || SUMMARY_ROW_RE.test(clean(dateRaw)) || SUMMARY_ROW_RE.test(clean(desc));
}
