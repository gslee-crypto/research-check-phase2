import type {
  ActiveTab,
  AppState,
  ManualPair,
  ManualPairKind,
  ReviewEntry,
  WorkSnapshot,
  WorkSnapshotMeta
} from '../types';
import {
  STORAGE_ACTIVE_TABS_KEY,
  STORAGE_WORK_CLOSED_AT_KEY,
  STORAGE_WORK_KEY,
  WORK_TTL_MS
} from '../version';

let manualPairSeq = 0;

export function createManualPair(
  keysA: string[],
  keysB: string[],
  kind: ManualPairKind = 'NORMAL'
): ManualPair {
  return {
    id: `mp_${Date.now()}_${++manualPairSeq}`,
    keysA: Array.from(new Set(keysA.filter(Boolean))),
    keysB: Array.from(new Set(keysB.filter(Boolean))),
    kind
  };
}

/** 구버전 boolean 리뷰 포함 입구 정규화 */
export function normalizeReviews(raw: unknown): Record<string, ReviewEntry> {
  const out: Record<string, ReviewEntry> = {};
  if (!raw || typeof raw !== 'object') return out;
  Object.entries(raw as Record<string, unknown>).forEach(([k, v]) => {
    if (typeof v === 'boolean') {
      if (v) out[k] = { checked: true, memo: '' };
    } else if (v && typeof v === 'object') {
      const obj = v as { checked?: unknown; memo?: unknown };
      const checked = Boolean(obj.checked);
      const memo = obj.memo != null ? String(obj.memo) : '';
      if (checked || memo) out[k] = { checked, memo };
    }
  });
  return out;
}

/** 구버전 { keyA, keyB } 형식 포함 ManualPair 입구 정규화 */
export function normalizeManualPairs(raw: unknown): ManualPair[] {
  if (!Array.isArray(raw)) return [];
  const out: ManualPair[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const p = item as Partial<ManualPair> & { keyA?: string; keyB?: string };
    const keysA = Array.isArray(p.keysA) && p.keysA.length
      ? Array.from(new Set(p.keysA.map(String).filter(Boolean)))
      : (p.keyA ? [String(p.keyA)] : []);
    const keysB = Array.isArray(p.keysB) && p.keysB.length
      ? Array.from(new Set(p.keysB.map(String).filter(Boolean)))
      : (p.keyB ? [String(p.keyB)] : []);
    if (!keysA.length || !keysB.length) return;
    const kind: ManualPairKind = p.kind === 'RETURN' ? 'RETURN' : (p.kind === 'OFFSET' ? 'OFFSET' : 'NORMAL');
    out.push({
      id: typeof p.id === 'string' && p.id ? p.id : `mp_leg_${idx}_${++manualPairSeq}`,
      keysA,
      keysB,
      kind
    });
  });
  return out;
}

export const state: AppState = {
  presets: {},
  currentPreset: '이지바로',
  session: {
    filesA: [],
    filesB: [],
    headersA: [],
    headersB: [],
    catsA: [],
    catsB: [],
    activeCatMap: {},
    excludedCatsA: new Set<string>(),
    settingsDirty: false
  },
  work: {
    reviews: {},
    manualPairs: [],
    approvedCross: [],
    undoneKeys: []
  },
  view: {
    activeTab: 'CHECK',
    filterCat: 'ALL',
    tabFilter: { CHECK: 'ALL', MATCH: 'ALL', ZERO: 'ALL' },
    searchQuery: '',
    catMapQuery: '',
    diffCatsOnly: false,
    uncheckedCatsOnly: false,
    sortCol: '',
    sortDir: 'asc'
  },
  result: null
};

const TAB_ID = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const TAB_STALE_MS = 35_000;
let heartbeatTimer: number | null = null;

export const isCatIncluded = (cA: string): boolean => !state.session.excludedCatsA.has(cA);
export const isChecked = (key: string): boolean => Boolean(state.work.reviews[key]?.checked);
export const getMemo = (key: string): string => state.work.reviews[key]?.memo || '';

export function setReview(key: string, checked: boolean, memo: string): void {
  if (!checked && !memo) delete state.work.reviews[key];
  else state.work.reviews[key] = { checked, memo };
}

export function getTabFilter(tab: ActiveTab = state.view.activeTab): string {
  return state.view.tabFilter[tab] || 'ALL';
}

export function setTabFilter(tab: ActiveTab, val: string): void {
  state.view.tabFilter[tab] = val || 'ALL';
}

export function resetSessionAndView(): void {
  state.session = {
    filesA: [],
    filesB: [],
    headersA: [],
    headersB: [],
    catsA: [],
    catsB: [],
    activeCatMap: {},
    excludedCatsA: new Set<string>(),
    settingsDirty: false
  };
  state.view = {
    activeTab: 'CHECK',
    filterCat: 'ALL',
    tabFilter: { CHECK: 'ALL', MATCH: 'ALL', ZERO: 'ALL' },
    searchQuery: '',
    catMapQuery: '',
    diffCatsOnly: false,
    uncheckedCatsOnly: false,
    sortCol: '',
    sortDir: 'asc'
  };
  state.result = null;
}

