import { execFileSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repository = fileURLToPath(new URL('..', import.meta.url));

/** Run git and return stdout without the trailing newline. */
function gitOutput(args, root) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
}

/** Move a directory to the system trash; never fall back to permanent deletion. */
async function trashFolder(directory) {
  const { default: trash } = await import('trash');
  await trash(directory, { glob: false });
  try {
    lstatSync(directory);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error('回收操作未完成，原始目錄仍存在');
}

function normalized(value) {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function registeredWorktrees(root, git) {
  return git(['worktree', 'list', '--porcelain'], root)
    .split(/\r?\n/)
    .filter(line => line.startsWith('worktree '))
    .map(line => path.resolve(line.slice('worktree '.length)));
}

/**
 * Remove a registered Git worktree through the system trash.
 *
 * @param {object} options - target path, root repository, dry-run and injected dependencies.
 * @returns {Promise<object>} target, branch, status and whether changes were discarded.
 */
export async function removeWorktree({ root = repository, target, discardChanges = false, dryRun = false, git = gitOutput, trash = trashFolder, lstat = lstatSync } = {}) {
  if (!target) throw new Error('缺少 --path');
  if (typeof git !== 'function' || typeof trash !== 'function' || typeof lstat !== 'function') throw new Error('注入的 git／trash／lstat 必須是函式');

  const worktreeRoot = path.resolve(root);
  const worktreeTarget = path.resolve(target);
  if (normalized(worktreeRoot) === normalized(worktreeTarget)) throw new Error('拒絕移除主 worktree');
  if (!lstat(worktreeTarget).isDirectory()) throw new Error('worktree 路徑不是目錄');

  const registered = registeredWorktrees(worktreeRoot, git).map(normalized);
  if (!registered.includes(normalized(worktreeTarget))) throw new Error('路徑不是已註冊的 worktree');

  const branch = git(['-C', worktreeTarget, 'rev-parse', '--abbrev-ref', 'HEAD'], worktreeRoot);
  const changes = git(['-C', worktreeTarget, 'status', '--porcelain'], worktreeRoot);
  const lines = changes ? changes.split(/\r?\n/) : [];
  if (lines.length && !discardChanges) {
    throw new Error(`worktree 有未提交或未追蹤變更：\n${lines.join('\n')}\n請先 commit／保存 patch，或明確加上 --discard-changes（仍會送回收站）`);
  }

  let unmerged = 0;
  if (branch !== 'HEAD') {
    try {
      unmerged = Number(git(['-C', worktreeRoot, 'rev-list', '--count', `main..${branch}`], worktreeRoot)) || 0;
    } catch {
      unmerged = 0;
    }
  }

  const report = { target: worktreeTarget, branch, changed: lines.length > 0, discarded: lines.length > 0 && discardChanges, unmerged, dryRun };
  if (dryRun) return report;

  await trash(worktreeTarget);
  try {
    lstat(worktreeTarget);
    throw new Error('回收操作未完成，原始目錄仍存在');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  git(['worktree', 'prune'], worktreeRoot);
  const remaining = registeredWorktrees(worktreeRoot, git).map(normalized);
  if (remaining.includes(normalized(worktreeTarget))) throw new Error('目錄已回收，但 Git worktree metadata 仍存在；請手動執行 git worktree prune');
  return report;
}

async function main() {
  const args = process.argv.slice(2);
  let target;
  let discardChanges = false;
  let dryRun = false;
  for (let index = 0; index < args.length; index++) {
    switch (args[index]) {
      case '--path':
        target = args[++index];
        if (!target) throw new Error('--path 需要一個值');
        break;
      case '--discard-changes':
        discardChanges = true;
        break;
      case '--dry-run':
        dryRun = true;
        break;
      default:
        throw new Error(`未知參數：${args[index]}\n用法：node scripts/remove-worktree.mjs --path <worktree> [--discard-changes] [--dry-run]`);
    }
  }
  const report = await removeWorktree({ target, discardChanges, dryRun });
  console.log(`worktree: ${report.target}`);
  console.log(`branch:   ${report.branch}`);
  if (report.changed) console.log(`changes:  ${report.discarded ? '已確認丟棄，仍會送回收站' : '無'}`);
  if (report.unmerged > 0) console.log(`commits:  ${report.unmerged} 個未合併 commit；分支會保留`);
  if (dryRun) {
    console.log('dry run: no files moved');
    return;
  }
  console.log('moved to the system trash.');
  console.log('worktree metadata pruned.');
  if (report.branch !== 'HEAD') console.log(`after merging, delete the branch with: git branch -d ${report.branch}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(`[worktree] ${error.message}`);
    process.exitCode = 1;
  });
}
