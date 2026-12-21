import { describe, it, expect } from 'vitest';
import { EZBARO_CAT_MAP } from '../src/presets/ezbaro';
import { RCMS_CAT_MAP } from '../src/presets/rcms';
import {
  isNoExternalCat,
  matchByNormOrTypo,
  recommendBestExternalCat,
  resolveCategoryMapping
} from '../src/presets/presetManager';

describe('표준 49종 프리셋 & 스마트 유사도 매칭 검증', () => {
  it('이지바로·RCMS 표준 49종 핵심 매핑 및 상호 격리 검증', () => {
    expect(EZBARO_CAT_MAP['내부 인건비(정)']).toBe('내부인건비');
    expect(EZBARO_CAT_MAP['연구수당']).toBe('연구책임자 및 참여연구원의 보상금•장려금');
    expect(EZBARO_CAT_MAP['국내 공동 연구비']).toBe('');
    expect(RCMS_CAT_MAP['내부 인건비(정)']).toBe('인건비');
    expect(RCMS_CAT_MAP['전문가활용비']).toBe('외부 전문기술 활용비');
    expect(RCMS_CAT_MAP['해외연구자 유치지원비']).toBe('');
  });

  it('공란(외부 미연계) 항목은 불필요한 미연결 경고를 발생시키지 않는다', () => {
    expect(isNoExternalCat('이지바로', '국내 공동 연구비')).toBe(true);
    expect(isNoExternalCat('RCMS', '위탁연구개발비')).toBe(true);
    const res = resolveCategoryMapping('국내 공동 연구비', '이지바로', EZBARO_CAT_MAP, ['내부인건비', '회의비']);
    expect(res.mode).toBe('NO_EXTERNAL');
    expect(res.mappedB).toBe('');
  });

  it('특수문자·공백 차이 및 안전 범위 내 1~2글자 차이를 자동 보정한다', () => {
    const normHit = matchByNormOrTypo('연구시설장비임차비', ['연구시설 · 장비임차비', '회의비']);
    expect(normHit?.mode).toBe('NORM');
    expect(normHit?.value).toBe('연구시설 · 장비임차비');

    const typoHit = matchByNormOrTypo('네트워크/데이터베이스 이용료', ['네크워크/데이터베이스 이용료', '회의비']);
    expect(typoHit?.mode).toBe('FUZZY');
    expect(typoHit?.value).toBe('네크워크/데이터베이스 이용료');
  });

  it('자동 보정으로 안 맞는 항목은 가장 유사한 외부 항목 1순위를 추천한다', () => {
    const rec = recommendBestExternalCat(
      '특수연구장비 유지관리수수료',
      '',
      ['회의비', '시설장비임차/운영비', '국내외출장비']
    );
    expect(rec.recommendedB).toBe('시설장비임차/운영비');
    expect(rec.score).toBeGreaterThan(0);
  });
});
