import { readFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';
import { Defuddle } from 'defuddle/node';

function readArg(name) {
  const index = process.argv.indexOf(name);
  if (index < 0 || index + 1 >= process.argv.length) {
    return '';
  }
  return process.argv[index + 1];
}

const htmlPath = readArg('--html');
const sourceURL = readArg('--url');

if (!htmlPath) {
  console.error('missing --html');
  process.exit(2);
}

const html = await readFile(htmlPath, 'utf8');
const { document } = parseHTML(html);
const result = await Defuddle(document, sourceURL, {
  markdown: true,
  useAsync: false,
});

const lines = [];
if (result.title) {
  lines.push(`# ${result.title}`);
  lines.push('');
}
if (result.author) {
  lines.push(`Author: ${result.author}`);
}
if (result.published) {
  lines.push(`Published: ${result.published}`);
}
if (result.site || result.domain) {
  lines.push(`Source: ${result.site || result.domain}`);
}
if (sourceURL) {
  lines.push(`URL: ${sourceURL}`);
}
if (lines.length > 0 && lines[lines.length - 1] !== '') {
  lines.push('');
}
lines.push((result.contentMarkdown || result.content || '').trim());

process.stdout.write(lines.join('\n').trim() + '\n');
