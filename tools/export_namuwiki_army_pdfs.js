const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const OUT_DIR = path.resolve(process.cwd(), 'namuwiki_army_pdfs_20260428');
const HTML_DIR = path.join(OUT_DIR, 'html');
const PDF_DIR = path.join(OUT_DIR, 'pdf');
const BASE = 'https://namu.moe';
const CHROME = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const seeds = [
  '대한민국 육군',
  '분류:대한민국 육군',
  '분류:대한민국 국군',
  '대한민국 육군/편제',
  '대한민국 육군/군사특기',
  '대한민국 육군본부',
  '대한민국 육군/역사',
  '대한민국 육군/장비',
  '대한민국 육군/부대',
  '육군가',
  '육군훈련소',
  '지상작전사령부',
  '제2작전사령부',
  '육군교육사령부',
  '육군군수사령부',
  '육군미사일전략사령부',
  '수도방위사령부',
  '육군특수전사령부',
  '육군항공사령부',
  '육군수사단',
  '분류:대한민국 국군/군단',
  '분류:대한민국 국군/사단',
  '분류:대한민국 국군/여단',
  '분류:대한민국 국군/연대',
  '분류:대한민국 국군/장비',
  '분류:대한민국 국군/편제',
];

const MAX_DOCS = 220;

const wantPatterns = [
  /^대한민국 육군/,
  /^육군/,
  /^지상작전사령부$/,
  /^제2작전사령부$/,
  /^수도방위사령부$/,
  /^제\d+.*(군단|사단|여단|연대|대대|작전사령부|기갑|포병|보병|공수특전|특공)/,
  /^분류:대한민국 (육군|국군\/(군단|사단|여단|연대|장비|편제))/,
];

function mkdirp(p) {
  fs.mkdirSync(p, { recursive: true });
}

function enc(title) {
  return `${BASE}/w/${encodeURIComponent(title)}`;
}

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)));
}

function cleanText(html) {
  let body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] || html;
  body = body
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '\n')
    .replace(/<(h[1-6])[^>]*>/gi, '\n\n')
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<(p|div|section|article|tr|li|br)[^>]*>/gi, '\n')
    .replace(/<\/(p|div|section|article|tr|li)>/gi, '\n')
    .replace(/<td[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(body)
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractLinks(html) {
  const out = new Set();
  const re = /<a\b[^>]*href=["']\/w\/([^"'#?]+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of html.matchAll(re)) {
    const raw = decodeURIComponent(m[1]);
    if (raw.startsWith('파일:') || raw.startsWith('틀:') || raw.startsWith('나무위키:')) continue;
    const label = cleanText(m[2]).replace(/\s+/g, ' ').trim();
    const title = raw || label;
    if (title && wantPatterns.some((p) => p.test(title))) out.add(title);
  }
  return [...out];
}

function safeName(title, idx) {
  return `${String(idx).padStart(3, '0')}_${title}`
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 150);
}

async function fetchHtml(title) {
  const res = await fetch(enc(title), {
    headers: {
      'user-agent': 'Mozilla/5.0 notex local export',
      'accept-language': 'ko-KR,ko;q=0.9,en;q=0.6',
    },
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return await res.text();
}

function htmlPage(title, url, text) {
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<style>
@page { margin: 15mm 14mm; }
body { font-family: "Malgun Gothic", "Noto Sans CJK KR", sans-serif; color: #111; font-size: 12px; line-height: 1.55; }
h1 { font-size: 24px; margin: 0 0 8px; }
.meta { color: #555; font-size: 10px; border-bottom: 1px solid #ccc; padding-bottom: 8px; margin-bottom: 12px; }
pre { white-space: pre-wrap; word-break: keep-all; overflow-wrap: anywhere; font-family: inherit; }
</style>
</head>
<body>
<h1>${esc(title)}</h1>
<div class="meta">Source: ${esc(url)}<br>License notice on source pages: CC BY-NC-SA 2.0 KR. Exported: 2026-04-28.</div>
<pre>${esc(text)}</pre>
</body>
</html>`;
}

function printPdf(htmlPath, pdfPath) {
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-extensions',
    `--print-to-pdf=${pdfPath}`,
    `file:///${htmlPath.replace(/\\/g, '/')}`,
  ];
  const r = spawnSync(CHROME, args, { encoding: 'utf8', timeout: 60000 });
  if (r.status !== 0) throw new Error(r.stderr || r.stdout || `chrome exited ${r.status}`);
}

async function main() {
  mkdirp(HTML_DIR);
  mkdirp(PDF_DIR);

  const discovered = new Set(seeds);
  const queue = [...seeds];
  const scanned = new Set();
  for (let q = 0; q < queue.length && discovered.size < MAX_DOCS; q++) {
    const title = queue[q];
    if (scanned.has(title)) continue;
    scanned.add(title);
    try {
      const html = await fetchHtml(title);
      for (const x of extractLinks(html)) {
        if (!discovered.has(x) && discovered.size < MAX_DOCS) {
          discovered.add(x);
          queue.push(x);
        }
      }
    } catch (e) {
      console.error(`discover failed: ${title}: ${e.message}`);
    }
  }

  const titles = [...discovered].slice(0, MAX_DOCS);
  const manifest = [];
  let idx = 1;
  for (const title of titles) {
    try {
      const url = enc(title);
      const html = await fetchHtml(title);
      const text = cleanText(html);
      if (text.length < 120) continue;
      const name = safeName(title, idx++);
      const htmlPath = path.join(HTML_DIR, `${name}.html`);
      const pdfPath = path.join(PDF_DIR, `${name}.pdf`);
      fs.writeFileSync(htmlPath, htmlPage(title, url, text), 'utf8');
      printPdf(htmlPath, pdfPath);
      manifest.push({ title, url, pdf: path.relative(OUT_DIR, pdfPath), chars: text.length });
      console.log(`PDF ${manifest.length}: ${title}`);
    } catch (e) {
      console.error(`export failed: ${title}: ${e.message}`);
    }
  }

  const lines = [
    '# Namuwiki Army PDF Export',
    '',
    `Exported: 2026-04-28`,
    `Source host: ${BASE}`,
    `PDF count: ${manifest.length}`,
    '',
    'The PDFs were generated from text HTML with a live text layer, not image-only print captures.',
    '',
    ...manifest.map((m, i) => `${i + 1}. ${m.title}\n   - ${m.url}\n   - ${m.pdf}\n   - chars: ${m.chars}`),
    '',
  ];
  fs.writeFileSync(path.join(OUT_DIR, 'MANIFEST.md'), lines.join('\n'), 'utf8');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
