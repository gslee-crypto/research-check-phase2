export interface HeaderDef { idx: number; name: string; key: string; label: string; }
export interface RawRow { __rowNum: number; [key: string]: unknown; }
export interface UploadedFile { name: string; headers: HeaderDef[]; rows: RawRow[]; headerRowIdx: number; }

export interface ColNamesA { date: string; cat: string; desc: string; debit: string; credit: string; voucher: string; }
export interface ColNamesB { date: string; regDate: string; cat: string; desc: string; amt: string; status: string; restore: string; }
export interface MatchOptions { prefixLen: number; refundDays: number; looseDesc: boolean; enableSubset: boolean; }
export interface Preset { savedAt: string; colNamesA: ColNamesA; colNamesB: ColNamesB; catMap: Record<string, string>; excludedCatsA: string[]; options: MatchOptions; }
export interface ActiveColKeys { A: ColNamesA; B: ColNamesB; }

export interface InternalItem { key: string; date: string; catA: string; catB: string; catNorm: string; desc: string; voucher: string; amt: number; matched: boolean; _searchHay?: string; }
export interface ExternalItem { key: string; date: string; regDate: string; catB: string; catNorm: string; desc: string; amt: number; status: string; restoreAmt: number; isExcluded: boolean; matched: boolean; _searchHay?: string; }

export type DiagnosticCode =
  | 'ITEMIZED_BUNDLE'
  | 'VAT_10'
  | 'MINOR_DIFF'
  | 'CANCELLED_EXT'
  | 'REFUND_NEAR'
  | 'PERIOD_OR_FAR';

export interface DiagnosticHint {
  code: DiagnosticCode;
  label: string;
  detail: string;
  memoText: string;
  actionType: 'MANUAL_MATCH' | 'LOOKUP_EXT' | 'LOOKUP_INT';
  baseCheckKey?: string;
  preselectKeys?: string[];
}

export type ConfidenceLevel = 'HIGH' | 'MEDIUM' | 'REVIEW';

export interface MatchConfidence {
  score: number;
  level: ConfidenceLevel;
  reason: string;
}

export type StageCode = 'MANUAL' | 'APPROVED' | 'STAGE0' | 'STAGE1' | 'STAGE2' | 'STAGE3' | 'STAGE4';
export interface MatchedItem {
  key: string; manualIdx?: number; isReturnManual?: boolean; stage: string; stageCode: StageCode;
  isInternalOffset: boolean; isCross?: boolean; date: string; dateB: string; regDateB: string;
  catA: string; catsA?: string[]; catB: string; groupKey: string; voucher: string;
  descA: string; descATitle?: string; descB: string; descBTitle?: string;
  amt: number; amtB: number; restoreAmtB: number;
  keyA: string; keyB: string; keyC?: string; keysA?: string[]; keysB?: string[];
  confidence?: MatchConfidence;
  duplicateCount?: number;
  _searchHay?: string;
}

export type CheckItemType = 'ONLY_A' | 'ONLY_B' | 'CAT_MISMATCH' | 'CREDIT_A' | 'RETURN_B';
export interface CheckItem {
  key: string; type: CheckItemType; date: string; dateB: string; regDateB: string;
  catA: string; catB: string; groupKey: string; voucher: string;
  desc: string; descB: string; amt: number; restoreAmt: number; keyA: string; keyB: string;
  diagnostics?: DiagnosticHint[];
  duplicateCount?: number;
  _searchHay?: string;
}

export interface SummaryRow { catA: string; debit: number; credit: number; netA: number; isExternalOnly: boolean; }
export interface SummaryGroup { key: string; extNorm: string; extCat: string; rows: SummaryRow[]; netA: number; extAmt: number; diff: number; crossCount: number; }
export interface CompareTotals { debitA: number; creditA: number; netA: number; extB: number; diff: number; validExtCount: number; returnExtCount: number; zeroExtCount: number; restoreExtCount: number; }
export interface CompareResult {
  debitsA: InternalItem[]; creditsA: InternalItem[]; listB: ExternalItem[]; returnsB: ExternalItem[];
  zeroListB: ExternalItem[]; matchedList: MatchedItem[]; checkList: CheckItem[];
  summaryGroups: SummaryGroup[]; sameAmtCountMap: Map<number, number>; totals: CompareTotals;
}

export interface ReviewEntry { checked: boolean; memo: string; }
export interface ManualPair { keysA?: string[]; keysB?: string[]; keyA: string; keyB: string; kind?: 'RETURN'; }
export interface ApprovedCrossPair { keyA: string; keyB: string; }
export interface WorkSnapshotMeta { preset: string; dateFrom: string; dateTo: string; excludedCatsA: string[]; }
export interface WorkSnapshot {
  type: 'rc_work_snapshot'; savedAt: string; meta?: WorkSnapshotMeta;
  reviews: Record<string, ReviewEntry | boolean>; manualPairs: ManualPair[];
  approvedCross: ApprovedCrossPair[]; undoneKeys: string[];
}

export type ActiveTab = 'CHECK' | 'MATCH' | 'ZERO';
export type LookupMode = 'EXT' | 'INT' | 'SAME';

export interface ManualMatchContext {
  item: CheckItem; wantB: boolean; linkedNorms: Set<string>; catFilter: string;
  linkedOnly: boolean; days30: boolean; searchQuery: string;
  sortCol: string; sortDir: 'asc' | 'desc'; selectedKeys: Set<string>;
  recommendedKeys?: Set<string>;
}
export interface LookupContext {
  item: CheckItem; mode: LookupMode; days30: boolean; catFilter: string;
  linkedOnly: boolean; unmatchedOnly: boolean; searchQuery: string;
  sortCol: string; sortDir: 'asc' | 'desc'; linkedNorms: Set<string>;
}

export interface AppState {
  presets: Record<string, Preset>; currentPreset: string;
  filesA: UploadedFile[]; filesB: UploadedFile[];
  headersA: HeaderDef[]; headersB: HeaderDef[];
  catsA: string[]; catsB: string[];
  activeCatMap: Record<string, string>; excludedCatsA: Set<string>;
  result: CompareResult | null; activeTab: ActiveTab;
  filterCat: string; filterType: string; filterMatchStage: string; filterZeroMode: string;
  searchQuery: string; catMapQuery: string;
  diffCatsOnly: boolean; uncheckedCatsOnly: boolean; matchDetailKey: string; settingsDirty: boolean;
  sortCol: string; sortDir: 'asc' | 'desc';
  reviews: Record<string, ReviewEntry | boolean>; manualPairs: ManualPair[];
  approvedCross: ApprovedCrossPair[]; undoneKeys: string[];
  manualMatchCtx: ManualMatchContext | null; lookupCtx: LookupContext | null;
  pendingRunAfterUnmapped: boolean;
  confirmPrimaryCb: (() => void) | null; confirmSecondaryCb: (() => void) | null;
}
