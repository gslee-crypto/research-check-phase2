import type { ActiveColKeys, AppState, HeaderDef, Preset } from '../types';
import { STORAGE_PRESETS_KEY } from '../version';
import { isSummaryRow } from '../utils/format';
import { compareCatA, normCatKey } from './catOrder';
import { EZBARO_CAT_MAP, EZBARO_DEFAULT_PRESET, EZBARO_NO_EXTERNAL_CATS, OLD_EZBARO_DEFAULTS } from './ezbaro';
import { OLD_RCMS_DEFAULTS, RCMS_CAT_MAP, RCMS_DEFAULT_PRESET, RCMS_NO_EXTERNAL_CATS } from './rcms';

export const DEFAULT_PRESETS: Record<string, Preset> = {
  '이지바로': EZBARO_DEFAULT_PRESET,
  'RCMS': RCMS_DEFAULT_PRESET
};

export const COL_HINTS_A: Record<keyof ActiveColKeys['A'], string[]> = {
  date: ['발의일자', '집행일자', '회계일자', '전표일자', '일자'],
  cat: ['종비용', '세세세목', '세세목', '비목', '세목', '계정과목'],
  desc: ['적요', '내역', '집행내역', '내용', '품명'],
  debit: ['차변', '차변금액', '집행금액', '지출금액'],
  credit: ['대변', '대변금액', '반납금액', '수입금액'],
  voucher: ['발의번호', '전표번호', '결의번호', '증빙번호']
};

export const COL_HINTS_B: Record<keyof ActiveColKeys['B'], string[]> = {
  date: ['사용일자', '집행일자', '이체일자', '지급일자', '거래일자'],
  regDate: ['등록일자', '결의일자', '신청일자', '접수일자'],
  cat: ['사용용도', '세부항목', '세목', '비목'],
  desc: ['집행내역', '품목', '사용내역', '적요', '내용'],
  amt: ['연구비사용금액', '사용금액', '집행금액', '이체공급금액', '지급금액', '금액'],
  status: ['취소여부', '이체상태', '집행상태', '상태'],
  restore: ['복원공급금액', '복원금액', '반납금액']
};

/** 연구비 비목 유사도 추천 시 연관 개념 매칭용 핵심 어근 그룹 */
const DOMAIN_CONCEPTS: readonly (readonly string[])[] = [
  ['인건비', '급여', '보수', '인력'],
  ['학생'],
  ['시설', '장비', '기기', '설비', '인프라', '임차', '운영', '유지'],
  ['재료', '시약', '제작', '시험제품'],
  ['지식재산', '특허', '출원'],
  ['기술도입', '전문가', '원고', '강사', '자문', '서비스', '용역'],
  ['회의', '세미나', '식대', '다과'],
  ['출장', '여비', '항공', '숙박'],
  ['소프트웨어', '네트워크', '네크워크', '데이터베이스', '클라우드'],
  ['사무용품', '소모품', '연구실', '연구환경'],
  ['교육', '훈련', '학회', '참가', '야근', '특근'],
  ['문헌', '논문', '게재', '인쇄', '복사', '공과금', '공공요금', '우편', '택배', '수수료', '기타', '그밖의'],
  ['수당', '보안', '장려금', '보상금'],
  ['위탁', '공동연구', '국제공동', '부담비'],
  ['간접', '간접경비']
];

export type CatMatchMode = 'EXACT' | 'NORM' | 'FUZZY' | 'NO_EXTERNAL' | 'UNMAPPED';
export interface CatResolveResult { mappedB: string; mode: CatMatchMode; reason: string; }
export interface UnmappedSuggestion {
  catA: string; currentMappedB: string; recommendedB: string; score: number; reason: string; isMismatch: boolean;
}

export function normCatStrict(str: string): string {
  return normCatKey(str);
}

/** '출장비' 끝 두 글자('장비') 등 한국어 복합명사 비용 접미사 오인식 방지용 정규화 */
function normalizeForSemantic(str: string): string {
  return normCatStrict(str).replace(/출장비/g, '출장').replace(/포장비/g, '포장');
}

export function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

