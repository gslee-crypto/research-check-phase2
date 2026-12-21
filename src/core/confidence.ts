import type { MatchConfidence, MatchedItem, MatchOptions } from '../types';
import { descPrefixMatch, diffDays, extractPersonNames, getMinDateGap } from '../utils/format';

/** P2-3: 자동 일치 내역 확신도(0~100%) 및 재확인 권장 여부 산출 */
export function evaluateMatchConfidence(m: MatchedItem, opts: MatchOptions): MatchConfidence {
  if (m.stageCode === 'MANUAL') {
    return { score: 100, level: 'HIGH', reason: '사용자 수동 매칭 확정' };
  }
  if (m.stageCode === 'APPROVED') {
    return { score: 100, level: 'HIGH', reason: '비목 교차 일치 승인' };
  }

  const reasons: string[] = [];
  let score = 60;

  if (m.stageCode === 'STAGE0') {
    score = 84;
    const gap = getMinDateGap({ date: m.date }, { date: m.dateB, regDate: m.regDateB });
    if (gap <= 3) { score += 12; reasons.push('일자 근접'); }
    else if (gap <= 14) { score += 6; }
    else if (gap !== 9999 && gap >= 30) { score -= 18; reasons.push(`${gap}일 차이`); }
  } else if (m.stageCode === 'STAGE1') {
    const gap = diffDays(m.date, m.dateB);
    const descOk = descPrefixMatch(m.descA, m.descB.replace(/^\[[^\]]+\]\s*/, ''), opts.prefixLen);
    score = 72;
    if (descOk) { score += 22; reasons.push('적요 유사'); }
    else { score -= 12; reasons.push('적요 상이'); }
    if (gap <= 7) { score += 6; }
    else if (gap !== 9999 && gap > opts.refundDays) { score -= 14; reasons.push(`${gap}일 차이`); }
  } else if (m.stageCode === 'STAGE2') {
    const gap = getMinDateGap({ date: m.date }, { date: m.dateB, regDate: m.regDateB });
    const descOk = descPrefixMatch(m.descA, m.descB, opts.prefixLen);
    const namesA = extractPersonNames(m.descA);
    const personHit = namesA.some((n) => m.descB.includes(n));
    score = 62;
    if (descOk) { score += 24; reasons.push('적요 일치'); }
    else { score -= 12; reasons.push('적요 상이'); }
    if (personHit) { score += 10; reasons.push('인명 일치'); }
    if (gap <= 3) { score += 14; }
    else if (gap <= 14) { score += 8; }
    else if (gap !== 9999 && gap >= 20) { score -= 16; reasons.push(`${gap}일 차이`); }
  } else if (m.stageCode === 'STAGE3') {
    const gap = getMinDateGap({ date: m.date }, { date: m.dateB, regDate: m.regDateB });
    const descOk = descPrefixMatch(m.descA, m.descB, opts.prefixLen);
    score = 70;
    if (m.restoreAmtB > 0) { score += 24; reasons.push('복원금액 일치'); }
    if (descOk) { score += 8; }
    else if (m.restoreAmtB === 0) { score -= 10; reasons.push('적요 상이'); }
    if (gap <= 7) { score += 8; }
    else if (gap !== 9999 && gap >= 20) { score -= 14; reasons.push(`${gap}일 차이`); }
  } else if (m.stageCode === 'STAGE4') {
    const gap = getMinDateGap({ date: m.date }, { date: m.dateB, regDate: m.regDateB });
    score = 64;
    if (gap <= 3) { score += 16; reasons.push('일자 근접 분할/합산'); }
    else if (gap <= 14) { score += 8; }
    else if (gap !== 9999 && gap >= 20) { score -= 14; reasons.push(`분할/합산 · ${gap}일 차이`); }
    else { reasons.push('다건 분할/합산'); }
  }

  const clamped = Math.max(20, Math.min(100, Math.round(score)));
  const level = clamped >= 90 ? 'HIGH' : clamped >= 70 ? 'MEDIUM' : 'REVIEW';
  const summary = reasons.length ? reasons.join(' · ') : (level === 'HIGH' ? '금액·비목·일자 정밀 일치' : '금액·비목 일치');
  return { score: clamped, level, reason: summary };
}

export function attachMatchConfidences(matchedList: MatchedItem[], opts: MatchOptions): void {
  for (const m of matchedList) {
    m.confidence = evaluateMatchConfidence(m, opts);
  }
}
