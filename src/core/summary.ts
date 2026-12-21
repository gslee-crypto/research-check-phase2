import type { SummaryGroup } from '../types';
import { normCat } from '../utils/format';
import { compareCatA } from '../presets/catOrder';

export interface InternalCatStat { catA: string; mappedB: string; debit: number; credit: number; }
export interface ExtCatStat { catB: string; amt: number; }

export function buildSummaryGroups(
  internalStatsByCat: Map<string, InternalCatStat>,
  extStatsByNorm: Map<string, ExtCatStat>,
  crossCountMap: Map<string, number>
): SummaryGroup[] {
  const groupMap = new Map<string, SummaryGroup>();
  const usedExtNorms = new Set<string>();

  Array.from(internalStatsByCat.values()).forEach((st) => {
    const extNorm = st.mappedB ? normCat(st.mappedB) : '';
    const gKey = extNorm ? `EXT:${extNorm}` : `INT:${st.catA}`;
    if (!groupMap.has(gKey)) {
      const extStat = extNorm ? extStatsByNorm.get(extNorm) : null;
      if (extNorm) usedExtNorms.add(extNorm);
      groupMap.set(gKey, {
        key: gKey,
        extNorm,
        extCat: st.mappedB || (extStat ? extStat.catB : ''),
        rows: [],
        netA: 0,
        extAmt: extStat ? extStat.amt : 0,
        diff: 0,
        crossCount: extNorm ? (crossCountMap.get(extNorm) || 0) : 0
      });
    }
    groupMap.get(gKey)!.rows.push({
      catA: st.catA, debit: st.debit, credit: st.credit, netA: st.debit - st.credit, isExternalOnly: false
    });
  });

  extStatsByNorm.forEach((extStat, extNorm) => {
    if (usedExtNorms.has(extNorm)) return;
    groupMap.set(`EXTONLY:${extNorm}`, {
      key: `EXTONLY:${extNorm}`,
      extNorm,
      extCat: extStat.catB,
      rows: [{ catA: `(내부 미집행 · ${extStat.catB})`, debit: 0, credit: 0, netA: 0, isExternalOnly: true }],
      netA: 0,
      extAmt: extStat.amt,
      diff: -extStat.amt,
      crossCount: crossCountMap.get(extNorm) || 0
    });
  });

  return Array.from(groupMap.values()).map((g) => {
    g.rows.sort((a, b) => compareCatA(a.catA, b.catA));
    g.netA = g.rows.reduce((s, r) => s + r.netA, 0);
    g.diff = g.netA - g.extAmt;
    return g;
  }).sort((a, b) => {
    if (a.rows[0].isExternalOnly !== b.rows[0].isExternalOnly) return a.rows[0].isExternalOnly ? 1 : -1;
    return compareCatA(a.rows[0].catA, b.rows[0].catA);
  });
}
