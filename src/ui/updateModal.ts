import { APP_VERSION, PAGE_URL, VERSION_JSON_URL } from '../version';
import { $, escapeHtml } from '../utils/dom';

interface VersionJsonData {
  version?: string;
  releaseDate?: string;
  pageUrl?: string;
  standaloneUrl?: string;
  notes?: string[];
}

export function compareVersions(a: string, b: string): number {
  const pa = String(a || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

export async function checkUpdate(silent = false): Promise<void> {
  const isHosted = location.hostname.includes('github.io');
  const isLocalFile = location.protocol === 'file:';
  if (silent && !isHosted && !isLocalFile) return;

  if (!silent) {
    if ($('updateCurVer')) $('updateCurVer')!.textContent = `v${APP_VERSION}`;
    if ($('updateLatestVer')) $('updateLatestVer')!.textContent = '확인 중...';
    if ($('updateStatusBox')) $('updateStatusBox')!.textContent = '서버에서 최신 버전 정보를 조회하고 있습니다...';
    ['updateNotesWrap', 'btnOpenLatestPage', 'btnReloadLatestPage'].forEach((id) => $(id)?.classList.add('hidden'));
    $('updateModal')?.classList.remove('hidden');
  }

  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 5000);
    const targetUrl = isLocalFile ? `${PAGE_URL}version.json?t=${Date.now()}` : `${VERSION_JSON_URL}?t=${Date.now()}`;
    const resp = await fetch(targetUrl, { signal: ctrl.signal, cache: 'no-store' });
    window.clearTimeout(timer);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = (await resp.json()) as VersionJsonData;
    const latest = String(data.version || '').replace(/^v/i, '');
    const cmp = compareVersions(latest, APP_VERSION);
    if (silent && cmp <= 0) return;

    if ($('updateCurVer')) $('updateCurVer')!.textContent = `v${APP_VERSION}`;
    if ($('updateLatestVer')) $('updateLatestVer')!.textContent = latest ? `v${latest}` : '알 수 없음';
    ['updateNotesWrap', 'btnOpenLatestPage', 'btnReloadLatestPage'].forEach((id) => $(id)?.classList.add('hidden'));

    if (Array.isArray(data.notes) && data.notes.length && $('updateNotesList')) {
      $('updateNotesList')!.innerHTML = data.notes.map((n) => `<li>${escapeHtml(n)}</li>`).join('');
      $('updateNotesWrap')?.classList.remove('hidden');
    }

    if (cmp > 0) {
      if ($('updateStatusBox')) {
        $('updateStatusBox')!.innerHTML = `<div class="font-bold text-blue-700">새로운 버전(v${escapeHtml(latest)})이 있습니다!</div><div>배포일: ${escapeHtml(data.releaseDate || '-')}</div>`;
      }
      if (isHosted) {
        $('btnReloadLatestPage')?.classList.remove('hidden');
      } else {
        const link = $('btnOpenLatestPage') as HTMLAnchorElement | null;
        if (link) {
          link.href = data.pageUrl || PAGE_URL;
          link.textContent = '최신 웹·실행파일 받기 ↗';
          link.classList.remove('hidden');
        }
      }
      if (silent) $('updateModal')?.classList.remove('hidden');
    } else if ($('updateStatusBox')) {
      $('updateStatusBox')!.innerHTML = `<div class="font-bold text-emerald-700">현재 최신 버전(v${escapeHtml(APP_VERSION)})을 사용 중입니다.</div>`;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!silent && $('updateStatusBox')) {
      if ($('updateLatestVer')) $('updateLatestVer')!.textContent = '연결 불가';
      $('updateStatusBox')!.textContent = `최신 버전 정보를 불러오지 못했습니다. (오프라인 상태이거나 네트워크 차단됨: ${msg})`;
    }
  }
}
