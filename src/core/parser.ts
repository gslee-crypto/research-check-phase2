import type { HeaderDef, RawRow, UploadedFile } from '../types';
import { COL_HINTS_A, COL_HINTS_B } from '../presets/presetManager';

export function colIdxToLetter(idx: number): string {
  let n = idx + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (ch === ',' && !inQ) {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

/**
 * RFC-4180 스트림형 CSV 파서
 * - 셀 내부 줄바꿈(\n / \r\n)이 따옴표 안에 들어 있어도 행이 깨지지 않고 보존됨
 */
export function parseCsvText(rawText: string): string[][] {
  const text = rawText.charCodeAt(0) === 0xFEFF ? rawText.slice(1) : rawText;
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQ = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQ && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === ',' && !inQ) {
      row.push(cur);
      cur = '';
    } else if ((ch === '\n' || ch === '\r') && !inQ) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }

  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

export function parseSheetRows(aoa: unknown[][], side: 'A' | 'B'): { headers: HeaderDef[]; rows: RawRow[]; headerRowIdx: number } {
  if (!Array.isArray(aoa) || !aoa.length) return { headers: [], rows: [], headerRowIdx: 0 };
  const allHints = Object.values(side === 'A' ? COL_HINTS_A : COL_HINTS_B).flat();
  let bestRow = 0;
  let bestScore = -1;
  for (let r = 0; r < Math.min(aoa.length, 15); r++) {
    let score = 0;
    (aoa[r] || []).forEach((cell) => {
      const txt = String(cell == null ? '' : cell).replace(/\s+/g, '');
      if (txt && allHints.some((h) => txt === h || txt.includes(h))) score += 2;
    });
    if (score > bestScore) { bestScore = score; bestRow = r; }
  }

  const row1 = aoa[bestRow] || [];
  const row2 = aoa[bestRow + 1] || [];
  const subKeywords = ['본예산', '계속비', '이월금', '차변', '대변', '공급가액', '부가세', '합계'];
  const row2LooksLikeData = row2.some((cell) => {
    if (typeof cell === 'number' && Math.abs(cell) >= 100) return true;
    const s = String(cell == null ? '' : cell).trim();
    return /^\d{4}[-./]\d{1,2}[-./]\d{1,2}/.test(s) || /^-?\d{1,3}(,\d{3})+$/.test(s);
  });
  const hasSubHeader = !row2LooksLikeData && row2.some((cell) => {
    const txt = String(cell == null ? '' : cell).replace(/\s+/g, '');
    return subKeywords.some((k) => txt === k);
  });

  const dataStartRow = hasSubHeader ? bestRow + 2 : bestRow + 1;
  const maxCols = Math.max(row1.length, hasSubHeader ? row2.length : 0);
  const nameCount = new Map<string, number>();
  const headers: HeaderDef[] = [];
  let lastTop = '';

  for (let c = 0; c < maxCols; c++) {
    const topRaw = String(row1[c] == null ? '' : row1[c]).trim().replace(/\r?\n/g, ' ');
    if (topRaw) lastTop = topRaw;
    const subRaw = hasSubHeader ? String(row2[c] == null ? '' : row2[c]).trim().replace(/\r?\n/g, ' ') : '';
    let baseName = topRaw || lastTop || `열_${colIdxToLetter(c)}`;
    if (hasSubHeader && subRaw && subRaw !== topRaw) baseName = `${baseName}(${subRaw})`;
    const cnt = (nameCount.get(baseName) || 0) + 1;
    nameCount.set(baseName, cnt);
    const key = cnt === 1 ? baseName : `${baseName}__${cnt}`;
    const label = cnt === 1 ? `${baseName} (${colIdxToLetter(c)}열)` : `${baseName} #${cnt} (${colIdxToLetter(c)}열)`;
    headers.push({ idx: c, name: baseName, key, label });
  }

  const rows: RawRow[] = [];
  for (let r = dataStartRow; r < aoa.length; r++) {
    const rawRow = aoa[r];
    if (!Array.isArray(rawRow) || !rawRow.some((v) => v != null && String(v).trim() !== '')) continue;
    const obj: RawRow = { __rowNum: r + 1 };
    headers.forEach((h) => { obj[h.key] = rawRow[h.idx]; });
    rows.push(obj);
  }
  return { headers, rows, headerRowIdx: bestRow + 1 };
}

export async function readUploadedFile(file: File, side: 'A' | 'B'): Promise<UploadedFile> {
  const buf = await file.arrayBuffer();
  let aoa: unknown[][] = [];
  if (file.name.toLowerCase().endsWith('.csv')) {
    let text = new TextDecoder('utf-8').decode(buf);
    if (text.includes('\uFFFD')) text = new TextDecoder('euc-kr').decode(buf);
    aoa = parseCsvText(text);
  } else {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(buf, { type: 'array' });
    aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
  }
  const parsed = parseSheetRows(aoa, side);
  return { name: file.name, headers: parsed.headers, rows: parsed.rows, headerRowIdx: parsed.headerRowIdx };
}