export function matchByNormOrTypo(
  target: string,
  candidates: string[]
): { value: string; mode: 'EXACT' | 'NORM' | 'FUZZY'; reason: string } | null {
  const rawTarget = String(target || '').trim();
  if (!rawTarget || !candidates.length) return null;
  const exact = candidates.find((c) => c.trim() === rawTarget);
  if (exact) return { value: exact, mode: 'EXACT', reason: '완전 일치' };

  const normT = normCatStrict(rawTarget);
  if (!normT) return null;
  const normHit = candidates.find((c) => normCatStrict(c) === normT);
  if (normHit) return { value: normHit, mode: 'NORM', reason: '특수문자·공백 보정 일치' };

  let best: { value: string; dist: number } | null = null;
  for (const cand of candidates) {
    const normC = normCatStrict(cand);
    if (!normC) continue;
    const minLen = Math.min(normT.length, normC.length);
    const maxAllowed = minLen >= 7 ? 2 : minLen >= 4 ? 1 : 0;
    if (maxAllowed === 0 || Math.abs(normT.length - normC.length) > maxAllowed) continue;
    const dist = editDistance(normT, normC);
    if (dist <= maxAllowed && (!best || dist < best.dist)) best = { value: cand, dist };
  }
  return best ? { value: best.value, mode: 'FUZZY', reason: `${best.dist}글자 차이 자동 보정` } : null;
}

function getBigrams(str: string): Set<string> {
  const set = new Set<string>();
  for (let i = 0; i < str.length - 1; i++) set.add(str.slice(i, i + 2));
  return set;
}

export function calcCategorySimilarity(source: string, candidate: string): { score: number; reason: string } {
  const na = normalizeForSemantic(source);
  const nb = normalizeForSemantic(candidate);
  if (!na || !nb) return { score: 0, reason: '' };
  if (na === nb) return { score: 99, reason: '특수문자·공백 차이' };

  const maxLen = Math.max(na.length, nb.length);
  const dist = editDistance(na, nb);
  const editSim = Math.max(0, 1 - dist / maxLen);

  const bgA = getBigrams(na);
  const bgB = getBigrams(nb);
  let overlap = 0;
  bgA.forEach((g) => { if (bgB.has(g)) overlap++; });
  const bigramSim = bgA.size + bgB.size > 0 ? (2 * overlap) / (bgA.size + bgB.size) : 0;

  const tokensA = String(source).split(/[/,()·ㆍ•\s\-_]+/).map(normalizeForSemantic).filter((t) => t.length >= 2);
  const matchedTokens = tokensA.filter((tk) => nb.includes(tk));
  const tokenRatio = tokensA.length > 0 ? matchedTokens.length / tokensA.length : 0;
  const containsBonus = (na.length >= 2 && nb.includes(na)) || (nb.length >= 2 && na.includes(nb)) ? 0.25 : 0;

  let conceptBonus = 0;
  let matchedConcept = '';
  for (const group of DOMAIN_CONCEPTS) {
    const commonKw = group.find((kw) => na.includes(kw) && nb.includes(kw));
    if (commonKw) {
      conceptBonus = Math.min(0.42, conceptBonus + 0.28);
      if (!matchedConcept) matchedConcept = commonKw;
    } else {
      const hitA = group.find((kw) => na.includes(kw));
      const hitB = group.find((kw) => nb.includes(kw));
      if (hitA && hitB) {
        conceptBonus = Math.min(0.42, conceptBonus + 0.18);
        if (!matchedConcept) matchedConcept = `${hitA}↔${hitB}`;
      }
    }
  }

  const pct = Math.round(
    Math.min(0.98, bigramSim * 0.35 + editSim * 0.2 + tokenRatio * 0.25 + containsBonus + conceptBonus) * 100
  );
  let reason = `유사도 ${pct}%`;
  if (containsBonus > 0) reason = `명칭 포함 (유사도 ${pct}%)`;
  else if (matchedTokens.length > 0) reason = `'${matchedTokens[0]}' 일치 (유사도 ${pct}%)`;
  else if (matchedConcept) reason = `관련 항목 '${matchedConcept}' (유사도 ${pct}%)`;
  else if (dist <= 3) reason = `근접 철자 (유사도 ${pct}%)`;
  return { score: pct, reason };
}

