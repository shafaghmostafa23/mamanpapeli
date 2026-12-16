// Student membership: in «approval» sign-up mode a student first leaves name + phone (a request);
// an admin approves it, or adds the student ahead of time. An approved number then finishes
// sign-up in the app (password, birth date, grade, field). Rows here are removed once the student
// account exists.
import type { StudentRequestDTO, PhoneState } from '@mp/shared';
import type { DB } from './db.ts';

export function migrateMembership(db: DB) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS student_requests (
      id INTEGER PRIMARY KEY,
      phone TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected
      origin TEXT NOT NULL DEFAULT 'app',       -- app (the student asked) | admin (added by the team)
      grade TEXT, field TEXT,
      mentor_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      decided_by INTEGER REFERENCES staff(id) ON DELETE SET NULL,
      decided_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
  `);
}

export interface RequestRow {
  id: number; phone: string; name: string; status: 'pending' | 'approved' | 'rejected'; origin: 'app' | 'admin';
  grade: string | null; field: string | null; mentor_id: number | null; decided_by: number | null; decided_at: string | null; created_at: string;
  mentor_name?: string | null; decider_name?: string | null;
}

export const requestByPhone = (db: DB, phone: string) => db.prepare('SELECT * FROM student_requests WHERE phone = ?').get(phone) as RequestRow | undefined;

export function phoneState(db: DB, phone: string): PhoneState {
  if (db.prepare('SELECT 1 FROM students WHERE phone = ?').get(phone)) return 'active';
  return requestByPhone(db, phone)?.status ?? 'none';
}

export const studentRequestDTO = (r: RequestRow): StudentRequestDTO => ({
  id: r.id, name: r.name, phone: r.phone, status: r.status, origin: r.origin, grade: r.grade, field: r.field,
  mentorId: r.mentor_id, mentorName: r.mentor_name ?? null, createdAt: r.created_at, decidedAt: r.decided_at, deciderName: r.decider_name ?? null,
});

export const REQUEST_SELECT = `SELECT r.*, m.name mentor_name, d.name decider_name FROM student_requests r
  LEFT JOIN staff m ON m.id = r.mentor_id LEFT JOIN staff d ON d.id = r.decided_by`;

/** staff who handle membership: Owner, Super Admin and Admins */
export const membershipStaff = (db: DB) =>
  (db.prepare("SELECT id FROM staff WHERE status = 'active' AND role IN ('Owner','Super Admin','Admin')").all() as { id: number }[]).map((r) => r.id);

/** a small in-memory limit for the public membership routes: `max` calls per `ms` per key (IP) */
export function limiter(max: number, ms: number) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    const now = Date.now();
    const a = (hits.get(key) ?? []).filter((t) => now - t < ms);
    if (a.length >= max) return hits.set(key, a), false;
    a.push(now);
    hits.set(key, a);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < ms)) hits.delete(k);
    return true;
  };
}
