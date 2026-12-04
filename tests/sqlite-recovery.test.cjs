'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const { DatabaseSync }=require('node:sqlite');
const { test }=require('node:test');
const { transfer }=require('../scripts/sqlite-recovery.cjs');

test('back up a live WAL database and restore a verified fresh copy without sessions',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'barhq-backup-'));
  const src=path.join(dir,'source.sqlite'),bkp=path.join(dir,'backup.sqlite'),restored=path.join(dir,'restore.sqlite');
  const db=new DatabaseSync(src);
  try{
    db.exec("PRAGMA journal_mode=WAL; CREATE TABLE users(id INTEGER PRIMARY KEY, workspace TEXT); CREATE TABLE sessions(user_id INTEGER REFERENCES users(id)); INSERT INTO users VALUES(1,'{}'); INSERT INTO sessions VALUES(1); CREATE TABLE crew_share(test INTEGER); INSERT INTO crew_share VALUES(1);");
    db.prepare('UPDATE users SET workspace=? WHERE id=1').run(JSON.stringify({events:[{name:'Crew test'}]}));
    await transfer('backup',src,bkp);
    assert.equal((await fs.stat(bkp)).mode&0o777,0o600);
    db.prepare('UPDATE users SET workspace=? WHERE id=1').run(JSON.stringify({events:[{name:'Later edit'}]}));
    await transfer('restore',bkp,restored);
    const db2=new DatabaseSync(restored,{readOnly:true}), backupDb=new DatabaseSync(bkp,{readOnly:true});
    try{
      assert.equal(JSON.parse(db2.prepare('SELECT workspace FROM users').get().workspace).events[0].name,'Crew test');
      assert.equal(db2.prepare('SELECT COUNT(*) AS n FROM sessions').get().n,0);
      assert.equal(db2.prepare('SELECT COUNT(*) AS n FROM crew_share').get().n,0);
      assert.equal(backupDb.prepare('SELECT COUNT(*) AS n FROM sessions').get().n,1);
    } finally {db2.close();backupDb.close()}
    await assert.rejects(transfer('restore',bkp,restored),/already exists/);
  } finally {db.close();await fs.rm(dir,{recursive:true,force:true})}
});
