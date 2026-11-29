import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
const script = fileURLToPath(new URL('./vercel-ignore-build.mjs', import.meta.url));

test('deployment decisions preserve code, content, redeploys, and unknown history', () => {
  const repo = mkdtempSync(join(tmpdir(), 'vercel-ignore-'));
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (name) => { mkdirSync(join(repo, name, '..'), { recursive: true }); writeFileSync(join(repo, name), `${name}\n`); };
  const commit = () => { git('add', '.'); git('commit', '-qm', 'fixture'); return git('rev-parse', 'HEAD'); };
  const decision = (previous) => spawnSync(process.execPath, [script], {
    cwd: repo, env: { ...process.env, VERCEL_GIT_PREVIOUS_SHA: previous || '' }, encoding: 'utf8',
  }).status;
  try {
    git('init', '-q'); git('config', 'user.name', 'Build test'); git('config', 'user.email', 'test@example.invalid');
    write('README.md'); write('app/page.tsx'); const base = commit();
    assert.equal(decision(), 1, 'first deployment builds');
    assert.equal(decision('invalid'), 1, 'malformed history builds');
    assert.equal(decision('f'.repeat(40)), 1, 'missing commit builds');
    assert.equal(decision(base), 1, 'same-SHA redeployment builds');
    write('docs/DECISIONS.md'); const docs = commit();
    assert.equal(decision(base), 0, 'internal docs alone skip');
    write('app/page.tsx'); writeFileSync(join(repo, 'app/page.tsx'), 'changed code'); const code = commit();
    assert.equal(decision(base), 1, 'docs plus code build across multiple commits');
    assert.equal(decision(docs), 1, 'code alone builds');
    write('public/guide.md'); const content = commit();
    assert.equal(decision(code), 1, 'public markdown builds');
    renameSync(join(repo, 'docs/DECISIONS.md'), join(repo, 'app/content.md')); const renamed = commit();
    assert.equal(decision(content), 1, 'renaming docs to app content builds');
    write('docs/reference.pdf'); const pdf = commit();
    assert.equal(decision(renamed), 1, 'non-markdown docs assets build');
    rmSync(join(repo, 'README.md')); commit();
    assert.equal(decision(pdf), 0, 'removing internal prose alone skips');
  } finally { rmSync(repo, { recursive: true, force: true }); }
});
