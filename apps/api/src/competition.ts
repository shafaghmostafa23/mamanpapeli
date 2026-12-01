// Competition groups and weekly leaderboards (Saturday → Friday).
// History is computed from finished exams, so every past week can be shown without snapshots.
import { jText, toJalali, type CompWeek, type LeaderRow } from '@mp/shared';
import type { DB } from './db.ts';
import type { StudentRow } from './core.ts';
import { avatarCrop, uploadUrl } from './repo.ts';

/** Saturday-to-Friday week containing `now`. */
export function weekRange(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const back = (d.getDay() + 1) % 7; // Saturday = 0
  const from = new Date(d.getTime() - back * 864e5);
  const to = new Date(from.getTime() + 6 * 864e5);
  return { from, to, daysLeft: Math.max(0, Math.round((to.getTime() - d.getTime()) / 864e5)) };
}
export const shortDate = (d: Date) => jText(toJalali(d)).split(' ').slice(0, 2).join(' ');

export interface Group { key: string; name: string; members: StudentRow[] }

/** The student's group: an admin-made group, or everyone of the same grade and field. */
export function groupOf(db: DB, s: StudentRow): Group {
  const g = db.prepare('SELECT g.* FROM comp_groups g JOIN comp_members m ON m.group_id = g.id WHERE m.student_id = ?').get(s.id) as { id: number; name: string } | undefined;
  if (g) return groupByKey(db, 'g:' + g.id)!;
  return groupByKey(db, 'gf:' + s.grade + '|' + s.field)!;
}

export function groupByKey(db: DB, key: string): Group | null {
  if (key.startsWith('g:')) {
    const id = Number(key.slice(2));
    const g = db.prepare('SELECT * FROM comp_groups WHERE id = ?').get(id) as { id: number; name: string } | undefined;
    if (!g) return null;
    const members = db.prepare('SELECT s.* FROM students s JOIN comp_members m ON m.student_id = s.id WHERE m.group_id = ? ORDER BY s.id').all(id) as StudentRow[];
    return { key, name: g.name, members };
  }
  if (key.startsWith('gf:')) {
    const [grade, field] = key.slice(3).split('|') as [string, string];
    // students in an admin-made group compete there, not in the grade/field group
    const members = db
      .prepare('SELECT * FROM students WHERE grade = ? AND field = ? AND id NOT IN (SELECT student_id FROM comp_members) ORDER BY id')
      .all(grade, field) as StudentRow[];
    return { key, name: grade + ' ' + field, members };
  }
  return null;
}

/** Every group the admin can look at: admin-made groups + grade/field groups that have students. */
export function allGroups(db: DB): { key: string; name: string; size: number }[] {
  const made = (db.prepare('SELECT g.id, g.name, (SELECT COUNT(*) FROM comp_members m WHERE m.group_id = g.id) n FROM comp_groups g ORDER BY g.id').all() as { id: number; name: string; n: number }[]).map(
    (g) => ({ key: 'g:' + g.id, name: g.name, size: g.n }),
  );
  const gf = (
    db
      .prepare('SELECT grade, field, COUNT(*) n FROM students WHERE id NOT IN (SELECT student_id FROM comp_members) GROUP BY grade, field ORDER BY grade, field')
      .all() as { grade: string; field: string; n: number }[]
  ).map((r) => ({ key: 'gf:' + r.grade + '|' + r.field, name: r.grade + ' ' + r.field, size: r.n }));
  return [...made, ...gf];
}

/** Leaderboard of `members` for exams finished in [from, to] (whole days). */
export function board(db: DB, members: StudentRow[], from: Date, to: Date, meId?: number): LeaderRow[] {
  const a = from.toISOString();
  const b = new Date(to.getTime() + 864e5).toISOString();
  const q = db.prepare(
    `SELECT COUNT(*) n, COALESCE(SUM(c),0) c, COALESCE(SUM(w),0) w, COALESCE(SUM(n),0) q, COALESCE(SUM(elapsed),0) t,
            COALESCE(SUM(acc_pts),0) acc, COALESCE(SUM(spd_pts),0) spd
     FROM exams WHERE student_id = ? AND status = 'finished' AND finished_at >= ? AND finished_at < ?`,
  );
  const rows: LeaderRow[] = members.map((s) => {
    const x = q.get(s.id, a, b) as { n: number; c: number; w: number; q: number; t: number; acc: number; spd: number };
    return {
      studentId: s.id,
      name: s.name,
      ini: s.name.trim()[0] ?? '؟',
      avatarUrl: uploadUrl(s.avatar),
      avatarCrop: s.avatar ? avatarCrop(s.avatar_crop) : null,
      exams: x.n,
      acc: x.c + x.w ? Math.round((x.c / (x.c + x.w)) * 100) : 0,
      secPerQ: x.q ? Math.round(x.t / x.q) : 0,
      points: { acc: x.acc, spd: x.spd, total: x.acc + x.spd },
      me: s.id === meId,
    };
  });
  // points, then accuracy, then fewer seconds per question; ties keep join order
  return rows.sort((p, r) => r.points.total - p.points.total || r.acc - p.acc || p.secPerQ - r.secPerQ);
}

/** Past weeks (newest first, the current week excluded) in which anyone in the group finished an exam. */
export function history(db: DB, members: StudentRow[], weeks: number, meId?: number, now = new Date()): CompWeek[] {
  const cur = weekRange(now);
  const out: CompWeek[] = [];
  for (let i = 1; i <= weeks; i++) {
    const from = new Date(cur.from.getTime() - i * 7 * 864e5);
    const to = new Date(from.getTime() + 6 * 864e5);
    const rows = board(db, members, from, to, meId);
    const active = rows.filter((r) => r.exams > 0);
    if (!active.length) continue;
    out.push({
      label: shortDate(from) + ' تا ' + shortDate(to),
      from: from.toISOString(),
      to: to.toISOString(),
      weeksAgo: i,
      // only students who took part are ranked
      rows: active,
      myRank: meId ? active.findIndex((r) => r.studentId === meId) + 1 || null : null,
      size: members.length,
    });
  }
  return out;
}
