/** 표준 49종 세세세목 고정 정렬 순서 (No. 1 ~ 49) */
export const CAT_ORDER_GROUPS: readonly (readonly string[])[] = [
  ['내부 인건비(정)', '내부인건비(정)'],
  ['내부 인건비(계)', '내부인건비(계)'],
  ['외부인건비', '외부 인건비'],
  ['학생인건비', '학생 인건비'],
  ['연구지원인력인건비', '연구지원인력 인건비', '연구근접지원인력 인건비', '연구근접지원인력인건비'],
  ['연구시설장비 구입설치비', '연구시설장비 구입설치', '연구장비 구입/설치비'],
  ['연구시설장비 임차비', '연구장비 임차비'],
  ['연구시설장비 운영유지비', '연구시설장비 운영유지'],
  ['연구인프라 조성비', '연구인프라조성비'],
  ['연구재료 구입비', '연구시약 및 재료 구입비/용역'],
  ['연구개발과제 관리비'],
  ['연구재료 제작비', '시험제품/설비 제작비'],
  ['지식재산 창출 활동비'],
  ['기술도입비'],
  ['전문가활용비'],
  ['연구개발서비스 활용비', '연구개발서비스 활용비/용역'],
  ['회의비', '세미나개최비', '식대/다과비'],
  ['국내출장비'],
  ['국외출장비'],
  ['연구용 소프트웨어 활용비', '연구용 소프트웨어 활용', '연구용 소프트웨어 구입/활용비'],
  ['네크워크/데이터베이스 이용료', '네트워크/데이터베이스 이용료', '네크워크/데이터베이스', '네트워크/데이터베이스'],
  ['사무 기기 구입비', '사무기기 구입비'],
  ['사무용 소프트웨어 활용비', '사무용 소프트웨어 활용', '사무용 소프트웨어 구입/활용비'],
  ['사무용품비'],
  ['소모품비'],
  ['연구환경 유지비'],
  ['교육훈련비'],
  ['학회/세미나 참가비'],
  ['야근/특근 식대', '야근/특근식대'],
  ['종합사업관리비'],
  ['문헌구입비', '문헌구입비/구독료'],
  ['논문게재료'],
  ['인쇄/복사/인화비'],
  ['세금/공과금'],
  ['공공요금'],
  ['우편요금/택배비'],
  ['수수료'],
  ['일용직활용비'],
  ['기타 연구과제직접관련비용', '기타 연구과제직접관련', '임차료'],
  ['클라우드컴퓨팅서비스 활용비', '클라우드컴퓨팅서비스', '클라우드컴퓨팅서비스 이용료'],
  ['해외연구자 유치지원비'],
  ['보안수당'],
  ['연구수당'],
  ['위탁연구개발비'],
  ['국제공동연구개발비'],
  ['출연연 연구개발부담비'],
  ['간접비', '간접경비'],
  ['국내 공동 연구비', '국내 공동연구비'],
  ['민간 부담금(현금)']
];

export function normCatKey(str: string): string {
  return String(str || '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
}

const CAT_ORDER_LOOKUP: Map<string, number> = (() => {
  const m = new Map<string, number>();
  CAT_ORDER_GROUPS.forEach((aliases, idx) => {
    aliases.forEach((name, subIdx) => {
      const k = normCatKey(name);
      if (k && !m.has(k)) m.set(k, idx * 10 + subIdx);
    });
  });
  return m;
})();

export function getCatOrder(catA: string): number {
  const k = normCatKey(catA);
  if (!k) return 99999;
  const exact = CAT_ORDER_LOOKUP.get(k);
  if (exact !== undefined) return exact;
  for (const [aliasKey, rank] of CAT_ORDER_LOOKUP.entries()) {
    if (aliasKey.length >= 3 && (k.includes(aliasKey) || aliasKey.includes(k))) return rank + 0.5;
  }
  return 99999;
}

export function compareCatA(a: string, b: string): number {
  const oa = getCatOrder(a);
  const ob = getCatOrder(b);
  return oa !== ob ? oa - ob : String(a || '').localeCompare(String(b || ''), 'ko');
}