export function recommendBestExternalCat(
  catA: string,
  presetTargetB: string,
  catsB: string[],
  claimedBNorms: Set<string> = new Set()
): { recommendedB: string; score: number; reason: string } {
  if (!catsB.length) return { recommendedB: '', score: 0, reason: '' };
  let bestCat = '';
  let bestEffective = -1;
  let bestScore = 0;
  let bestReason = '';

  for (const cB of catsB) {
    const simA = calcCategorySimilarity(catA, cB);
    const simP = presetTargetB ? calcCategorySimilarity(presetTargetB, cB) : { score: 0, reason: '' };
    const picked = simP.score > simA.score ? simP : simA;
    const isUnclaimed = !claimedBNorms.has(normCatStrict(cB));
    const effective = picked.score + (isUnclaimed ? 8 : 0);
    if (effective > bestEffective) {
      bestEffective = effective;
      bestCat = cB;
      bestScore = picked.score;
      bestReason = picked.score >= 25
        ? picked.reason
        : (isUnclaimed ? `미배정 외부 항목 (유사도 ${picked.score}%)` : `최근접 후보 (유사도 ${picked.score}%)`);
    }
  }
  return { recommendedB: bestCat, score: bestScore, reason: bestReason };
}

export function getNoExternalNormSet(presetName: string): Set<string> {
  const list = presetName.includes('RCMS')
    ? RCMS_NO_EXTERNAL_CATS
    : presetName.includes('이지바로')
      ? EZBARO_NO_EXTERNAL_CATS
      : [];
  return new Set(list.map(normCatStrict).filter(Boolean));
}

export function isNoExternalCat(presetName: string, catA: string): boolean {
  const noExtSet = getNoExternalNormSet(presetName);
  const normA = normCatStrict(catA);
  if (!normA || !noExtSet.size) return false;
  if (noExtSet.has(normA)) return true;
  for (const k of noExtSet) {
    if (Math.min(normA.length, k.length) >= 5 && editDistance(normA, k) <= 1) return true;
  }
  return false;
}

export function sanitizePreset(raw: unknown, name: string): Preset {
  const def = DEFAULT_PRESETS[name] || DEFAULT_PRESETS['이지바로'];
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<Preset>;
  return {
    savedAt: String(p.savedAt || ''),
    colNamesA: { ...def.colNamesA, ...(p.colNamesA || {}) },
    colNamesB: { ...def.colNamesB, ...(p.colNamesB || {}) },
    catMap: { ...(p.catMap || {}) },
    excludedCatsA: Array.isArray(p.excludedCatsA) ? [...p.excludedCatsA] : [],
    options: { ...def.options, ...(p.options || {}) }
  };
}

function upgradeLegacyPresetMap(
  catMap: Record<string, string>,
  standardMap: Record<string, string>,
  oldDefaults: Record<string, string[]>
): void {
  Object.keys(standardMap).forEach((k) => {
    if (!(k in catMap)) { catMap[k] = standardMap[k]; return; }
    const olds = oldDefaults[k];
    if (olds && olds.includes(catMap[k])) catMap[k] = standardMap[k];
  });
}

export function loadPresets(state: AppState): void {
  let loaded: Record<string, unknown> | null = null;
  try {
    const raw = localStorage.getItem(STORAGE_PRESETS_KEY);
    if (raw) loaded = JSON.parse(raw) as Record<string, unknown>;
  } catch { loaded = null; }

  const presets: Record<string, Preset> = {};
  Object.keys(DEFAULT_PRESETS).forEach((k) => { presets[k] = sanitizePreset(DEFAULT_PRESETS[k], k); });
  if (loaded && typeof loaded === 'object') {
    Object.keys(loaded).forEach((k) => { presets[k] = sanitizePreset(loaded![k], k); });
  }
  if (presets['이지바로']) {
    const ez = presets['이지바로'];
    if (!ez.colNamesB.cat || ez.colNamesB.cat === '세목' || ez.colNamesB.cat === '세부항목') ez.colNamesB.cat = '사용용도';
    upgradeLegacyPresetMap(ez.catMap, EZBARO_CAT_MAP, OLD_EZBARO_DEFAULTS);
  }
  if (presets['RCMS']) {
    const rc = presets['RCMS'];
    if (!rc.colNamesB.cat || rc.colNamesB.cat === '사용용도') rc.colNamesB.cat = '세부항목';
    if (!rc.colNamesB.restore) rc.colNamesB.restore = '복원공급금액';
    upgradeLegacyPresetMap(rc.catMap, RCMS_CAT_MAP, OLD_RCMS_DEFAULTS);
  }
  state.presets = presets;
  if (!state.presets[state.currentPreset]) state.currentPreset = Object.keys(state.presets)[0] || '이지바로';
}

