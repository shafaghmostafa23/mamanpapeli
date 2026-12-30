import {openDb} from '../src/db.ts';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {digest} from '../src/ocr/checkpoint.ts';
import {publish} from '../src/storage.ts';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'mp-restore-'));
try{
  assert.ok(!process.env.MEDIA_MODE,'Run with an isolated environment');
  const source=openDb(path.join(root,'source.db'));
  const key='figures/legacy.png';
  fs.mkdirSync(path.join(root,'figures'));
  fs.writeFileSync(path.join(root,key),Buffer.from('fixture'));
  await publish(source,root,key);
  source.exec("INSERT INTO lessons(id,name) VALUES(1,'test')");
  source.prepare("INSERT INTO questions(grade,lesson_id,text,options,answer,figure) VALUES('test',1,'example','[]',1,?)").run(key);
  source.prepare('VACUUM INTO ?').run(path.join(root,'backup.db'));
  source.close();
  const temp=path.join(root,'restore');
  fs.mkdirSync(temp);
  fs.copyFileSync(path.join(root,'backup.db'),path.join(temp,'restore.db'));
  fs.cpSync(path.join(root,'figures'),path.join(temp,'figures'),{recursive:true});
  const restored=openDb(path.join(temp,'restore.db'));
  assert.equal(Object.values(restored.prepare('PRAGMA integrity_check').get() as object)[0],'ok');
  assert.equal(restored.prepare('PRAGMA foreign_key_check').all().length,0);
  const data=restored.prepare('SELECT sha FROM questions JOIN media ON media.path=questions.figure WHERE questions.id=1').get() as {sha:string};
  assert.equal(data.sha,await digest(path.join(temp,key)));
  restored.close();
  console.log('Synthetic DB and legacy media restore OK');
}finally{fs.rmSync(root,{force:true,recursive:true})}
