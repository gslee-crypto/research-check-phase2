export const APP_VERSION = '261221.3';
export const PAGE_URL = 'https://gslee-crypto.github.io/research-check-version/';
export const VERSION_JSON_URL = './version.json';
export const STANDALONE_FILENAME = '연구비_집행내역_점검_단독실행.html';

export const STORAGE_PRESETS_KEY = 'rc_presets_v5';
export const STORAGE_WORK_KEY = 'rc_work_temp_v5';
export const STORAGE_WORK_CLOSED_AT_KEY = 'rc_work_closed_at_v5';
export const STORAGE_ACTIVE_TABS_KEY = 'rc_active_tabs_v5';

/** 모든 앱 탭이 닫힌 뒤 임시 작업 기록이 자동 만료되는 시간 (3분) */
export const WORK_TTL_MS = 3 * 60 * 1000;

export const RELEASE_NOTES: string[] = [
  '전면 리팩토링 및 고속화: O(1) 비교 인덱스·단일 패스 필터 집계·점진적 청크 렌더링 도입으로 대용량 탐색·탭 전환 속도 대폭 향상',
  '숨은 충돌 7건 해소: 3단계 차감 해제 시 대변(keyC) 추적, REFUND_NEAR 내부 대변 조회·강조 연동, 0건 필터 자동 복원, 품목 합산 풀 확대',
  'UI·시인성 정돈: 빠른 필터 3그룹 구분선, 노트북 8열 폭 최적화, ✎ 메모 레이블 명확화, 검색어 Enter 대기 표시, KPI 카드 원클릭 필터 연동',
  '사용자 관점 사용설명서 전면 개편: 3탭(처음 3분 시작 · Phase 2 추론/단축키 · 자동대조/보안/FAQ) 인터랙티브 가이드로 업그레이드'
];
