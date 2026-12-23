import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  APP_VERSION,
  PAGE_URL,
  STORAGE_ACTIVE_TABS_KEY,
  STORAGE_WORK_CLOSED_AT_KEY,
  STORAGE_WORK_KEY,
  WORK_TTL_MS
} from '../src/version';
import { checkAndPurgeExpiredWork } from '../src/state/store';
import { buildManualModalHtml } from '../src/ui/manualModal';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => { map.delete(k); },
    setItem: (k: string, v: string) => { map.set(k, String(v)); }
  };
}

describe('보안 · 잠금 사용설명서 · 3분 자동 파기 무결성 검증', () => {
  it('index.html에 CSP 보안 정책이 존재하고 외부 CDN 스크립트가 0개이다', () => {
    const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain(`>v${APP_VERSION}</span>`);
    expect(html).not.toMatch(/cdn\.tailwindcss\.com|cdn\.sheetjs\.com/i);
  });

  it('사용설명서 잠금 마커(manualLockedMarker · manualFaqSection · 버전)가 유지된다', () => {
    const manualHtml = buildManualModalHtml();
    expect(manualHtml).toContain('id="manualLockedMarker"');
    expect(manualHtml).toContain('data-manual-lock="v1"');
    expect(manualHtml).toContain('id="manualFaqSection"');
    expect(manualHtml).toContain(`>v${APP_VERSION}</span>`);
  });

  it('모든 탭 닫힘 후 3분 미만 재접속은 유지되고, 3분 경과 시 임시 작업 기록이 자동 파기된다', () => {
    const storage = createMemoryStorage();
    const baseTime = 1_700_000_000_000;
    storage.setItem(STORAGE_WORK_KEY, JSON.stringify({ reviews: { k1: { checked: true, memo: '테스트' } } }));
    storage.setItem(STORAGE_WORK_CLOSED_AT_KEY, String(baseTime));

    // 2분 후 재접속 -> 유지
    expect(checkAndPurgeExpiredWork(storage, baseTime + 2 * 60 * 1000)).toBe(false);
    expect(storage.getItem(STORAGE_WORK_KEY)).not.toBeNull();

    // 다시 닫힘 기록 후 3분 경과 -> 자동 삭제
    storage.setItem(STORAGE_WORK_CLOSED_AT_KEY, String(baseTime));
    expect(checkAndPurgeExpiredWork(storage, baseTime + WORK_TTL_MS + 1000)).toBe(true);
    expect(storage.getItem(STORAGE_WORK_KEY)).toBeNull();
  });

  it('Step R1 [H-2]: 브라우저 강제 종료(pagehide 미발생) 시에도 마지막 하트비트 3분 경과 후 자동 파기된다', () => {
    const storage = createMemoryStorage();
    const baseTime = 1_700_000_000_000;
    storage.setItem(STORAGE_WORK_KEY, JSON.stringify({ reviews: { k1: { checked: true, memo: '크래시' } } }));
    storage.setItem(STORAGE_ACTIVE_TABS_KEY, JSON.stringify({ tab_crashed_1: baseTime }));

    // 2분 후 -> 아직 3분 미만이라 유지
    expect(checkAndPurgeExpiredWork(storage, baseTime + 2 * 60 * 1000)).toBe(false);
    expect(storage.getItem(STORAGE_WORK_KEY)).not.toBeNull();

    // 3분 경과 -> closedAt 없이도 마지막 하트비트 기준으로 완전 파기
    expect(checkAndPurgeExpiredWork(storage, baseTime + WORK_TTL_MS + 1000)).toBe(true);
    expect(storage.getItem(STORAGE_WORK_KEY)).toBeNull();
    expect(storage.getItem(STORAGE_ACTIVE_TABS_KEY)).toBeNull();
  });

  it('Step R3 [M-1][L-3]: 저장소 URL 정합성(구 저장소명 0건) · CSP img-src 통일 · postbuild 정적 파싱을 검증한다', () => {
    const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
    const postbuild = fs.readFileSync(path.join(process.cwd(), 'scripts/postbuild.mjs'), 'utf8');

    expect(PAGE_URL).toContain('research-check-phase2');
    expect(PAGE_URL).not.toContain('research-check-version');
    expect(html).toContain("img-src 'self' data: blob:;");
    expect(html).toContain('research-check-phase2');
    expect(html).not.toContain('research-check-version');
    expect(postbuild).toContain('parseStringArrayLiteral');
    expect(postbuild).not.toContain('new Function');
  });
});
