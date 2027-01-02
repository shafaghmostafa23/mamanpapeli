import {limits} from './policy.ts';
import { migratePush } from './push.ts';
import { migrateMembership } from './membership.ts';
import { isCombinedName, normDifficulty } from '@mp/shared';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

/**
 * Minimal SQLite surface the app uses. Two drivers implement it:
 *  - `node`   (default): Node's built-in `node:sqlite` (Node ≥ 22.13). No native addon to build or crash.
 *  - `better`: better-sqlite3 (native addon). Opt in with SQLITE_DRIVER=better.
 */
export interface Stmt {
  run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}
export interface DB {
  prepare(sql: string): Stmt;
  exec(sql: string): void;
  transaction<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R;
  close(): void;
}

const require = createRequire(import.meta.url);

function openNode(file: string): DB {
  // Silence the one-time ExperimentalWarning for node:sqlite only.
  const emit = process.emitWarning;
  process.emitWarning = ((w: string | Error, ...rest: unknown[]) => {
    if (String(typeof w === 'string' ? w : w.message).includes('SQLite')) return;
    return (emit as (...a: unknown[]) => void).call(process, w, ...rest);
  }) as typeof process.emitWarning;
  const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
  process.emitWarning = emit;
  const raw = new DatabaseSync(file);
  const cache = new Map<string, Stmt>();
  let depth = 0;
  const db: DB = {
    prepare(sql) {
      let s = cache.get(sql);
      if (!s) {
        const st = raw.prepare(sql);
        s = {
          run: (...p) => st.run(...(p as never[])) as { changes: number; lastInsertRowid: number },
          get: (...p) => st.get(...(p as never[])),
          all: (...p) => st.all(...(p as never[])),
        };
        if(cache.size>=512)cache.delete(cache.keys().next().value!);
        cache.set(sql, s);
      }
      return s;
    },
    exec: (sql) => raw.exec(sql),
    transaction(fn) {
      return (...args) => {
        const sp = 'sp' + depth;
        raw.exec(depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
        depth++;
        try {
          const r = fn(...args);
          depth--;
          raw.exec(depth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
          return r;
        } catch (e) {
          depth--;
          raw.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
          throw e;
        }
      };
    },
    close: () => raw.close(),
  };
  return db;
}

function openBetter(file: string): DB {
  const Database = require('better-sqlite3') as new (f: string) => DB;
  return new Database(file);
}

const SCHEMA = /* sql */ `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS audit_event(
 id INTEGER PRIMARY KEY,at INTEGER DEFAULT(unixepoch()),actor INTEGER,operation TEXT NOT NULL,
 request_id TEXT NOT NULL,status INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS job_event(
 id INTEGER PRIMARY KEY,job_id INTEGER NOT NULL REFERENCES pdf_imports(id) ON DELETE CASCADE,
 status TEXT NOT NULL,at INTEGER DEFAULT(unixepoch()));
CREATE INDEX IF NOT EXISTS job_history ON job_event(job_id,id);
CREATE TABLE IF NOT EXISTS media(
 path TEXT PRIMARY KEY,provider TEXT NOT NULL,object_key TEXT NOT NULL,mime TEXT NOT NULL,
 size INTEGER NOT NULL,sha TEXT NOT NULL,status TEXT NOT NULL,created_at INTEGER DEFAULT(unixepoch()));
CREATE INDEX IF NOT EXISTS media_status ON media(status,created_at);
CREATE TABLE IF NOT EXISTS pdf_checkpoint(
 import_id INTEGER NOT NULL REFERENCES pdf_imports(id) ON DELETE CASCADE,
 page INTEGER NOT NULL, identity TEXT NOT NULL, data BLOB NOT NULL, checksum TEXT NOT NULL,
 PRIMARY KEY(import_id,page));
CREATE TABLE IF NOT EXISTS worker_health(id INTEGER PRIMARY KEY,seen INTEGER NOT NULL);
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL            -- JSON
);

CREATE TABLE IF NOT EXISTS lessons (
  id       INTEGER PRIMARY KEY,
  name     TEXT NOT NULL UNIQUE,
  seconds  INTEGER NOT NULL DEFAULT 72,   -- standard seconds per question
  acc_pts  INTEGER NOT NULL DEFAULT 20,   -- accuracy points per correct answer
  spd_pts  INTEGER NOT NULL DEFAULT 10,   -- speed points per correct answer
  sort     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS chapters (
  id        INTEGER PRIMARY KEY,
  grade     TEXT NOT NULL,
  lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  sort      INTEGER NOT NULL DEFAULT 0,
  UNIQUE (grade, lesson_id, name)
);

CREATE TABLE IF NOT EXISTS topics (
  id         INTEGER PRIMARY KEY,
  chapter_id INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  sort       INTEGER NOT NULL DEFAULT 0,
  UNIQUE (chapter_id, name)
);

CREATE TABLE IF NOT EXISTS questions (
  id          INTEGER PRIMARY KEY,
  grade       TEXT NOT NULL,
  lesson_id   INTEGER NOT NULL REFERENCES lessons(id),
  chapter_id  INTEGER REFERENCES chapters(id) ON DELETE SET NULL,
  topic_id    INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  text        TEXT NOT NULL,
  statements  TEXT NOT NULL DEFAULT '[]',  -- JSON string[]
  options     TEXT NOT NULL,               -- JSON (string | [num,den])[4]
  cols        INTEGER,
  answer      INTEGER NOT NULL CHECK (answer BETWEEN 0 AND 3),
  explanation TEXT,
  figure      TEXT,                         -- uploads path
  source      TEXT,
  year        TEXT,
  difficulty  TEXT,
  pdf_import  INTEGER REFERENCES pdf_imports(id) ON DELETE SET NULL,
  status      TEXT NOT NULL DEFAULT 'approved',
  created_by  INTEGER,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS q_grade_lesson ON questions(grade, lesson_id);
CREATE INDEX IF NOT EXISTS q_created_id ON questions(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS q_grade_created_id ON questions(grade, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS q_lesson_created_id ON questions(lesson_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS q_chapter_created_id ON questions(chapter_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS q_topic ON questions(topic_id);
CREATE INDEX IF NOT EXISTS q_pdf_import ON questions(pdf_import);

CREATE TABLE IF NOT EXISTS staff (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL DEFAULT '',
  phone      TEXT NOT NULL UNIQUE,
  pass_hash  TEXT,
  role       TEXT NOT NULL,
  title      TEXT NOT NULL DEFAULT '',
  tg         TEXT NOT NULL DEFAULT '',
  bale       TEXT NOT NULL DEFAULT '',
  photo      TEXT,
  access     TEXT NOT NULL,                -- JSON {bank,app,team}
  scope      TEXT NOT NULL DEFAULT 'assigned',
  fields     TEXT NOT NULL DEFAULT '[]',
  status     TEXT NOT NULL DEFAULT 'invited',
  token_ver  INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS students (
  id         INTEGER PRIMARY KEY,
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  phone      TEXT NOT NULL UNIQUE,
  pass_hash  TEXT NOT NULL,
  birth      TEXT,                          -- jalali yyyy/mm/dd
  grade      TEXT NOT NULL,
  field      TEXT NOT NULL,
  school     TEXT NOT NULL DEFAULT '',
  mentor_id  INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  avatar     TEXT,
  token_ver  INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS exams (
  id          INTEGER PRIMARY KEY,
  student_id  INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  goal        TEXT NOT NULL DEFAULT '',
  grade_label TEXT NOT NULL,
  grades      TEXT NOT NULL,                -- JSON string[]
  lessons     TEXT NOT NULL,                -- JSON string[]
  chapter     TEXT,
  topic       TEXT,
  filters     TEXT,                         -- JSON
  n           INTEGER NOT NULL,
  std         INTEGER NOT NULL,             -- seconds
  min_time    INTEGER NOT NULL DEFAULT 300,
  status      TEXT NOT NULL DEFAULT 'ready',   -- ready | running | finished
  elapsed     INTEGER NOT NULL DEFAULT 0,
  c INTEGER, w INTEGER, b INTEGER,
  acc_pts INTEGER, spd_pts INTEGER, avg_weight REAL,
  msg         TEXT,                          -- JSON tier message
  hidden      INTEGER NOT NULL DEFAULT 0,    -- removed from the student's history
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  started_at  TEXT,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS exams_student ON exams(student_id, status);

CREATE TABLE IF NOT EXISTS exam_items (
  exam_id     INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  idx         INTEGER NOT NULL,
  question_id INTEGER NOT NULL REFERENCES questions(id),
  answer      INTEGER,
  PRIMARY KEY (exam_id, idx)
);

CREATE INDEX IF NOT EXISTS exam_items_question ON exam_items(question_id);
CREATE INDEX IF NOT EXISTS q_source ON questions(source);

CREATE TABLE IF NOT EXISTS messages (
  id          INTEGER PRIMARY KEY,
  student_id  INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  staff_id    INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  from_student INTEGER NOT NULL,
  text        TEXT NOT NULL,
  read_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS msg_student ON messages(student_id, id);

CREATE TABLE IF NOT EXISTS profile_requests (
  id          INTEGER PRIMARY KEY,
  student_id  INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'pending',
  note        TEXT NOT NULL DEFAULT '',
  changes     TEXT NOT NULL,                -- JSON ProfileChange[]
  reason      TEXT,
  reviewer_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  reviewed_at TEXT
);

CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  icon       TEXT NOT NULL,
  read       INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS assets (
  id         INTEGER PRIMARY KEY,
  slot       TEXT NOT NULL,
  name       TEXT NOT NULL,
  path       TEXT,                          -- NULL for the bundled default
  mime       TEXT NOT NULL DEFAULT '',
  size       INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS asset_live (
  slot     TEXT PRIMARY KEY,
  asset_id INTEGER NOT NULL REFERENCES assets(id)
);

CREATE TABLE IF NOT EXISTS pdf_imports (
  id         INTEGER PRIMARY KEY,
  file       TEXT NOT NULL,
  path       TEXT NOT NULL,
  status     TEXT NOT NULL,                 -- queued | processing | cancelling | cancelled | extracted | rejected | committed | failed
  items      TEXT NOT NULL DEFAULT '[]',    -- JSON extracted questions
  meta       TEXT NOT NULL DEFAULT '{}',    -- JSON: grade, lesson, pages, OCR progress per page
  ocr        TEXT NOT NULL DEFAULT '[]',    -- JSON: OCR text per page
  error      TEXT,
  created_by INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS pdf_import_status_id ON pdf_imports(status, id);
CREATE INDEX IF NOT EXISTS pdf_import_owner_status_id ON pdf_imports(created_by, status, id);

CREATE TABLE IF NOT EXISTS comp_groups (
  id     INTEGER PRIMARY KEY,
  name   TEXT NOT NULL,
  grade  TEXT NOT NULL,
  field  TEXT NOT NULL,
  league TEXT NOT NULL DEFAULT 'لیگ یاقوت'
);
CREATE TABLE IF NOT EXISTS comp_members (
  group_id   INTEGER NOT NULL REFERENCES comp_groups(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL UNIQUE REFERENCES students(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, student_id)
);
`;

export function openDb(file: string, worker = false): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const driver = process.env.SQLITE_DRIVER ?? 'node';
  const db = driver === 'better' ? openBetter(file) : openNode(file);
  db.exec('PRAGMA busy_timeout = '+limits.lock);
  db.exec('PRAGMA recursive_triggers = ON');
  if (worker) {
    db.exec('PRAGMA foreign_keys = ON');
    db.prepare('SELECT attempts FROM pdf_imports LIMIT 0').all();
    return db;
  }
  db.exec(SCHEMA);
  migrate(db);
  // Defense in depth: no SQL DELETE from the question bank, including accidental app mutations.
  db.exec(`CREATE TRIGGER IF NOT EXISTS protect_questions_delete BEFORE DELETE ON questions
    BEGIN SELECT RAISE(ABORT, 'Permanent question deletion is disabled'); END;`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS job_start AFTER INSERT ON pdf_imports BEGIN
     INSERT INTO job_event(job_id,status) VALUES(NEW.id,NEW.status);
   END;
   CREATE TRIGGER IF NOT EXISTS job_change AFTER UPDATE OF status ON pdf_imports
   WHEN NEW.status<>OLD.status BEGIN
     INSERT INTO job_event(job_id,status) VALUES(NEW.id,NEW.status);
   END;`);
  // Writes to exams, audit, worker heartbeat and OCR progress must not evict curriculum caches.
  db.exec(`CREATE TABLE IF NOT EXISTS curriculum_revision(
      id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL);
    INSERT OR IGNORE INTO curriculum_revision VALUES(1,0);`);
  for(const table of ['questions','lessons','chapters','topics','settings','assets','asset_live']){
    for(const event of ['INSERT','DELETE','UPDATE']){
      const columns=event==='UPDATE' && table==='questions'
        ? ' OF id,status,kind,grade,lesson_id,chapter_id,topic_id,difficulty,source,years,fields' : '';
      db.exec(`CREATE TRIGGER IF NOT EXISTS curriculum_${table}_${event}
        AFTER ${event}${columns} ON ${table}
        BEGIN UPDATE curriculum_revision SET revision=revision+1 WHERE id=1; END;`);
    }
  }
  migratePush(db);
  migrateMembership(db);
  return db;
}

/** Idempotent upgrades of databases created by earlier versions. */
function migrate(db: DB) {
  // The previous release already ran the legacy rewrites when it created this table.
  const upgraded=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pdf_id_floor'").get();
  const cols = (t: string) => new Set((db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
  const add = (t: string, col: string, def: string): boolean => {
    if (cols(t).has(col)) return false;
    db.exec(`ALTER TABLE ${t} ADD COLUMN ${col} ${def}`);
    return true;
  };
  add('questions', 'kind', "TEXT NOT NULL DEFAULT 'mcq'"); // mcq | desc
  add('questions','stem_v1','TEXT');
  db.exec(`CREATE INDEX IF NOT EXISTS question_stem ON questions(kind,stem_v1);
    CREATE TRIGGER IF NOT EXISTS invalidate_stem AFTER UPDATE OF text ON questions
      WHEN OLD.text IS NOT NEW.text
      BEGIN UPDATE questions SET stem_v1=NULL WHERE id=NEW.id; END;`);
  add('questions', 'answer_text', 'TEXT'); // descriptive model answer
  add('questions', 'seconds', 'INTEGER'); // descriptive solve time
  add('exams', 'kind', "TEXT NOT NULL DEFAULT 'mcq'");
  add('exams', 'per', 'TEXT'); // JSON LessonPick[]
  add('exams', 'mode', "TEXT NOT NULL DEFAULT 'timed'"); // timed | practice (mcq)
  add('lessons', 'fields', "TEXT NOT NULL DEFAULT '[]'"); // JSON string[]; [] = every field
  add('students', 'avatar_crop', 'TEXT'); // JSON AvatarCrop
  add('pdf_imports', 'attempts', 'INTEGER NOT NULL DEFAULT 0');
  add('pdf_imports', 'fingerprint', 'TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS pdf_turns (owner INTEGER PRIMARY KEY, turn INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS pdf_owner_id ON pdf_imports(created_by, id DESC);`);
  add('pdf_imports', 'ocr', "TEXT NOT NULL DEFAULT '[]'"); // JSON OCR text per page
  add('questions', 'fields', "TEXT NOT NULL DEFAULT '[]'"); // JSON string[]; [] = every field
  // several years per question (JSON string[], newest first); `year` keeps the newest for old readers
  add('questions', 'years', "TEXT NOT NULL DEFAULT '[]'");
  if(!upgraded)db.exec("UPDATE questions SET years = json_array(year) WHERE years = '[]' AND year IS NOT NULL AND year <> ''");
  db.exec('CREATE INDEX IF NOT EXISTS q_kind ON questions(kind); CREATE INDEX IF NOT EXISTS q_status_kind ON questions(status, kind)');
  // where each picture cut from a PDF came from, so the admin can cut it again (bigger or smaller)
  db.exec(`CREATE TABLE IF NOT EXISTS pdf_crops (
    path TEXT PRIMARY KEY, import_id INTEGER NOT NULL, page INTEGER NOT NULL,
    x REAL NOT NULL, y REAL NOT NULL, x2 REAL NOT NULL, y2 REAL NOT NULL)`);
  // Never let a stale browser tab act on a new PDF with the last deleted id.
  db.exec(`CREATE TABLE IF NOT EXISTS pdf_id_floor (singleton INTEGER PRIMARY KEY CHECK(singleton=1), last_id INTEGER NOT NULL);
    INSERT OR IGNORE INTO pdf_id_floor VALUES (1,0);
    CREATE TABLE IF NOT EXISTS pdf_cleanup (import_id INTEGER PRIMARY KEY, paths TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS pdf_crop_import ON pdf_crops(import_id);
    CREATE INDEX IF NOT EXISTS q_pdf_import ON questions(pdf_import);`);
  if(upgraded)return;
  // five difficulty levels → three
  db.exec(`UPDATE questions SET difficulty = CASE
      WHEN difficulty IN ('آسان','نسبتاً ساده','نسبتاً آسان') THEN 'ساده'
      WHEN difficulty IN ('نسبتاً دشوار','نسبتاً سخت','دشوار','خیلی سخت') THEN 'سخت'
      ELSE difficulty END
    WHERE difficulty IN ('آسان','نسبتاً ساده','نسبتاً آسان','نسبتاً دشوار','نسبتاً سخت','دشوار','خیلی سخت')`);
  // any other spelling («نسبتا دشوار», «نسبتاً‌سخت»…) → one of the three levels
  for (const r of db.prepare("SELECT DISTINCT difficulty d FROM questions WHERE difficulty IS NOT NULL AND difficulty NOT IN ('ساده','متوسط','سخت')").all() as { d: string }[])
    db.prepare('UPDATE questions SET difficulty = ? WHERE difficulty = ?').run(normDifficulty(r.d), r.d);
  // «ترکیبی» topics / «ترکیب کتاب درسی» chapters are built by the app now: their questions stay,
  // a combined chapter's go back to the whole book and a combined topic's to its chapter
  const comb = (t: 'chapters' | 'topics') => (db.prepare(`SELECT id, name FROM ${t}`).all() as { id: number; name: string }[]).filter((r) => isCombinedName(r.name)).map((r) => r.id);
  for (const id of comb('topics')) {
    db.prepare('UPDATE questions SET topic_id = NULL WHERE topic_id = ?').run(id);
    db.prepare('DELETE FROM topics WHERE id = ?').run(id);
  }
  for (const id of comb('chapters')) {
    db.prepare('UPDATE questions SET chapter_id = NULL, topic_id = NULL WHERE chapter_id = ?').run(id);
    db.prepare('DELETE FROM chapters WHERE id = ?').run(id);
  }
  // formulas imported earlier sat on their own line: put the small ones back inside the sentence
  const rows = db.prepare("SELECT id, text, statements, options FROM questions WHERE text LIKE '%[[img:%' OR statements LIKE '%[[img:%' OR options LIKE '%[[img:%'").all() as { id: number; text: string; statements: string; options: string }[];
  const upd = db.prepare('UPDATE questions SET text = ?, statements = ?, options = ? WHERE id = ?');
  for (const r of rows) {
    const t = inlineFormulas(r.text);
    const st = inlineFormulas(r.statements);
    const op = inlineFormulas(r.options);
    if (t !== r.text || st !== r.statements || op !== r.options) upd.run(t, st, op, r.id);
  }
}

/** «…\n[[img:a|w|h]]\n…» → «… [[img:a|w|h]] …» for pictures no taller than a formula (≤ 90 px) */
export function inlineFormulas(s: string): string {
  return s.replace(/(?:\\n|\n)*[ ]*(\[\[img:[^|\]\s]+\|\d+\|(\d+)(?:\|tex=[^\]\s]*)?\]\])[ ]*(?:\\n|\n)*/g, (m, tok: string, h: string, off: number, all: string) => {
    if (Number(h) > 90) return m;
    const before = all.slice(0, off), after = all.slice(off + m.length);
    const lead = before === '' || /["\[]$/.test(before) ? '' : ' ';
    const trail = after === '' || /^["\],]/.test(after) ? '' : ' ';
    return lead + tok + trail;
  });
}

export const j = <T>(s: string | null | undefined, fallback: T): T => {
  if (s == null) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};
export const nowIso = () => new Date().toISOString();
