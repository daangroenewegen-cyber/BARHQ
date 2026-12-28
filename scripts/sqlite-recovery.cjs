'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { backup, DatabaseSync } = require('node:sqlite');

const exportFileLimit = 16_000_000;
const workspaceCollections = ['clients', 'equipment', 'events', 'invoices', 'recipes', 'stock', 'team'];

async function readWorkspaceExport(exportPath) {
  const file = await fs.open(exportPath, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size === 0 || stat.size > exportFileLimit) {
      throw new Error('Choose a nonempty BarHQ workspace JSON export under 16 MB.');
    }
    const content = await file.readFile('utf8');
    if (Buffer.byteLength(content) > exportFileLimit) throw new Error('Workspace export exceeds 16 MB.');
    let data;
    try { data = JSON.parse(content); } catch { throw new Error('Workspace export is not valid JSON.'); }
    if (typeof data?.exportedAt !== 'string' || !Number.isFinite(Date.parse(data.exportedAt)) ||
        !data.workspace || typeof data.workspace !== 'object' || Array.isArray(data.workspace)) {
      throw new Error('Choose a file created by BarHQ Settings → Export JSON.');
    }
    return data.workspace;
  } finally { await file.close(); }
}

function recoverAccount(db, workspace) {
  const accounts = db.prepare('SELECT id, status, trial_end, workspace, version FROM users LIMIT 2').all();
  if (accounts.length !== 1) throw new Error('The recovery template must contain one unused BarHQ account.');
  const account = accounts[0];
  let initial;
  try { initial = JSON.parse(account.workspace); } catch { throw new Error('Invalid recovery template workspace.'); }
  if (account.version !== 0 || initial?.sequence !== 1 ||
      !workspaceCollections.every(key => Array.isArray(initial[key]) && initial[key].length === 0)) {
    throw new Error('The recovery template account must be unused and empty.');
  }
  if (account.status !== 'test-active' && (account.status !== 'trial' || account.trial_end <= Date.now())) {
    throw new Error('Create a fresh recovery account before restoring this export.');
  }

  const { validateWorkspaceSnapshot } = require('../server.js');
  validateWorkspaceSnapshot(workspace, account);
  db.prepare('UPDATE users SET workspace=?, version=version+1 WHERE id=?').run(JSON.stringify(workspace), account.id);
}

async function transfer(mode, sourcePath, outputPath, workspace) {
  if (!['backup', 'restore'].includes(mode)) throw new Error('Choose backup or restore.');
  const source = path.resolve(sourcePath);
  const target = path.resolve(outputPath);
  if (source === target) throw new Error('Source and destination must be different.');
  const input = await fs.stat(source);
  if (!input.isFile()) throw new Error('Source must be a SQLite file.');
  if (input.size === 0) throw new Error('Source SQLite file is empty.');
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    try {
      await fs.lstat(target + suffix);
      throw new Error('Destination or a SQLite sidecar already exists. Supply a fresh path.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  const temporary = await fs.mkdtemp(path.join(path.dirname(target), '.barhq-recovery-'));
  const candidate = path.join(temporary, 'barhq.sqlite');
  try {
    const sourceDb = new DatabaseSync(source, { readOnly: true });
    try { await backup(sourceDb, candidate); } finally { sourceDb.close(); }
    const restored = new DatabaseSync(candidate);
    try {
      const tables = restored.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
      if (!['users', 'sessions'].every(name => tables.some(row => row.name === name))) {
        throw new Error('Not a BarHQ workspace database.');
      }
      const check = restored.prepare('PRAGMA integrity_check').all();
      if (check.length !== 1 || Object.values(check[0])[0] !== 'ok') throw new Error('SQLite integrity check failed.');
      if (restored.prepare('PRAGMA foreign_key_check').all().length) throw new Error('SQLite foreign key check failed.');
      if (mode === 'restore') {
        restored.exec('PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE;');
        if (workspace !== undefined) recoverAccount(restored, workspace);
        restored.exec('DELETE FROM sessions;');
        if (tables.some(row => row.name === 'crew_share')) restored.exec('DELETE FROM crew_share;');
        restored.exec('COMMIT;');
      }
    } finally { restored.close(); }
    await fs.chmod(candidate, 0o600);
    // Atomic installation into the same directory; an existing destination cannot be replaced.
    await fs.link(candidate, target);
  } finally { await fs.rm(temporary, { recursive: true, force: true }); }
  return target;
}

async function restoreWorkspace(exportPath, templatePath, outputPath) {
  const workspace = await readWorkspaceExport(exportPath);
  return transfer('restore', templatePath, outputPath, workspace);
}

async function run([mode, ...files]) {
  if (mode === 'restore-workspace' && files.length === 3) {
    const result = await restoreWorkspace(...files);
    console.log('Verified workspace copy written. Sign in with the recovery account.', result);
  } else if (['backup', 'restore'].includes(mode) && files.length === 2) {
    const result = await transfer(mode, ...files);
    console.log(mode === 'restore' ? 'Verified restore written. Sign in again.' : 'Verified SQLite backup written.', result);
  } else {
    throw new Error('Usage:\n  node scripts/sqlite-recovery.cjs backup|restore SOURCE DESTINATION\n  node scripts/sqlite-recovery.cjs restore-workspace EXPORT_JSON EMPTY_ACCOUNT_DB DESTINATION');
  }
}

if (require.main === module) {
  run(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { transfer, restoreWorkspace };
