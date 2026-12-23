export const APP_VERSION = '261223.1';
export const PAGE_URL = 'https://gslee-crypto.github.io/research-check-phase2/';
export const VERSION_JSON_URL = './version.json';
export const STANDALONE_FILENAME = '연구비_집행내역_점검_단독실행.html';

export const STORAGE_PRESETS_KEY = 'rc_presets_v5';
export const STORAGE_WORK_KEY = 'rc_work_temp_v5';
export const STORAGE_WORK_CLOSED_AT_KEY = 'rc_work_closed_at_v5';
export const STORAGE_ACTIVE_TABS_KEY = 'rc_active_tabs_v5';

/** 모든 앱 탭이 닫힌 뒤 임시 작업 기록이 자동 만료되는 시간 (3분) */
export const WORK_TTL_MS = 3 * 60 * 1000;

export const RELEASE_NOTES: string[] = [
  '용어·표기 전면 통일: 세세세목 → 종비용, 발의번호·결의일자·집행/등록일자·복원금액·외부 미연계·내부 대변·상세/외부 조회 등 화면·엑셀·사용설명서 표기 일관화',
  '수동 내부 상쇄 및 중복 탐지 고도화: 자동 내부 상쇄 비활성화 및 [내부 상쇄] 수동 선택 도입, 발의번호 구분·출장비 외 N명 허용 및 일치 내역 중복 오탐 억제',
  '파싱·렌더링 성능 개선: 멀티라인 따옴표 CSV 파서 도입, 금액 포맷 단일 캐시 및 상세 테이블 탭별 필터 캐시로 검색·칩 전환 고속화',
  '보안·배포 게이트 강화: 브라우저 비정상 종료 시 3분 자동 파기(TTL) 보완, 새 저장소(research-check-phase2) URL·CSP 통일 및 빌드 검증 강화'
];
