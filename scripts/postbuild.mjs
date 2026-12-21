import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const versionSrc = fs.readFileSync(path.join(root, 'src/version.ts'), 'utf8');

const verMatch = versionSrc.match(/export\s+const\s+APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
const pageMatch = versionSrc.match(/export\s+const\s+PAGE_URL\s*=\s*['"]([^'"]+)['"]/);
const notesMatch = versionSrc.match(/export\s+const\s+RELEASE_NOTES\s*:\s*string\[\]\s*=\s*(\[[\s\S]*?\]);/);

if (!verMatch) {
  console.error('❌ src/version.ts에서 APP_VERSION을 찾을 수 없습니다.');
  process.exit(1);
}

const version = verMatch[1];
const pageUrl = pageMatch ? pageMatch[1] : 'https://gslee-crypto.github.io/research-check-version/';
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

let distHtml = fs.readFileSync(distIndexPath, 'utf8');
distHtml = distHtml
  .replace(/(<span\s+id="appVersionBadge"[^>]*>)v[\d.]+(<\/span>)/, `$1v${version}$2`)
  .replace(/(<div\s+id="updateCurVer"[^>]*>)v[\d.]+(<\/div>)/, `$1v${version}$2`);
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

if (errors.length) {
  console.error('❌ Production Build Security Gate 실패:');
  errors.forEach((e) => console.error(' -', e));
  process.exit(1);
}

const versionJson = { version, releaseDate, pageUrl, notes };
fs.writeFileSync(path.join(distDir, 'version.json'), JSON.stringify(versionJson, null, 2) + '\n', 'utf8');
console.log(`✅ Build Security Gate 통과 & dist/version.json 생성 완료 (v${version})`);
