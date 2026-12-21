import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';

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

const version = verMatch[1];
const pageUrl = pageMatch ? pageMatch[1] : 'https://gslee-crypto.github.io/research-check-version/';
const standaloneFile = standaloneMatch ? standaloneMatch[1] : '연구비_집행내역_점검_단독실행.html';
const notes = notesMatch ? new Function(`return ${notesMatch[1]};`)() : [];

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

// 1. 온라인 웹앱(dist/index.html) 버전 동기화 및 보안 게이트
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
if (!distHtml.includes(`>v${version}</span>`) || !distHtml.includes(`>v${version}</div>`)) {
  errors.push(`dist/index.html 버전 표기가 v${version}과 일치하지 않습니다.`);
}

// 2. 공유용 100% 오프라인 단독 실행 HTML 파일 자동 조립 (IIFE + 정적 Tailwind CSS + SheetJS 내장)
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
  format: 'iife',
  target: ['es2022'],
  minify: true,
  plugins: [ignoreCssPlugin]
});
const standaloneJs = (bundled.outputFiles?.[0]?.text || '').replace(/<\/script/gi, '<\\/script');

const srcIndexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const standaloneCsp =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src https://gslee-crypto.github.io; object-src 'none'; base-uri 'self'; form-action 'none';";

let standaloneHtml = srcIndexHtml
  .replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/i, `<meta http-equiv="Content-Security-Policy" content="${standaloneCsp}">`)
  .replace(/(<span\s+id="appVersionBadge"[^>]*>)v[\d.]+(<\/span>)/, `$1v${version}$2`)
  .replace(/(<div\s+id="updateCurVer"[^>]*>)v[\d.]+(<\/div>)/, `$1v${version}$2`)
  .replace(/\s*<a\s+id="btnDownloadStandalone"[\s\S]*?<\/a>/i, '')
  .replace(/<\/head>/i, `  <style>\n${compiledCss}\n  </style>\n</head>`)
  .replace(
    /<script\s+type="module"\s+src="\/src\/main\.ts"><\/script>/i,
    `<script>\n${standaloneJs}\n