export function savePresetsToStorage(state: AppState): void {
  try { localStorage.setItem(STORAGE_PRESETS_KEY, JSON.stringify(state.presets)); } catch { /* ignore */ }
}

export function hasCustomPresetData(state: AppState): boolean {
  const names = Object.keys(state.presets);
  const defNames = Object.keys(DEFAULT_PRESETS);
  if (names.length !== defNames.length) return true;
  return names.some((k) => {
    if (!DEFAULT_PRESETS[k]) return true;
    const cur = state.presets[k];
    const def = sanitizePreset(DEFAULT_PRESETS[k], k);
    return JSON.stringify({ cA: cur.colNamesA, cB: cur.colNamesB, m: cur.catMap, ex: cur.excludedCatsA, o: cur.options }) !==
      JSON.stringify({ cA: def.colNamesA, cB: def.colNamesB, m: def.catMap, ex: def.excludedCatsA, o: def.options });
  });
}

export function autoDetectPresetFromHeadersB(state: AppState): void {
  const keysB = state.headersB.map((h) => h.name);
  if (keysB.some((k) => k.includes('사용용도') || k.includes('연구비사용금액'))) {
    if (state.presets['이지바로']) state.currentPreset = '이지바로';
  } else if (keysB.some((k) => k.includes('세부항목') || k.includes('복원공급금액'))) {
    if (state.presets['RCMS']) state.currentPreset = 'RCMS';
  }
}

export function resolveHeaderKey(headers: HeaderDef[], savedName: string, hints: string[], isAmtCol = false): string {
  if (!headers.length) return '';
  if (savedName) {
    const exactKey = headers.find((h) => h.key === savedName);
    if (exactKey) return exactKey.key;
    const exactName = headers.find((h) => h.name === savedName);
    if (exactName) return exactName.key;
  }
  for (const hint of hints) {
    const exact = headers.find((h) => h.name === hint);
    if (exact) return exact.key;
  }
  if (isAmtCol) {
    for (const hint of hints) {
      const sumMatch = headers.find((h) => h.name.includes(hint) && /\((합계|계)\)$/.test(h.name));
      if (sumMatch) return sumMatch.key;
    }
    for (const hint of hints) {
      const nonSub = headers.find((h) => h.name.includes(hint) && !/\((공급가액|부가세)\)$/.test(h.name));
      if (nonSub) return nonSub.key;
    }
  }
  for (const hint of hints) {
    const part = headers.find((h) => h.name.includes(hint));
    if (part) return part.key;
  }
  return headers[0].key;
}

export function resolveCategoryMapping(
  catA: string,
  presetName: string,
  presetCatMap: Record<string, string>,
  catsB: string[]
): CatResolveResult {
  const keyMatch = matchByNormOrTypo(catA, Object.keys(presetCatMap));
  if (keyMatch) {
    const presetTarget = String(presetCatMap[keyMatch.value] || '').trim();
    if (!presetTarget) return { mappedB: '', mode: 'NO_EXTERNAL', reason: '외부 미연계 항목(공란)' };
    if (!catsB.length) return { mappedB: presetTarget, mode: keyMatch.mode, reason: keyMatch.reason };
    const extHit = matchByNormOrTypo(presetTarget, catsB);
    if (extHit) return { mappedB: extHit.value, mode: extHit.mode, reason: extHit.reason };
    return { mappedB: presetTarget, mode: 'UNMAPPED', reason: '프리셋 외부 항목 0건(확인 필요)' };
  }
  if (isNoExternalCat(presetName, catA)) return { mappedB: '', mode: 'NO_EXTERNAL', reason: '외부 미연계 항목(공란)' };
  const directHit = matchByNormOrTypo(catA, catsB);
  if (directHit) return { mappedB: directHit.value, mode: directHit.mode, reason: directHit.reason };
  return { mappedB: '', mode: 'UNMAPPED', reason: '미연결(유사 항목 확인 필요)' };
}

