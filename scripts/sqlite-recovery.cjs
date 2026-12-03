'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { backup, DatabaseSync } = require('node:sqlite');

async function transfer(mode, sourcePath, outputPath) {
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
        restored.exec('PRAGMA journal_mode=DELETE; DELETE FROM sessions;');
        if (tables.some(row => row.name === 'crew_share')) restored.exec('DELETE FROM crew_share;');
      }
    } finally { restored.close(); }
    await fs.chmod(candidate, 0o600);
    // Atomic installation into the same directory; an existing destination cannot be replaced.
    await fs.link(candidate, target);
  } finally { await fs.rm(temporary, { recursive: true, force: true }); }
  return target;
}

if (require.main === module) {
  const [mode, source, target, ...extra] = process.argv.slice(2);
  if (!mode || !source || !target || extra.length) {
    console.error('Usage: node scripts/sqlite-recovery.cjs backup|restore SOURCE DESTINATION');
    process.exitCode = 1;
  } else {
    transfer(mode, source, target).then(
      result => console.log(mode === 'restore' ? 'Verified restore written; sign in again.' : 'Verified SQLite backup written.', result),
      error => { console.error(error.message); process.exitCode = 1; }
    );
  }
}

module.exports = { transfer };
