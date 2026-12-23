import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';

/**
 * Phase 2 프로덕션 빌드 후처리 스크립트
 * 1) dist/index.html 버전 동기화 및 보안(CSP · CDN 0개 · 저장소 URL) 게이트 검증
 * 2) 공유용 100% 오프라인 단독 실행 HTML 파일(연구비_집행내역_점검_단독실행.html) 자동 조립
 * 3) 온라인 웹앱 및 단독 실행파일 공용 dist/version.json 생성
 */
const root = process.cwd();
const versionSrc = fs.readFileSync(path.join(root, 'src/version.ts'), 'utf8');

const verMatch = versionSrc.match(/export\s+const\s+APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
const pageMatch = versionSrc.match(/export\s+const\s+PAGE_URL\s*=\s*['"]([^'"]+)['"]/);
const standaloneMatch = versionSrc.match(/export\s+const\s+STANDALONE_FILENAME\s*=\s*['"]([^'"]+)['"]/);
const notesMatch = versionSrc.match(/export\s+const\s+RELEASE_NOTES\s*:\s*string\[\]\s*=\s*(\[[\s\S]*?\]);/);

if (!verMatch) {
  console.error('❌ src/version.ts에서 APP_VERSION을 찾을 수 없습니다.');
  process.exit(1);
}

/** new Function 없이 문자열 배열 리터럴을 안전하게 정적 파싱 */
function parseStringArrayLiteral(arraySrc) {
  const items = [];
  const strRe = /'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"/g;
  let m;
  while ((m = strRe.exec(arraySrc)) !== null) {
    const raw = m[1] !== undefined ? m[1] : m[2];
    items.push(
      raw
        .replace(/\\'/g, "'")
        .replace(/\\"/g, '"')
        .replace(/\\n/g, '\n')
        .replace(/\\\\/g, '\\')
    );
  }
  return items;
}

const version = verMatch[1];
const pageUrl = pageMatch ? pageMatch[1] : 'https://gslee-crypto.github.io/research-check-phase2/';
const standaloneFile = standaloneMatch ? standaloneMatch[1] : '연구비_집행내역_점검_단독실행.html';
const notes = notesMatch ? parseStringArrayLiteral(notesMatch[1]) : [];
const EXPECTED_REPO = 'research-check-phase2';
const LEGACY_REPO_RE = /research-check-version/i;

const dm = version.match(/^(\d{2})(\d{2})(\d{2})\./);
const releaseDate = dm
  ? `20${dm[1]}-${dm[2]}-${dm[3]}`
  : new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

const distDir = path.join(root, 'dist');
const distIndexPath = path.join(distDir, 'index.html');
if (!fs.existsSync(distIndexPath)) {
  console.error('❌ dist/index.html이 생성되지 않았습니다.');
  process.exit(1);
}

// =========================================================================
// 1. 온라인 웹앱(dist/index.html) 버전 동기화 및 보안 게이트
// =========================================================================
let distHtml = fs.readFileSync(distIndexPath, 'utf8');
distHtml = distHtml
  .replace(/(<span\s+id="appVersionBadge"[^>]*>)v[\d.]+(<\/span>)/, `$1v${version}$2`)
  .replace(/(<div\s+id="updateCurVer"[^>]*>)v[\d.]+(<\/div>)/, `$1v${version}$2`)
  .replace(/(id="btnDownloadStandalone"[^>]*download=")[^"]*(")/, `$1연구비_집행내역_점검_v${version}.html$2`);
fs.writeFileSync(distIndexPath, distHtml, 'utf8');

const errors = [];
if (/cdn\.tailwindcss\.com|cdn\.sheetjs\.com|unpkg\.com|jsdelivr\.net/i.test(distHtml)) {
  errors.push('외부 제3자 CDN 스크립트 참조가 dist/index.html에 포함되어 있습니다.');
}
if (!distHtml.includes('http-equiv="Content-Security-Policy"')) {
  errors.push('Content-Security-Policy(CSP) 메타 태그가 누락되었습니다.');
}
if (!distHtml.includes("img-src 'self' data: blob:;")) {
  errors.push("dist/index.html CSP의 img-src 정책이 'self' data: blob:와 일치하지 않습니다.");
}
if (!distHtml.includes(`>v${version}</span>`) || !distHtml.includes(`>v${version}</div>`)) {
  errors.push(`dist/index.html 버전 표기가 v${version}과 일치하지 않습니다.`);
}
if (!pageUrl.includes(EXPECTED_REPO) || LEGACY_REPO_RE.test(pageUrl)) {
  errors.push(`PAGE_URL이 새 저장소(${EXPECTED_REPO})를 가리키지 않습니다: ${pageUrl}`);
}
if (LEGACY_REPO_RE.test(distHtml)) {
  errors.push('구 저장소 주소(research-check-version)가 dist/index.html에 남아 있습니다.');
}

// =========================================================================
// 2. 공유용 100% 오프라인 단독 실행 HTML 자동 조립 (CSS + SheetJS + IIFE 내장)
// =========================================================================
const assetsDir = path.join(distDir, 'assets');
const cssFiles = fs.existsSync(assetsDir)
  ? fs.readdirSync(assetsDir).filter((f) => f.endsWith('.css')).sort()
  : [];
const compiledCss = cssFiles.map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8')).join('\n');

const ignoreCssPlugin = {
  name: 'ignore-css',
  setup(build) {
    build.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' }));
  }
};

const bundled = await esbuild.build({
  entryPoints: [path.join(root, 'src/main.ts')],
  bundle: true,
  write: false,
  platform: 'browser',
  mainFields: ['browser', 'module', 'main'],
  format: 'iife',
  target: ['es2022'],
  minify: true,
  plugins: [ignoreCssPlugin]
});

const standaloneJs = (bundled.outputFiles?.[0]?.text || '').replace(/<\/script/gi, '<\\/script');

const srcIndexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const standaloneCsp =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src https://gslee-crypto.github.io; object-src 'none'; base-uri 'self'; form-action 'none';";

let standaloneHtml = srcIndexHtml
  .replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/i, () => `<meta http-equiv="Content-Security-Policy" content="${standaloneCsp}">`)
  .replace(/(<span\s+id="appVersionBadge"[^>]*>)v[\d.]+(<\/span>)/, `$1v${version}$2`)
  .replace(/(<div\s+id="updateCurVer"[^>]*>)v[\d.]+(<\/div>)/, `$1v${version}$2`)
  .replace(/\s*<a\s+id="btnDownloadStandalone"[\s\S]*?<\/a>/i, '')
  .replace(/<\/head>/i, () => `  <style>\n${compiledCss}\n  </style>\n</head>`)
  .replace(
    /<script\s+type="module"\s+src="\/src\/main\.ts"><\/script>/i,
    () => `<script>\n${standaloneJs}\n</script>`
  );

const standalonePath = path.join(distDir, standaloneFile);
fs.writeFileSync(standalonePath, standaloneHtml, 'utf8');

if (/cdn\.tailwindcss\.com|cdn\.sheetjs\.com|unpkg\.com|jsdelivr\.net/i.test(standaloneHtml)) {
  errors.push('단독 실행 HTML에 외부 CDN 링크가 포함되어 있습니다.');
}
if (LEGACY_REPO_RE.test(standaloneHtml)) {
  errors.push('구 저장소 주소(research-check-version)가 단독 실행 HTML에 남아 있습니다.');
}
if (standaloneHtml.length < 100_000 || !standaloneHtml.includes(`>v${version}</span>`)) {
  errors.push('단독 실행 HTML 번들이 정상 생성되지 않았습니다.');
}

// =========================================================================
// 3. dist/version.json 생성 (온라인 웹앱 · 단독 실행파일 공용 업데이트 확인)
// =========================================================================
const versionJson = {
  version,
  releaseDate,
  pageUrl,
  standaloneUrl: `${pageUrl}${encodeURIComponent(standaloneFile)}`,
  notes
};
const versionJsonText = JSON.stringify(versionJson, null, 2) + '\n';
if (!versionJsonText.includes(EXPECTED_REPO) || LEGACY_REPO_RE.test(versionJsonText)) {
  errors.push('dist/version.json의 배포 주소가 새 저장소와 일치하지 않습니다.');
}

if (errors.length) {
  console.error('❌ Production Build Security Gate 실패:');
  errors.forEach((e) => console.error(' -', e));
  process.exit(1);
}

fs.writeFileSync(path.join(distDir, 'version.json'), versionJsonText, 'utf8');

console.log(`✅ Build Security Gate 통과 & 단독 실행파일 생성 완료: v${version} (${Math.round(standaloneHtml.length / 1024)}KB)`);