export function buildCategoryMappingFromFiles(
  state: AppState,
  cols: ActiveColKeys,
  preserveSelection = true
): { autoFixedCount: number } {
  const p = state.presets[state.currentPreset] || DEFAULT_PRESETS['이지바로'];
  const prevMap = state.activeCatMap || {};

  const setA = new Set<string>();
  state.filesA.forEach((f) => f.rows.forEach((r) => {
    const c = String(r[cols.A.cat] == null ? '' : r[cols.A.cat]).trim();
    if (c && !isSummaryRow(c, r[cols.A.date], r[cols.A.desc])) setA.add(c);
  }));
  const setB = new Set<string>();
  state.filesB.forEach((f) => f.rows.forEach((r) => {
    const c = String(r[cols.B.cat] == null ? '' : r[cols.B.cat]).trim();
    if (c && !isSummaryRow(c, r[cols.B.date], r[cols.B.desc])) setB.add(c);
  }));

  state.catsA = Array.from(setA).sort(compareCatA);
  state.catsB = Array.from(setB).sort((a, b) => a.localeCompare(b, 'ko'));

  const nextMap: Record<string, string> = {};
  let autoFixedCount = 0;
  state.catsA.forEach((cA) => {
    if (preserveSelection && cA in prevMap) {
      const prevVal = prevMap[cA];
      if (prevVal) {
        const hit = matchByNormOrTypo(prevVal, state.catsB);
        nextMap[cA] = hit ? hit.value : prevVal;
      } else {
        nextMap[cA] = '';
      }
      return;
    }
    const resolved = resolveCategoryMapping(cA, state.currentPreset, p.catMap, state.catsB);
    nextMap[cA] = resolved.mappedB;
    if (resolved.mode === 'NORM' || resolved.mode === 'FUZZY') autoFixedCount++;
  });
  state.activeCatMap = nextMap;
  if (!preserveSelection) state.excludedCatsA = new Set(p.excludedCatsA || []);
  return { autoFixedCount };
}

export function getUnmappedSuggestions(state: AppState): UnmappedSuggestion[] {
  const catsBNorms = new Set(state.catsB.map(normCatStrict).filter(Boolean));
  const claimedBNorms = new Set<string>();
  state.catsA.forEach((cA) => {
    if (state.excludedCatsA.has(cA)) return;
    const n = normCatStrict(state.activeCatMap[cA] || '');
    if (n && catsBNorms.has(n)) claimedBNorms.add(n);
  });
  const hasUnclaimedB = Array.from(catsBNorms).some((n) => !claimedBNorms.has(n));
  const p = state.presets[state.currentPreset] || DEFAULT_PRESETS['이지바로'];
  const results: UnmappedSuggestion[] = [];

  for (const cA of state.catsA) {
    if (state.excludedCatsA.has(cA)) continue;
    const currentMappedB = state.activeCatMap[cA] || '';
    if (!currentMappedB && isNoExternalCat(state.currentPreset, cA)) continue;
    const isMissing = !currentMappedB;
    const isMismatch = Boolean(currentMappedB && hasUnclaimedB && !catsBNorms.has(normCatStrict(currentMappedB)));
    if (!isMissing && !isMismatch) continue;

    const rec = recommendBestExternalCat(cA, p.catMap[cA] || currentMappedB, state.catsB, claimedBNorms);
    results.push({ catA: cA, currentMappedB, recommendedB: rec.recommendedB, score: rec.score, reason: rec.reason, isMismatch });
  }
  return results;
}

export function parseImportedPresetsFile(fileName: string, text: string): Record<string, Preset> {
  let imported: Record<string, unknown> | null = null;
  if (fileName.toLowerCase().endsWith('.json')) {
    const parsed = JSON.parse(text) as { presets?: Record<string, unknown> } & Record<string, unknown>;
    imported = (parsed.presets && typeof parsed.presets === 'object' ? parsed.presets : parsed) as Record<string, unknown>;
  } else {
    const embRe = new RegExp('<script[^>]*id=["\']embeddedPresets["\'][^>]*>([\\s\\S]*?)<' + '/script>', 'i');
    const embMatch = text.match(embRe);
    if (embMatch && embMatch[1].trim() && embMatch[1].trim() !== '{}') {
      imported = JSON.parse(embMatch[1].trim()) as Record<string, unknown>;
    }
  }
  if (!imported || typeof imported !== 'object' || !Object.keys(imported).length) {
    throw new Error('유효한 프리셋 데이터를 찾을 수 없습니다.');
  }
  const sanitized: Record<string, Preset> = {};
  Object.keys(imported).forEach((k) => { sanitized[k] = sanitizePreset(imported![k], k); });
  return sanitized;
}