function readTabsWithLastHeartbeat(storage: Storage, nowMs: number): { active: Record<string, number>; lastHeartbeat: number } {
  try {
    const raw = storage.getItem(STORAGE_ACTIVE_TABS_KEY);
    if (!raw) return { active: {}, lastHeartbeat: 0 };
    const parsed = JSON.parse(raw) as Record<string, number>;
    const active: Record<string, number> = {};
    let lastHeartbeat = 0;
    Object.keys(parsed).forEach((k) => {
      const ts = parsed[k];
      if (typeof ts !== 'number' || !Number.isFinite(ts)) return;
      if (ts > lastHeartbeat) lastHeartbeat = ts;
      if (nowMs - ts <= TAB_STALE_MS) active[k] = ts;
    });
    return { active, lastHeartbeat };
  } catch {
    return { active: {}, lastHeartbeat: 0 };
  }
}

function writeActiveTabs(storage: Storage, map: Record<string, number>): void {
  try {
    if (Object.keys(map).length) storage.setItem(STORAGE_ACTIVE_TABS_KEY, JSON.stringify(map));
    else storage.removeItem(STORAGE_ACTIVE_TABS_KEY);
  } catch { /* ignore */ }
}

/**
 * 마지막 탭이 닫힌 지 3분(WORK_TTL_MS)이 지났으면 임시 작업 기록을 즉시 완전 파기
 * - 정상 종료(closedAt)뿐만 아니라 강제 종료·크래시(pagehide 미발생) 시에도 마지막 하트비트(lastHeartbeat)로 만료 판정
 */
export function checkAndPurgeExpiredWork(storage: Storage, nowMs = Date.now()): boolean {
  try {
    const { active, lastHeartbeat } = readTabsWithLastHeartbeat(storage, nowMs);
    delete active[TAB_ID];
    const hasOtherActiveTab = Object.keys(active).length > 0;
    const closedRaw = storage.getItem(STORAGE_WORK_CLOSED_AT_KEY);
    const closedAt = closedRaw ? parseInt(closedRaw, 10) : 0;
    const lastSeenAt = closedAt > 0 ? closedAt : lastHeartbeat;
    const hadWork = Boolean(storage.getItem(STORAGE_WORK_KEY));

    if (!hasOtherActiveTab && lastSeenAt > 0 && nowMs - lastSeenAt >= WORK_TTL_MS) {
      storage.removeItem(STORAGE_WORK_KEY);
      storage.removeItem(STORAGE_WORK_CLOSED_AT_KEY);
      storage.removeItem(STORAGE_ACTIVE_TABS_KEY);
      return hadWork;
    }
    storage.removeItem(STORAGE_WORK_CLOSED_AT_KEY);
    return false;
  } catch {
    return false;
  }
}

export function initWorkSession(): { expired: boolean } {
  const now = Date.now();
  const expired = checkAndPurgeExpiredWork(localStorage, now);
  const { active } = readTabsWithLastHeartbeat(localStorage, now);
  active[TAB_ID] = now;
  writeActiveTabs(localStorage, active);

  if (heartbeatTimer !== null) window.clearInterval(heartbeatTimer);
  heartbeatTimer = window.setInterval(() => {
    const t = Date.now();
    const { active: cur } = readTabsWithLastHeartbeat(localStorage, t);
    cur[TAB_ID] = t;
    writeActiveTabs(localStorage, cur);
  }, 15_000);

  if (!expired) loadWorkTemp();
  return { expired };
}

export function markTabClosing(): void {
  try {
    const now = Date.now();
    const { active } = readTabsWithLastHeartbeat(localStorage, now);
    delete active[TAB_ID];
    writeActiveTabs(localStorage, active);
    if (Object.keys(active).length === 0) {
      localStorage.setItem(STORAGE_WORK_CLOSED_AT_KEY, String(now));
    }
  } catch { /* ignore */ }
}

export function saveWorkTemp(): void {
  try {
    localStorage.setItem(STORAGE_WORK_KEY, JSON.stringify(state.work));
  } catch { /* ignore */ }
}

export function loadWorkTemp(): void {
  try {
    const raw = localStorage.getItem(STORAGE_WORK_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as Partial<WorkSnapshot>;
    if (data && typeof data === 'object') {
      state.work.reviews = normalizeReviews(data.reviews);
      state.work.manualPairs = normalizeManualPairs(data.manualPairs);
      state.work.approvedCross = Array.isArray(data.approvedCross) ? data.approvedCross : [];
      state.work.undoneKeys = Array.isArray(data.undoneKeys) ? data.undoneKeys : [];
    }
  } catch { /* ignore */ }
}

export function clearWorkRecords(): void {
  state.work = { reviews: {}, manualPairs: [], approvedCross: [], undoneKeys: [] };
  try { localStorage.removeItem(STORAGE_WORK_KEY); } catch { /* ignore */ }
}

export function buildWorkSnapshot(meta: WorkSnapshotMeta): WorkSnapshot {
  return {
    type: 'rc_work_snapshot',
    savedAt: new Date().toISOString(),
    meta,
    reviews: state.work.reviews,
    manualPairs: state.work.manualPairs,
    approvedCross: state.work.approvedCross,
    undoneKeys: state.work.undoneKeys
  };
}

export function applyWorkSnapshot(data: unknown): WorkSnapshotMeta | null {
  const d = data as Partial<WorkSnapshot>;
  if (!d || d.type !== 'rc_work_snapshot') throw new Error('과제 검토 기록(.json) 파일이 아닙니다.');
  state.work.reviews = normalizeReviews(d.reviews);
  state.work.manualPairs = normalizeManualPairs(d.manualPairs);
  state.work.approvedCross = Array.isArray(d.approvedCross) ? d.approvedCross : [];
  state.work.undoneKeys = Array.isArray(d.undoneKeys) ? d.undoneKeys : [];
  saveWorkTemp();
  return d.meta && typeof d.meta === 'object' ? d.meta : null;
}
