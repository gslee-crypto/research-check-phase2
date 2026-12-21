import type { AppState, WorkSnapshot, WorkSnapshotMeta } from '../types';
import {
  STORAGE_ACTIVE_TABS_KEY,
  STORAGE_WORK_CLOSED_AT_KEY,
  STORAGE_WORK_KEY,
  WORK_TTL_MS
} from '../version';

export const state: AppState = {
  presets: {},
  currentPreset: '이지바로',
  filesA: [],
  filesB: [],
  headersA: [],
  headersB: [],
  catsA: [],
  catsB: [],
  activeCatMap: {},
  excludedCatsA: new Set<string>(),
  result: null,
  activeTab: 'CHECK',
  filterCat: 'ALL',
  filterType: 'ALL',
  filterMatchStage: 'ALL',
  filterZeroMode: 'ALL',
  searchQuery: '',
  catMapQuery: '',
  diffCatsOnly: false,
  uncheckedCatsOnly: false,
  matchDetailKey: '',
  settingsDirty: false,
  sortCol: '',
  sortDir: 'asc',
  reviews: {},
  manualPairs: [],
  approvedCross: [],
  undoneKeys: [],
  manualMatchCtx: null,
  lookupCtx: null,
  pendingRunAfterUnmapped: false,
  confirmPrimaryCb: null,
  confirmSecondaryCb: null
};

const TAB_ID = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const TAB_STALE_MS = 35_000;
let heartbeatTimer: number | null = null;

export const isCatIncluded = (cA: string): boolean => !state.excludedCatsA.has(cA);

export function isChecked(key: string): boolean {
  const r = state.reviews[key];
  return Boolean(r && typeof r === 'object' ? r.checked : r);
}

export function getMemo(key: string): string {
  const r = state.reviews[key];
  return r && typeof r === 'object' && r.memo ? String(r.memo) : '';
}

function readActiveTabs(storage: Storage, nowMs: number): Record<string, number> {
  try {
    const raw = storage.getItem(STORAGE_ACTIVE_TABS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    const clean: Record<string, number> = {};
    Object.keys(parsed).forEach((k) => {
      if (typeof parsed[k] === 'number' && nowMs - parsed[k] <= TAB_STALE_MS) clean[k] = parsed[k];
    });
    return clean;
  } catch {
    return {};
  }
}

function writeActiveTabs(storage: Storage, map: Record<string, number>): void {
  try {
    if (Object.keys(map).length) storage.setItem(STORAGE_ACTIVE_TABS_KEY, JSON.stringify(map));
    else storage.removeItem(STORAGE_ACTIVE_TABS_KEY);
  } catch { /* ignore */ }
}

/** 마지막 탭이 닫힌 지 3분(WORK_TTL_MS)이 지났으면 임시 작업 기록을 즉시 완전 파기 */
export function checkAndPurgeExpiredWork(storage: Storage, nowMs = Date.now()): boolean {
  try {
    const active = readActiveTabs(storage, nowMs);
    delete active[TAB_ID];
    const hasOtherActiveTab = Object.keys(active).length > 0;
    const closedRaw = storage.getItem(STORAGE_WORK_CLOSED_AT_KEY);
    const closedAt = closedRaw ? parseInt(closedRaw, 10) : 0;
    const hadWork = Boolean(storage.getItem(STORAGE_WORK_KEY));

    if (!hasOtherActiveTab && closedAt > 0 && nowMs - closedAt >= WORK_TTL_MS) {
      storage.removeItem(STORAGE_WORK_KEY);
      storage.removeItem(STORAGE_WORK_CLOSED_AT_KEY);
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
  const active = readActiveTabs(localStorage, now);
  active[TAB_ID] = now;
  writeActiveTabs(localStorage, active);

  if (heartbeatTimer !== null) window.clearInterval(heartbeatTimer);
  heartbeatTimer = window.setInterval(() => {
    const t = Date.now();
    const m = readActiveTabs(localStorage, t);
    m[TAB_ID] = t;
    writeActiveTabs(localStorage, m);
  }, 15_000);

  if (!expired) loadWorkTemp();
  return { expired };
}

export function markTabClosing(): void {
  try {
    const now = Date.now();
    const active = readActiveTabs(localStorage, now);
    delete active[TAB_ID];
    writeActiveTabs(localStorage, active);
    if (Object.keys(active).length === 0) {
      localStorage.setItem(STORAGE_WORK_CLOSED_AT_KEY, String(now));
    }
  } catch { /* ignore */ }
}

export function saveWorkTemp(): void {
  try {
    localStorage.setItem(STORAGE_WORK_KEY, JSON.stringify({
      reviews: state.reviews,
      manualPairs: state.manualPairs,
      approvedCross: state.approvedCross,
      undoneKeys: state.undoneKeys
    }));
  } catch { /* ignore */ }
}

export function loadWorkTemp(): void {
  try {
    const raw = localStorage.getItem(STORAGE_WORK_KEY);
    if (!raw) return;
    const data = JSON.parse(raw) as Partial<WorkSnapshot>;
    if (data && typeof data === 'object') {
      state.reviews = data.reviews && typeof data.reviews === 'object' ? data.reviews : {};
      state.manualPairs = Array.isArray(data.manualPairs) ? data.manualPairs : [];
      state.approvedCross = Array.isArray(data.approvedCross) ? data.approvedCross : [];
      state.undoneKeys = Array.isArray(data.undoneKeys) ? data.undoneKeys : [];
    }
  } catch { /* ignore */ }
}

export function clearWorkRecords(): void {
  state.reviews = {};
  state.manualPairs = [];
  state.approvedCross = [];
  state.undoneKeys = [];
  try { localStorage.removeItem(STORAGE_WORK_KEY); } catch { /* ignore */ }
}

export function buildWorkSnapshot(meta: WorkSnapshotMeta): WorkSnapshot {
  return {
    type: 'rc_work_snapshot',
    savedAt: new Date().toISOString(),
    meta,
    reviews: state.reviews,
    manualPairs: state.manualPairs,
    approvedCross: state.approvedCross,
    undoneKeys: state.undoneKeys
  };
}

export function applyWorkSnapshot(data: unknown): WorkSnapshotMeta | null {
  const d = data as Partial<WorkSnapshot>;
  if (!d || d.type !== 'rc_work_snapshot') throw new Error('과제 검토 기록(.json) 파일이 아닙니다.');
  state.reviews = d.reviews && typeof d.reviews === 'object' ? d.reviews : {};
  state.manualPairs = Array.isArray(d.manualPairs) ? d.manualPairs : [];
  state.approvedCross = Array.isArray(d.approvedCross) ? d.approvedCross : [];
  state.undoneKeys = Array.isArray(d.undoneKeys) ? d.undoneKeys : [];
  saveWorkTemp();
  return d.meta && typeof d.meta === 'object' ? d.meta : null;
}
