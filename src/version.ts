export const APP_VERSION = '261221.1';
export const PAGE_URL = 'https://gslee-crypto.github.io/research-check-version/';
export const VERSION_JSON_URL = './version.json';

export const STORAGE_PRESETS_KEY = 'rc_presets_v5';
export const STORAGE_WORK_KEY = 'rc_work_temp_v5';
export const STORAGE_WORK_CLOSED_AT_KEY = 'rc_work_closed_at_v5';
export const STORAGE_ACTIVE_TABS_KEY = 'rc_active_tabs_v5';

/** 모든 앱 탭이 닫힌 뒤 임시 작업 기록이 자동 만료되는 시간 (3분) */
export const WORK_TTL_MS = 3 * 60 * 1000;

export const RELEASE_NOTES: string[] = [
  '아키텍처 전면 개편(Phase 1): Vite + TypeScript + Tailwind CSS 정적 컴파일 + Vitest 자동 테스트 기반 전환',
  '보안 강화: 제3자 외부 CDN 0개(자체 번들링), CSP 외부 데이터 전송 봉쇄, 모든 탭 닫힘 3분 후 임시 기록 자동 파기',
  '표준 49종 프리셋 최신화 및 스마트 유사도 매칭(특수문자·공백·1~2글자 보정 + 최유사 외부 항목 추천 확인)',
  '실무 편의·안정성 보강: 결의번호 개별 복사, 3단계 차감 대변 카드, 차액 요약 복사, 적용 검색어 배지, 스냅샷 컨텍스트 복원'
];
