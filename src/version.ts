export const APP_VERSION = '261221.2';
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
  'Phase 2 지능화(P2-1·P2-2): 미매칭 원인 6종 자동 추론 배지 및 원클릭 조치 (사무용품비 등 품목별 N:1 합산·부가세 10%·소액/환율·외부취소·반납·기간경계)',
  'Phase 2 정확도(P2-3·P2-4): 동일 금액 경합 구간 전역 최적 매칭 적용 및 일치 내역 확신도(%)·재확인 권장 필터 추가',
  'Phase 2 사전점검(P2-6): 동일 일자·비목·금액·적요 이중 기표(중복 결제) 의심 경고 배지 추가',
  '공유 배포 해결: 고정 웹 링크(github.io)와 함께 100% 오프라인 단독 실행 HTML 파일 원클릭 다운로드 지원'
];
