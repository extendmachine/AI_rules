import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (name) => readFileSync(join(root, name), 'utf8');
const manifest = JSON.parse(read('rules/source.json'));
const source = execFileSync('git', ['merge-base', 'HEAD', 'main'], { cwd: root, encoding: 'utf8' }).trim();
console.log(`Source-Main-Commit: ${source}`);

test('test-only checks run on test_main without business differences', () => {
  assert.equal(execFileSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' }).trim(), 'test_main');
  const diff = execFileSync('git', ['diff', '--name-only', source, 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  assert.ok(!diff || diff.split('\n').every((p) => p.startsWith('.checks/')));
});

test('manifest matches the complete public rules directory', () => {
  const actual = readdirSync(join(root, 'rules'), { withFileTypes: true }).filter((f) => f.isFile() && !f.name.startsWith('.')).map((f) => `rules/${f.name}`).sort();
  assert.deepEqual(actual, [...manifest.managed_files].sort());
  assert.equal(new Set(manifest.managed_files).size, manifest.managed_files.length);
  assert.ok(manifest.managed_files.every((p) => p.startsWith('rules/') && !p.includes('..')));
  assert.equal(manifest.repository, 'https://github.com/extendmachine/AI_rules.git');
  assert.equal(manifest.branch, 'main');
  assert.equal(manifest.check_interval_days, 7);
  for (const p of manifest.retired_files) assert.equal(existsSync(join(root, p)), false);
});

test('project rules are discoverable and excluded from every public update list', () => {
  assert.deepEqual(manifest.protected_paths, ['rules/project/']);
  const protectedRoot = resolve(root, 'rules/project');
  const publicPaths = [...manifest.managed_files, ...manifest.retired_files, ...manifest.entry_files];
  for (const name of publicPaths) {
    const path = resolve(root, name);
    assert.ok(path !== protectedRoot && !path.startsWith(`${protectedRoot}/`) && !protectedRoot.startsWith(`${path}/`), name);
  }
  for (const name of ['AGENTS.md', 'rules/README.md', 'rules/06-goal-todo-docs.md', 'rules/18-rules-update.md']) {
    assert.ok(read(name).includes('rules/project/README.md'), name);
  }
  for (const name of ['README.md', 'rules/16-project-template-bootstrap.md', 'rules/project/README.md']) {
    assert.ok(read(name).includes('索引缺失'), name);
  }
  assert.ok(read('rules/18-rules-update.md').includes('不能通过移除 protected_paths 字段取消保护'));
  assert.ok(read('rules/18-rules-update.md').includes('内容哈希'));
  assert.ok(read('rules/06-goal-todo-docs.md').includes('正常维护并提交项目 Git'));
  assert.equal(spawnSync('git', ['check-ignore', '-q', 'rules/project/README.md'], { cwd: root }).status, 1);
});

test('version, routing and source metadata agree', () => {
  const version = read('VERSION').trim();
  assert.equal(version, manifest.version);
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.ok(read('rules/README.md').includes(`规范版本：\`${version}\``));
  const routes = [...read('rules/README.md').matchAll(/`(\d{2}-[^`]+\.md)`/g)].map((m) => m[1]);
  assert.equal(routes.length, 18);
  for (const route of routes) assert.ok(existsSync(join(root, 'rules', route)));
  assert.ok(read('CHANGELOG.md').includes(`## ${version}`));
});

test('Markdown fences and HTML local links are valid', () => {
  const files = [...manifest.managed_files.filter((p) => p.endsWith('.md')), 'rules/project/README.md', 'AGENTS.md', 'CLAUDE.md', 'README.md', 'FINAL_GOAL.md', 'TODO.md', 'AI_TASKS.md'];
  for (const name of files) assert.equal((read(name).match(/^\s*```/gm) || []).length % 2, 0, name);
  for (const name of ['index.html', 'api-interfaces.html', 'references.html']) {
    const html = read(`docs/${name}`);
    for (const match of html.matchAll(/href="([^"]+)"/g)) {
      if (!/^(https?:|#)/.test(match[1])) assert.ok(existsSync(resolve(root, 'docs', match[1])), match[1]);
    }
    assert.ok(html.includes(`版本 ${manifest.version}`), name);
    assert.equal((html.match(/<footer\b/g) || []).length, 1, name);
    assert.ok(html.indexOf('<footer') > html.indexOf('</main>'), name);
  }
});

test('platform-specific packaging is retired, not an active rule', () => {
  const files = [
    'AGENTS.md', 'CLAUDE.md', 'README.md', 'FINAL_GOAL.md', 'rules/project/README.md',
    ...manifest.managed_files.filter((p) => p.endsWith('.md')),
    ...readdirSync(join(root, 'docs')).filter((p) => p.endsWith('.html')).map((p) => `docs/${p}`),
  ];
  for (const file of files) assert.doesNotMatch(read(file), /clawtask|旧平台打包|部署品牌标识/i, file);
  assert.ok(!existsSync(join(root, 'rules.zip')));
  for (const file of ['rules/17-clawtask-project-packaging.md', 'rules/clawtask-package-skill-v2.zip']) {
    assert.ok(manifest.retired_files.includes(file) && !manifest.managed_files.includes(file));
  }
  const deploy = read('rules/10-database-deploy-rollback.md');
  assert.match(deploy, /自主选择并验证打包方案/);
  assert.match(deploy, /产出包不等于批准发布/);
});

test('active workflow excludes obsolete branch and reading requirements', () => {
  const active = ['AGENTS.md', 'README.md', 'FINAL_GOAL.md', ...manifest.managed_files.filter((p) => p.endsWith('.md'))].map(read).join('\n');
  for (const phrase of ['不得直接在 `main` 开发', '每个微服务使用自己的分支和提交', '每次修改代码前，必须先阅读', '必须先完整读取']) assert.ok(!active.includes(phrase), phrase);
  for (const branch of ['main', 'test_main', 'release']) assert.ok(read('rules/04-git-branching-by-service.md').includes(branch));
  assert.ok(read('rules/12-frontend-backend-api-docs.md').includes('自主判定'));
  assert.ok(read('rules/05-local-secrets-security.md').includes('只有登录凭据、密钥、token、密码等访问控制信息属于敏感内容'));
});

test('test-only materials stay off the delivery branch even when used as evidence', () => {
  const validation = read('rules/09-human-validation-and-scope.md');
  assert.match(validation, /脚本.*夹具.*假数据.*只能在 `test_main` 工作区创建/);
  assert.match(validation, /包括其忽略目录/);
  assert.match(validation, /正式运行所必需的脚本或初始化数据不是测试内容/);
  assert.match(validation, /验证截图、结果文件等产物留在测试工作区/);
  assert.match(validation, /候选 SHA 和测试提交 SHA/);
  assert.match(validation, /main 内可以直接运行现有只读检查/);
  const review = read('rules/02-git-review-before-commit.md');
  assert.match(review, /待提交差异及待推送提交/);
  assert.match(review, /不得只追加一次删除提交后照常推送/);
  assert.match(read('AGENTS.md'), /不以功能验证证据为由提交到 `main`/);
});

test('sensitive directories and generated archives remain excluded', () => {
  for (const p of ['local-secrets/x.json', 'logs/a.log', 'rules.zip', '.rules-sync.json', '.worktrees/test_main/x', '.cache/x']) {
    assert.equal(spawnSync('git', ['check-ignore', '-q', p], { cwd: root }).status, 0, p);
  }
  const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n');
  assert.ok(!tracked.some((p) => /^(local-secrets|logs|\.cache|\.worktrees)\//.test(p)));
});

function fixture(run) {
  const cache = join(root, '.cache');
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, 'version-check-'));
  mkdirSync(join(dir, 'scripts'));
  mkdirSync(join(dir, 'docs'));
  cpSync(join(root, 'scripts/sync-docs-version.mjs'), join(dir, 'scripts/sync-docs-version.mjs'));
  writeFileSync(join(dir, 'VERSION'), '0.1.2\n');
  for (const name of ['index.html', 'api-interfaces.html', 'references.html']) {
    writeFileSync(join(dir, 'docs', name), '<body>keep<!-- project-version:start -->old<!-- project-version:end -->tail</body>');
  }
  const exec = (...args) => spawnSync(process.execPath, [join(dir, 'scripts/sync-docs-version.mjs'), ...args], { cwd: root, encoding: 'utf8' });
  try { run(dir, exec); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('footer sync is read-only in check mode and idempotent in write mode', () => fixture((dir, exec) => {
  const p = join(dir, 'docs/index.html');
  const before = readFileSync(p, 'utf8');
  assert.equal(exec('--check').status, 1);
  assert.equal(readFileSync(p, 'utf8'), before);
  assert.equal(exec().status, 0);
  const after = readFileSync(p, 'utf8');
  assert.ok(after.includes('版本 0.1.2'));
  assert.ok(after.startsWith('<body>keep'));
  assert.ok(after.endsWith('tail</body>'));
  assert.equal(exec('--check').status, 0);
  assert.equal(exec().status, 0);
  assert.equal(readFileSync(p, 'utf8'), after);
}));

test('invalid versions and arguments fail without changing pages', () => fixture((dir, exec) => {
  const p = join(dir, 'docs/index.html');
  const before = readFileSync(p, 'utf8');
  for (const version of ['01.2.3', '0.1', '<script>', '1.2.3-extra']) {
    writeFileSync(join(dir, 'VERSION'), version);
    assert.notEqual(exec().status, 0);
    assert.equal(readFileSync(p, 'utf8'), before);
  }
  assert.notEqual(exec('--unknown').status, 0);
}));

test('malformed later page fails preflight before any earlier writes', () => fixture((dir, exec) => {
  const first = join(dir, 'docs/index.html');
  const before = readFileSync(first, 'utf8');
  writeFileSync(join(dir, 'docs/references.html'), '<body>missing markers</body>');
  assert.notEqual(exec().status, 0);
  assert.equal(readFileSync(first, 'utf8'), before);
}));
