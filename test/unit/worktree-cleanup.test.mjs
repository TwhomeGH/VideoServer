import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { removeWorktree } from '../../scripts/remove-worktree.mjs';

function fixture({ changes = '', branch = 'tutorial/01-copy-id', unmerged = '0' } = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'dvn-worktree-'));
  const target = path.join(root, 'worktree');
  const calls = [];
  let trashed = false;
  let pruned = false;
  const git = args => {
    calls.push(args);
    if (args[0] === 'worktree' && args[1] === 'list') {
      const current = pruned ? [root] : [root, target];
      return current.map(directory => `worktree ${directory}`).join('\n');
    }
    if (args[0] === '-C' && args[2] === 'rev-parse') return branch;
    if (args[0] === '-C' && args[2] === 'status') return changes;
    if (args[0] === '-C' && args[2] === 'rev-list') return unmerged;
    if (args[0] === 'worktree' && args[1] === 'prune') { pruned = true; return ''; }
    throw new Error(`unexpected git ${args.join(' ')}`);
  };
  const trash = async directory => { calls.push(['trash', directory]); trashed = true; };
  const lstat = directory => {
    if (trashed) { const error = new Error('missing'); error.code = 'ENOENT'; throw error; }
    return { isDirectory: () => true };
  };
  mkdirSync(target);
  writeFileSync(path.join(target, 'README.md'), 'fixture');
  return { root, target, calls, git, trash, lstat, get trashed() { return trashed; }, get pruned() { return pruned; } };
}

test('worktree 清理預設要求乾淨並送系統回收站', async () => {
  const value = fixture();
  const report = await removeWorktree({ root: value.root, target: value.target, git: value.git, trash: value.trash, lstat: value.lstat });
  assert.equal(report.target, value.target);
  assert.equal(report.changed, false);
  assert.equal(value.trashed, true);
  assert.equal(value.pruned, true);
  assert.deepEqual(value.calls.filter(call => call[0] === 'trash'), [['trash', value.target]]);
});

test('worktree 有未提交變更時拒絕清理', async () => {
  const value = fixture({ changes: ' M src/app.js' });
  await assert.rejects(
    () => removeWorktree({ root: value.root, target: value.target, git: value.git, trash: value.trash, lstat: value.lstat }),
    /未提交或未追蹤變更/,
  );
  assert.equal(value.trashed, false);
});

test('--discard-changes 仍送回收站，不做永久刪除', async () => {
  const value = fixture({ changes: '?? notes.txt' });
  const report = await removeWorktree({ root: value.root, target: value.target, discardChanges: true, git: value.git, trash: value.trash, lstat: value.lstat });
  assert.equal(report.discarded, true);
  assert.equal(value.trashed, true);
});

test('拒絕主 worktree 與未註冊路徑', async () => {
  const value = fixture();
  await assert.rejects(
    () => removeWorktree({ root: value.root, target: value.root, git: value.git, trash: value.trash, lstat: value.lstat }),
    /拒絕移除主 worktree/,
  );
  await assert.rejects(
    () => removeWorktree({ root: value.root, target: path.join(value.root, 'other'), git: value.git, trash: value.trash, lstat: value.lstat }),
    /不是已註冊的 worktree/,
  );
});

test('dry-run 不呼叫回收或 prune', async () => {
  const value = fixture();
  const report = await removeWorktree({ root: value.root, target: value.target, dryRun: true, git: value.git, trash: value.trash, lstat: value.lstat });
  assert.equal(report.dryRun, true);
  assert.equal(value.trashed, false);
  assert.equal(value.pruned, false);
});

test('未合併 commit 只回報，不自動刪分支', async () => {
  const value = fixture({ unmerged: '2' });
  const report = await removeWorktree({ root: value.root, target: value.target, git: value.git, trash: value.trash, lstat: value.lstat });
  assert.equal(report.unmerged, 2);
  assert.equal(report.branch, 'tutorial/01-copy-id');
});
