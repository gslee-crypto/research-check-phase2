export type SortDir = 'asc' | 'desc';

export function sortArrow(currentCol: string, currentDir: SortDir, col: string): string {
  if (currentCol !== col) return '';
  return currentDir === 'asc' ? ' ▲' : ' ▼';
}

export function toggleSort(
  stateObj: { sortCol: string; sortDir: SortDir },
  col: string
): void {
  if (stateObj.sortCol === col) {
    stateObj.sortDir = stateObj.sortDir === 'asc' ? 'desc' : 'asc';
  } else {
    stateObj.sortCol = col;
    stateObj.sortDir = 'asc';
  }
}

export function compareDateStr(da: string, db: string): number {
  if (!da && !db) return 0;
  if (!da) return 1;
  if (!db) return -1;
  return da.localeCompare(db);
}

export function compareKorean(a: string, b: string): number {
  return String(a || '').localeCompare(String(b || ''), 'ko');
}
