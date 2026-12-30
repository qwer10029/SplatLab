import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkTrackedFiles,
  extractLinks,
  resolveRelativeLink,
} from './check-links.mjs';

const script = fileURLToPath(new URL('./check-links.mjs', import.meta.url));

test('extractLinks handles Markdown forms and ignores code, web URLs, and anchors', () => {
  const markdown = [
    '[doc](docs/guide.md "Title")',
    '![img](docs/pic.png)',
    '[![badge](badge.svg)](docs/api.md)',
    '[nested](docs/a_(b).md)',
    '[spaced](<docs/my file.md>)',
    '[web](https://example.com/x.md) [anchor](#part)',
    'Use `[inline](not-a-link.md)` here.',
    '```md',
    '[fenced](not-a-link.md)',
    '```',
    '~~~',
    '[tilde](not-a-link.md)',
    '~~~',
    '[ref][id]',
    '',
    '[id]: docs/ref.md',
  ].join('\n');

  assert.deepEqual(
    extractLinks(markdown).map(({ line, target }) => ({ line, target })),
    [
      { line: 1, target: 'docs/guide.md' },
      { line: 2, target: 'docs/pic.png' },
      { line: 3, target: 'docs/api.md' },
      { line: 3, target: 'badge.svg' },
      { line: 4, target: 'docs/a_(b).md' },
      { line: 5, target: 'docs/my file.md' },
      { line: 6, target: 'https://example.com/x.md' },
      { line: 6, target: '#part' },
      { line: 16, target: 'docs/ref.md' },
    ],
  );
});

test('resolveRelativeLink decodes, normalizes, and ignores non-relative links', () => {
  assert.deepEqual(resolveRelativeLink('docs/My%20Guide.md#intro', 'README.md'), {
    target: 'docs/My Guide.md',
    directory: false,
  });
  assert.deepEqual(resolveRelativeLink('../README.md?plain=1', 'docs/guide.md'), {
    target: 'README.md',
    directory: false,
  });
  assert.deepEqual(resolveRelativeLink('docs/', 'README.md'), {
    target: 'docs',
    directory: true,
  });
  assert.deepEqual(resolveRelativeLink('./', 'README.md'), {
    target: '.',
    directory: true,
  });
  assert.deepEqual(resolveRelativeLink('../../outside.md', 'docs/guide.md'), {
    target: '../outside.md',
    directory: false,
  });

  for (const ignored of [
    'https://example.com/a.md',
    'http://example.com',
    'mailto:user@example.com',
    '//cdn.example.com/a.md',
    '#heading',
    '?view=raw',
    '/root.md',
    '',
  ]) {
    assert.equal(resolveRelativeLink(ignored, 'README.md'), null, ignored);
  }
  assert.equal(resolveRelativeLink('bad%ZZ.md', 'README.md').error, 'invalid URL encoding');
});

test('checkTrackedFiles reports broken references with file and line', () => {
  const tracked = ['README.md', 'docs/guide.md', 'docs/My Guide.md', 'docs/Ref.md'];
  const sources = {
    'README.md': [
      '# Demo',
      '[guide](docs/guide.md)',
      '[spaced](docs/My%20Guide.md#start)',
      '[dir](docs/)',
      '[dir no slash](docs)',
      '[missing](docs/missing.md)',
      '[case](docs/my%20guide.md)',
      '[untracked](docs/untracked.md)',
      '[file as dir](docs/guide.md/)',
      '[up](../../outside.md)',
      '[web](https://example.com/nope.md)',
      '[anchor](#demo)',
      '`[inline](docs/missing.md)`',
      '```',
      '[fenced](docs/missing.md)',
      '```',
      '[ref][r]',
      '',
      '[r]: docs/ref.md',
    ].join('\n'),
    'docs/guide.md': '[home](../README.md)\n[self](./)\n',
    'docs/My Guide.md': '[guide](guide.md)\n',
    'docs/Ref.md': '',
  };

  const broken = checkTrackedFiles(tracked, (file) => sources[file]);
  assert.deepEqual(
    broken.map(({ file, line, target }) => ({ file, line, target })),
    [
      { file: 'README.md', line: 6, target: 'docs/missing.md' },
      { file: 'README.md', line: 7, target: 'docs/my%20guide.md' },
      { file: 'README.md', line: 8, target: 'docs/untracked.md' },
      { file: 'README.md', line: 9, target: 'docs/guide.md/' },
      { file: 'README.md', line: 10, target: '../../outside.md' },
      { file: 'README.md', line: 19, target: 'docs/ref.md' },
    ],
  );
  assert.equal(broken[4].reason, 'outside repository');
});

function makeFixture(t, files, tracked) {
  const cwd = mkdtempSync(path.join(tmpdir(), 'check-links-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q'], { cwd });
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true });
    writeFileSync(path.join(cwd, name), content);
  }
  execFileSync('git', ['add', '--', ...tracked], { cwd });
  return cwd;
}

function runCli(cwd) {
  return spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
}

test('CLI reports only broken links in tracked Markdown and exits nonzero', (t) => {
  const readme = [
    '# Demo',
    '[Docs](docs/)',
    '[Guide](docs/My%20Guide.md)',
    '[Broken](docs/missing.md)',
    '[Untracked](docs/untracked.md)',
    '[Wrong case](docs/my%20guide.md)',
    '[Web](https://example.com/missing.md)',
    '[Anchor](#demo)',
    '`[Inline](docs/missing.md)`',
    '```md',
    '[Fenced](docs/missing.md)',
    '```',
    '[Ref][r]',
    '',
    '[r]: docs/Ref.md',
  ].join('\n');
  const cwd = makeFixture(
    t,
    {
      'README.md': readme,
      'docs/guide.md': '[Home](../README.md)\n[Broken](../nope.md)\n',
      'docs/My Guide.md': '[Guide](guide.md)\n',
      'docs/untracked.md': '[Broken](missing.md)\n',
      'draft.md': '[Broken](missing.md)\n',
    },
    ['README.md', 'docs/guide.md', 'docs/My Guide.md'],
  );

  const result = runCli(cwd);
  assert.equal(result.status, 1);
  for (const expected of [
    'README.md:4: broken link "docs/missing.md"',
    'README.md:5: broken link "docs/untracked.md"',
    'README.md:6: broken link "docs/my%20guide.md"',
    'README.md:15: broken link "docs/Ref.md"',
    'docs/guide.md:2: broken link "../nope.md"',
  ]) {
    assert.ok(result.stderr.includes(expected), expected);
  }
  assert.match(result.stderr, /5 broken relative link\(s\) found/);
  assert.doesNotMatch(result.stderr, /draft\.md/);
});

test('CLI exits zero for valid tracked Markdown and ignores untracked files', (t) => {
  const cwd = makeFixture(
    t,
    {
      'README.md': '# Demo\n[Guide](docs/guide.md)\n[Docs](docs/)\n[Top](#demo)\n[Web](https://example.com/x)\n',
      'docs/guide.md': '[Home](../README.md)\n[Same](./)\n[Folder](./)\n',
      'docs/untracked.md': '[Broken](missing.md)\n',
      'draft.md': '[Broken](missing.md)\n',
    },
    ['README.md', 'docs/guide.md'],
  );

  const result = runCli(cwd);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Checked 2 Markdown file\(s\): no broken relative links/);
});
