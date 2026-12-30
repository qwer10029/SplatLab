#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MARKDOWN_FILE = /\.(?:md|markdown|mdx)$/i;

export function isMarkdownFile(file) {
  return MARKDOWN_FILE.test(file);
}

function isEscaped(text, index) {
  let slashes = 0;
  while (index > 0 && text[--index] === '\\') slashes++;
  return slashes % 2 === 1;
}

// Replace fenced blocks and inline code spans with spaces, keeping line numbers.
function maskCode(markdown) {
  const lines = markdown.split('\n');
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) {
        fence = null;
      }
      lines[i] = ' '.repeat(line.length);
      continue;
    }
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = { char: open[1][0], length: open[1].length };
      lines[i] = ' '.repeat(line.length);
    }
  }

  const fenced = lines.join('\n');
  let result = '';
  for (let i = 0; i < fenced.length; ) {
    if (fenced[i] !== '`' || isEscaped(fenced, i)) {
      result += fenced[i++];
      continue;
    }
    let run = 1;
    while (fenced[i + run] === '`') run++;
    let j = i + run;
    let close = -1;
    while (j < fenced.length) {
      if (fenced[j] !== '`') {
        j++;
        continue;
      }
      let length = 1;
      while (fenced[j + length] === '`') length++;
      if (length === run) {
        close = j;
        break;
      }
      j += length;
    }
    if (close === -1) {
      result += fenced.slice(i, i + run);
      i += run;
    } else {
      result += fenced.slice(i, close + run).replace(/[^\n]/g, ' ');
      i = close + run;
    }
  }
  return result;
}

function skipSpace(text, i) {
  while (i < text.length && /\s/.test(text[i])) i++;
  return i;
}

// Parse the destination and optional title of an inline `(destination "title")`.
function parseDestination(text, open) {
  let i = skipSpace(text, open + 1);
  let destination;
  if (text[i] === '<') {
    const start = ++i;
    while (i < text.length && text[i] !== '>') {
      if (text[i] === '\\') i++;
      else if (text[i] === '\n' || text[i] === '<') return null;
      i++;
    }
    if (text[i] !== '>') return null;
    destination = text.slice(start, i++);
  } else {
    const start = i;
    let depth = 0;
    while (i < text.length && !/\s/.test(text[i])) {
      if (text[i] === '\\') {
        i += 2;
        continue;
      }
      if (text[i] === '(') depth++;
      else if (text[i] === ')') {
        if (depth === 0) break;
        depth--;
      }
      i++;
    }
    if (depth !== 0) return null;
    destination = text.slice(start, i);
  }

  i = skipSpace(text, i);
  if (text[i] === ')') return { destination, end: i + 1 };

  const opener = text[i];
  if (opener !== '"' && opener !== "'" && opener !== '(') return null;
  const closer = opener === '(' ? ')' : opener;
  for (i++; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === closer) break;
  }
  if (text[i] !== closer) return null;
  i = skipSpace(text, i + 1);
  return text[i] === ')' ? { destination, end: i + 1 } : null;
}

function closingBracket(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
    } else if (text[i] === '[') {
      depth++;
    } else if (text[i] === ']' && --depth === 0) {
      return i;
    }
  }
  return -1;
}

export function extractLinks(markdown) {
  const text = maskCode(markdown.replace(/\r\n?/g, '\n'));
  const links = [];
  let line = 1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      line++;
    } else if (text[i] === '[' && !isEscaped(text, i)) {
      const close = closingBracket(text, i);
      if (close !== -1 && text[close + 1] === '(') {
        const parsed = parseDestination(text, close + 1);
        if (parsed) links.push({ line, target: parsed.destination });
      }
    }
  }

  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const match = /^ {0,3}\[(?:\\.|[^\]\\])+\]:[ \t]*(.*)$/.exec(lines[i]);
    if (!match) continue;
    const parsed = parseDestination(`(${match[1]})`, 0);
    if (parsed) links.push({ line: i + 1, target: parsed.destination });
  }
  return links.sort((a, b) => a.line - b.line);
}

export function resolveRelativeLink(raw, fromFile) {
  const link = raw.trim();
  if (!link || link.startsWith('#') || link.startsWith('//') || link.startsWith('/')) {
    return null;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(link)) return null;

  const suffix = link.search(/[?#]/);
  const pathname = suffix === -1 ? link : link.slice(0, suffix);
  if (!pathname) return null;

  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return { error: 'invalid URL encoding', target: pathname };
  }
  if (!decoded || decoded.startsWith('/')) return null;

  const directory = decoded.endsWith('/');
  let target = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), decoded));
  if (target === './') target = '.';
  if (target.length > 1 && target.endsWith('/')) target = target.slice(0, -1);
  return { target, directory };
}

export function checkTrackedFiles(trackedFiles, readFile) {
  const files = new Set(trackedFiles);
  const directories = new Set(['.']);
  for (const file of files) {
    for (let slash = file.lastIndexOf('/'); slash > 0; slash = file.lastIndexOf('/', slash - 1)) {
      directories.add(file.slice(0, slash));
    }
  }

  const broken = [];
  for (const file of [...files].filter(isMarkdownFile).sort()) {
    const markdown = readFile(file);
    for (const { line, target: raw } of extractLinks(markdown)) {
      const resolved = resolveRelativeLink(raw, file);
      if (!resolved) continue;
      let reason = resolved.error;
      if (!reason) {
        const { target, directory } = resolved;
        if (target === '..' || target.startsWith('../')) {
          reason = 'outside repository';
        } else if (directory ? !directories.has(target) : !files.has(target) && !directories.has(target)) {
          reason = 'not tracked';
        }
      }
      if (reason) broken.push({ file, line, target: raw, reason });
    }
  }
  return broken.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
}

export function gitTrackedFiles(cwd = process.cwd()) {
  const result = spawnSync('git', ['ls-files', '-z'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new Error(`cannot run git: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`git ls-files failed: ${(result.stderr || '').trim() || `exit ${result.status}`}`);
  }
  return result.stdout.split('\0').filter(Boolean);
}

export function checkRepository(cwd = process.cwd()) {
  const tracked = gitTrackedFiles(cwd);
  const broken = checkTrackedFiles(tracked, (file) => readFileSync(path.join(cwd, file), 'utf8'));
  return { tracked, broken };
}

function main(args) {
  if (args.length === 1 && (args[0] === '-h' || args[0] === '--help')) {
    console.log('Usage: node tools/check-links.mjs [repository]');
    return 0;
  }
  if (args.length > 1) {
    console.error('Usage: node tools/check-links.mjs [repository]');
    return 2;
  }

  try {
    const cwd = args.length ? path.resolve(args[0]) : process.cwd();
    const { tracked, broken } = checkRepository(cwd);
    if (broken.length) {
      for (const item of broken) {
        console.error(`${item.file}:${item.line}: broken link "${item.target}" (${item.reason})`);
      }
      console.error(`${broken.length} broken relative link(s) found.`);
      return 1;
    }
    const count = tracked.filter(isMarkdownFile).length;
    console.log(`Checked ${count} Markdown file(s): no broken relative links.`);
    return 0;
  } catch (error) {
    console.error(`check-links: ${error.message}`);
    return 2;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  process.exitCode = main(process.argv.slice(2));
}
