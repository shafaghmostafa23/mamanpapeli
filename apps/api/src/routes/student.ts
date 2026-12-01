import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import {
  GRADUATE,
  QUESTION_SOURCES,
  toJalali,
  jIso,
  jText,
  parseJ,
  type AppConfig,
  type CompetitionResponse,
  type LeaderRow,
  type ProfileChange,
  type StudentProfile,
} from '@mp/shared';
import type { DB } from '../db.ts';
import { nowIso } from '../db.ts';
import { HttpError, PHONE_MSG, bad, makeGuards, normPhone, notFound, pw, unauthorized, type StudentRow } from '../core.ts';
import {
  allTexts,
  avatarCrop,
  birthText,
  getSetting,
  lessonFields,
  lessonsForField,
  signupGrades,
  mentorCard,
  messageDTO,
  nextStudentCode,
  notificationDTO,
  requestDTO,
  uploadUrl,
  type MessageRow,
  type NotificationRow,
  type RequestRow,
} from '../repo.ts';
import {
  availability,
  buildExam,
  finishedExams,
  getExam,
  reviewDTO,
  saveProgress,
  sessionDTO,
  studentPoints,
  submitExam,
  summaryDTO,
} from '../exams.ts';
import { liveAssets } from './assets.ts';
import { saveUpload } from '../uploads.ts';

const jdate = z.object({ y: z.number().int(), m: z.number().int().min(1).max(12), d: z.number().int().min(1).max(31) });

export function studentProfile(db: DB, s: StudentRow): StudentProfile {
  const mentor = s.mentor_id ? db.prepare('SELECT * FROM staff WHERE id = ?').get(s.mentor_id) : undefined;
  return {
    id: s.id,
    code: s.code,
    name: s.name,
    phone: s.phone,
    birth: birthText(s.birth),
    birthJ: s.birth ? parseJ(s.birth) : null,
    grade: s.grade,
    field: s.field,
    school: s.school,
    avatarUrl: uploadUrl(s.avatar),
    avatarCrop: s.avatar ? avatarCrop(s.avatar_crop) : null,
    mentor: mentorCard(mentor as never),
    points: studentPoints(db, s.id),
  };
}

const getStudent = (db: DB, id: number) => {
  const s = db.prepare('SELECT * FROM students WHERE id = ?').get(id) as StudentRow | undefined;
  if (!s) throw unauthorized();
  return s;
};

/** Saturday-to-Friday week containing `now`. */
export function weekRange(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const back = (d.getDay() + 1) % 7; // Saturday = 0
  const from = new Date(d.getTime() - back * 864e5);
  const to = new Date(from.getTime() + 6 * 864e5);
  return { from, to, daysLeft: Math.max(0, Math.round((to.getTime() - d.getTime()) / 864e5)) };
}

export default async function studentRoutes(app: FastifyInstance, { db, uploadsDir }: { db: DB; uploadsDir: string }) {
  const { student } = makeGuards(db);
  const sign = (s: StudentRow) => app.jwt.sign({ kind: 'student', id: s.id, v: s.token_ver }, { expiresIn: '60d' });

  const lessonInfo = (field: string | null) =>
    lessonsForField(db, field).map((l) => ({ name: l.name, seconds: l.seconds, accPts: l.acc_pts, spdPts: l.spd_pts, fields: lessonFields(l) }));
  const config = (field: string | null): AppConfig => {
    const tx = getSetting(db, 'taxonomy');
    const kinds = Object.fromEntries(
      (db.prepare("SELECT kind k, COUNT(*) n FROM questions WHERE status = 'approved' GROUP BY kind").all() as { k: string; n: number }[]).map((r) => [r.k, r.n]),
    );
    return {
      support: getSetting(db, 'support'),
      lessons: lessonInfo(field),
      difficultyWeights: getSetting(db, 'difficultyWeights'),
      gradeWeights: getSetting(db, 'gradeWeights'),
      assets: liveAssets(db),
      sources: [...QUESTION_SOURCES],
      years: Array.from({ length: 14 }, (_, i) => String(1405 - i)),
      fields: tx.fields,
      grades: tx.grades,
      signupGrades: signupGrades(tx),
      texts: allTexts(db),
      kinds: { mcq: kinds.mcq ?? 0, desc: kinds.desc ?? 0 },
    };
  };

  // ---------- public ----------
  app.get('/config', async () => config(null));

  app.post('/auth/signup', async (req) => {
    const body = z
      .object({ name: z.string(), phone: z.string(), password: z.string(), password2: z.string().optional(), birth: jdate.nullable(), grade: z.string(), field: z.string() })
      .parse(req.body);
    const e: Record<string, string> = {};
    if (body.name.trim().length < 3) e.name = 'نام و نام خانوادگیت رو کامل بنویس.';
    const phone = normPhone(body.phone);
    if (!body.phone) e.phone = 'شماره موبایل رو وارد کن.';
    else if (!phone) e.phone = PHONE_MSG;
    if (body.password.length < 8) e.pass = 'رمز عبور باید حداقل ۸ کاراکتر باشه.';
    if (body.password2 != null && body.password2 !== body.password) e.pass2 = 'تکرار رمز با رمز عبور یکی نیست.';
    if (!body.birth) e.birth = 'تاریخ تولدت رو انتخاب کن.';
    const tx = getSetting(db, 'taxonomy');
    if (!signupGrades(tx).includes(body.grade)) e.grade = 'مقطع معتبر نیست.';
    if (!tx.fields.includes(body.field)) e.field = 'رشته معتبر نیست.';
    if (phone && db.prepare('SELECT 1 FROM students WHERE phone = ?').get(phone)) e.phone = 'با این شماره قبلاً ثبت‌نام شده؛ وارد شو.';
    if (Object.keys(e).length) throw bad(Object.values(e)[0]!, e);
    const grade = body.grade === GRADUATE ? 'دوازدهم' : body.grade;
    const hash = await bcrypt.hash(pw(body.password), 10);
    // new students are assigned to the mentor with the fewest students who serves this field
    const mentor = db
      .prepare(
        `SELECT s.id FROM staff s WHERE s.status='active' AND (s.fields = '[]' OR s.fields LIKE ?)
         ORDER BY (SELECT COUNT(*) FROM students x WHERE x.mentor_id = s.id), s.id LIMIT 1`,
      )
      .get('%"' + body.field + '"%') as { id: number } | undefined;
    const r = db
      .prepare('INSERT INTO students(code, name, phone, pass_hash, birth, grade, field, mentor_id) VALUES (?,?,?,?,?,?,?,?)')
      .run(nextStudentCode(db), body.name.trim(), phone, hash, jIso(body.birth!), grade, body.field, mentor?.id ?? null);
    const s = getStudent(db, Number(r.lastInsertRowid));
    db.prepare('INSERT INTO notifications(student_id, kind, title, body, icon) VALUES (?,?,?,?,?)').run(
      s.id, 'welcome', 'به مامان پاپلی خوش اومدی', 'از بخش راهنما هر وقت خواستی آموزش اپ رو دوباره ببین.', 'favorite',
    );
    return { token: sign(s), user: studentProfile(db, s) };
  });

  app.post('/auth/login', async (req) => {
    const body = z.object({ phone: z.string(), password: z.string() }).parse(req.body);
    const phone = normPhone(body.phone);
    if (!body.phone) throw bad('شماره موبایل رو وارد کن.', { phone: 'شماره موبایل رو وارد کن.' });
    if (!phone) throw bad(PHONE_MSG, { phone: PHONE_MSG });
    if (!body.password) throw bad('رمز عبور رو وارد کن.', { pass: 'رمز عبور رو وارد کن.' });
    const s = db.prepare('SELECT * FROM students WHERE phone = ?').get(phone) as StudentRow | undefined;
    if (!s || !(await bcrypt.compare(pw(body.password), s.pass_hash))) {
      throw new HttpError(401, 'invalid_credentials', 'شماره یا رمز عبور اشتباهه.', { pass: 'شماره یا رمز عبور اشتباهه.' });
    }
    return { token: sign(s), user: studentProfile(db, s) };
  });

  // ---------- authenticated ----------
  app.register(async (r) => {
    r.addHook('preHandler', student);

    r.get('/me', async (req) => studentProfile(db, getStudent(db, req.studentId!)));
    /** Config for the signed-in student: only the lessons of their field. */
    r.get('/me/config', async (req) => config(getStudent(db, req.studentId!).field));

    r.post('/me/avatar', async (req) => {
      const f = await req.file();
      if (!f) throw bad('فایلی نفرستادی.');
      if (!/^image\/(png|jpeg|webp)$/.test(f.mimetype)) throw bad('فقط عکس JPG یا PNG.');
      const p = await saveUpload(uploadsDir, 'avatars', f, 5 * 1024 * 1024, 'حجم عکس باید کمتر از ۵ مگابایت باشه');
      // a new photo starts centred; the crop is sent right after with PUT /me/avatar-crop
      db.prepare('UPDATE students SET avatar = ?, avatar_crop = NULL WHERE id = ?').run(p, req.studentId);
      return studentProfile(db, getStudent(db, req.studentId!));
    });
    r.put('/me/avatar-crop', async (req) => {
      const b = z
        .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), z: z.number().min(1).max(4), w: z.number().positive().max(20000), h: z.number().positive().max(20000) })
        .parse(req.body);
      const s = getStudent(db, req.studentId!);
      if (!s.avatar) throw bad('اول یه عکس پروفایل انتخاب کن.');
      db.prepare('UPDATE students SET avatar_crop = ? WHERE id = ?').run(JSON.stringify(b), s.id);
      return studentProfile(db, getStudent(db, s.id));
    });

    r.post('/me/password', async (req) => {
      const b = z.object({ old: z.string(), next: z.string(), confirm: z.string() }).parse(req.body);
      const s = getStudent(db, req.studentId!);
      const e: Record<string, string> = {};
      if (!b.old) e.old = 'رمز قبلی رو وارد کن.';
      else if (!(await bcrypt.compare(pw(b.old), s.pass_hash))) e.old = 'رمز قبلی درست نیست.';
      if (!(b.next.length >= 8 && /\d|[۰-۹]/.test(b.next) && b.next !== b.old)) e.n = 'شرایط رمز جدید کامل نیست.';
      if (!b.confirm || b.confirm !== b.next) e.c = 'تأیید رمز با رمز جدید یکی نیست.';
      if (Object.keys(e).length) throw bad(Object.values(e)[0]!, e);
      db.prepare('UPDATE students SET pass_hash = ?, token_ver = token_ver + 1 WHERE id = ?').run(await bcrypt.hash(pw(b.next), 10), s.id);
      return { token: sign(getStudent(db, s.id)) };
    });

    // structure + builder
    r.post('/builder/availability', async (req) => {
      const q = z
        .object({
          kind: z.enum(['mcq', 'desc']).optional(),
          grades: z.array(z.string()).default([]),
          lessons: z.array(z.string()).max(20).default([]),
          per: z.array(z.object({ lesson: z.string(), chapters: z.array(z.string()).max(50).optional(), topics: z.array(z.string()).max(100).optional(), chapter: z.string().nullish(), topic: z.string().nullish(), diff: z.array(z.string()).optional() })).max(20).optional(),
          chapter: z.string().nullish(),
          topic: z.string().nullish(),
          filters: z.object({ src: z.array(z.string()), year: z.array(z.string()), diff: z.array(z.string()) }).optional(),
        })
        .parse(req.body);
      return availability(db, q);
    });

    r.post('/exams', async (req) => {
      const b = z
        .object({
          name: z.string(),
          goal: z.string(),
          kind: z.enum(['mcq', 'desc']).optional(),
          mode: z.enum(['timed', 'practice']).optional(),
          grades: z.array(z.string()),
          lessons: z.array(z.string()).max(20),
          per: z.array(z.object({ lesson: z.string(), chapters: z.array(z.string()).max(50).optional(), topics: z.array(z.string()).max(100).optional(), chapter: z.string().nullish(), topic: z.string().nullish(), diff: z.array(z.string()).optional() })).max(20).optional(),
          chapter: z.string().nullish(),
          topic: z.string().nullish(),
          filters: z.object({ src: z.array(z.string()), year: z.array(z.string()), diff: z.array(z.string()) }).optional(),
          count: z.number().int(),
        })
        .parse(req.body);
      const id = buildExam(db, req.studentId!, b);
      return sessionDTO(db, getExam(db, id, req.studentId));
    });

    r.post('/exams/:id/retake', async (req) => {
      const e = getExam(db, Number((req.params as { id: string }).id), req.studentId);
      const id = buildExam(db, req.studentId!, {
        name: e.name,
        goal: e.goal || 'آزمون دوباره',
        kind: e.kind === 'desc' ? 'desc' : 'mcq',
        mode: e.mode === 'practice' ? 'practice' : 'timed',
        grades: JSON.parse(e.grades),
        lessons: JSON.parse(e.lessons),
        per: e.per ? JSON.parse(e.per) : undefined,
        chapter: e.chapter,
        topic: e.topic,
        filters: e.filters ? JSON.parse(e.filters) : undefined,
        count: e.n,
      });
      return sessionDTO(db, getExam(db, id, req.studentId));
    });

    r.get('/exams/:id/session', async (req) => sessionDTO(db, getExam(db, Number((req.params as { id: string }).id), req.studentId)));

    r.put('/exams/:id/progress', async (req) => {
      const b = z.object({ answers: z.array(z.number().int().nullable()), elapsed: z.number() }).parse(req.body);
      saveProgress(db, getExam(db, Number((req.params as { id: string }).id), req.studentId), b.answers, b.elapsed);
      return { ok: true };
    });

    r.post('/exams/:id/submit', async (req) => {
      const b = z.object({ answers: z.array(z.number().int().nullable()), elapsed: z.number() }).parse(req.body);
      const e = getExam(db, Number((req.params as { id: string }).id), req.studentId);
      if (e.status === 'finished') throw bad('این آزمون قبلاً ثبت شده.');
      if (b.answers.length !== e.n) throw bad('تعداد پاسخ‌ها با سؤال‌ها نمی‌خونه.');
      const { msg, neg } = submitExam(db, e, b.answers, b.elapsed);
      const tier = neg >= 70 ? 70 : neg >= 60 ? 60 : neg >= 40 ? 40 : 0;
      return { exam: summaryDTO(db, getExam(db, e.id)), message: msg, tier };
    });

    r.get('/exams', async (req) => finishedExams(db, req.studentId!).map((e) => summaryDTO(db, e)));
    r.get('/exams/:id', async (req) => reviewDTO(db, getExam(db, Number((req.params as { id: string }).id), req.studentId)));
    r.delete('/exams/:id', async (req) => {
      const e = getExam(db, Number((req.params as { id: string }).id), req.studentId);
      db.prepare('UPDATE exams SET hidden = 1 WHERE id = ?').run(e.id);
      return { ok: true };
    });

    // competition
    r.get('/competition', async (req): Promise<CompetitionResponse> => {
      const me = getStudent(db, req.studentId!);
      const wk = weekRange();
      const since = wk.from.toISOString();
      const g = db
        .prepare('SELECT g.* FROM comp_groups g JOIN comp_members m ON m.group_id = g.id WHERE m.student_id = ?')
        .get(me.id) as { id: number; name: string } | undefined;
      const members = (
        g
          ? db.prepare('SELECT s.* FROM students s JOIN comp_members m ON m.student_id = s.id WHERE m.group_id = ?').all(g.id)
          : db.prepare('SELECT * FROM students WHERE grade = ? AND field = ? LIMIT 30').all(me.grade, me.field)
      ) as StudentRow[];
      if (!members.some((m) => m.id === me.id)) members.push(me);
      const rows: LeaderRow[] = members.map((s) => {
        const ex = db
          .prepare(`SELECT COUNT(*) n, COALESCE(SUM(c),0) c, COALESCE(SUM(w),0) w, COALESCE(SUM(n),0) q, COALESCE(SUM(elapsed),0) t FROM exams WHERE student_id = ? AND status='finished' AND finished_at >= ?`)
          .get(s.id, since) as { n: number; c: number; w: number; q: number; t: number };
        return {
          studentId: s.id,
          name: s.name,
          ini: s.name.trim()[0] ?? '؟',
          avatarUrl: uploadUrl(s.avatar),
          avatarCrop: s.avatar ? avatarCrop(s.avatar_crop) : null,
          exams: ex.n,
          acc: ex.c + ex.w ? Math.round((ex.c / (ex.c + ex.w)) * 100) : 0,
          secPerQ: ex.q ? Math.round(ex.t / ex.q) : 0,
          points: studentPoints(db, s.id, since),
          me: s.id === me.id,
        };
      });
      rows.sort((a, b) => b.points.total - a.points.total);
      const fmt = (d: Date) => jText(toJalali(d)).split(' ').slice(0, 2).join(' ');
      return {
        group: { name: g?.name ?? me.grade + ' ' + me.field, size: rows.length },
        period: { label: 'دوره‌ی هفتگی', daysLeft: wk.daysLeft, from: fmt(wk.from), to: fmt(wk.to) },
        rows,
      };
    });

    // mentor chat
    r.get('/chat', async (req) => {
      const rows = db
        .prepare('SELECT m.*, st.name by_name FROM messages m LEFT JOIN staff st ON st.id = m.staff_id WHERE m.student_id = ? ORDER BY m.id')
        .all(req.studentId) as MessageRow[];
      return rows.map(messageDTO);
    });
    r.post('/chat/read', async (req) => {
      db.prepare('UPDATE messages SET read_at = ? WHERE student_id = ? AND from_student = 0 AND read_at IS NULL').run(nowIso(), req.studentId);
      return { ok: true };
    });
    r.post('/chat', async (req) => {
      const b = z.object({ text: z.string() }).parse(req.body);
      const t = b.text.trim();
      if (!t) throw bad('پیام خالیه.');
      if (t.length > 2000) throw bad('پیام خیلی بلنده.');
      const id = db.prepare('INSERT INTO messages(student_id, from_student, text) VALUES (?,1,?)').run(req.studentId, t).lastInsertRowid;
      return messageDTO(db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as MessageRow);
    });

    // notifications
    r.get('/notifications', async (req) =>
      (db.prepare('SELECT * FROM notifications WHERE student_id = ? ORDER BY id DESC').all(req.studentId) as NotificationRow[]).map(notificationDTO),
    );
    r.post('/notifications/read', async (req) => {
      const b = z.object({ id: z.number().int().optional() }).parse(req.body ?? {});
      if (b.id) db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND student_id = ?').run(b.id, req.studentId);
      else db.prepare('UPDATE notifications SET read = 1 WHERE student_id = ?').run(req.studentId);
      return { ok: true };
    });

    // profile change requests
    r.get('/profile-request', async (req) => {
      const row = db
        .prepare('SELECT r.*, st.name reviewer_name FROM profile_requests r LEFT JOIN staff st ON st.id = r.reviewer_id WHERE r.student_id = ? ORDER BY r.id DESC LIMIT 1')
        .get(req.studentId) as RequestRow | undefined;
      return row ? requestDTO(row) : null;
    });
    r.post('/profile-request', async (req) => {
      const b = z
        .object({ name: z.string(), birth: jdate.nullable().optional(), grade: z.string(), field: z.string(), school: z.string(), note: z.string().default('') })
        .parse(req.body);
      const s = getStudent(db, req.studentId!);
      if (db.prepare("SELECT 1 FROM profile_requests WHERE student_id = ? AND status = 'pending'").get(s.id)) {
        throw bad('یه درخواست در انتظار بررسی داری');
      }
      const cur = { name: s.name, birth: birthText(s.birth), grade: s.grade, field: s.field, school: s.school };
      const next = { name: b.name.trim(), birth: b.birth ? jText(b.birth) : cur.birth, grade: b.grade, field: b.field, school: b.school.trim() };
      const LBL = { name: 'نام', birth: 'تاریخ تولد', grade: 'مقطع', field: 'رشته', school: 'مدرسه' } as const;
      const changes: (ProfileChange & { iso?: string })[] = (Object.keys(LBL) as (keyof typeof LBL)[])
        .filter((k) => next[k] !== cur[k])
        .map((k) => ({ key: k, label: LBL[k], from: cur[k], to: next[k], ...(k === 'birth' && b.birth ? { iso: jIso(b.birth) } : {}) }));
      if (changes.some((c) => !c.to)) throw bad('فیلدها نمی‌تونن خالی باشن.');
      if (!changes.length) throw bad('هنوز هیچ اطلاعاتی رو تغییر ندادی.');
      const tx = getSetting(db, 'taxonomy');
      if (changes.some((c) => c.key === 'grade') && !signupGrades(tx).includes(b.grade)) throw bad('مقطع معتبر نیست.');
      if (changes.some((c) => c.key === 'field') && !tx.fields.includes(b.field)) throw bad('رشته معتبر نیست.');
      const id = db.prepare('INSERT INTO profile_requests(student_id, note, changes) VALUES (?,?,?)').run(s.id, b.note.trim(), JSON.stringify(changes)).lastInsertRowid;
      return requestDTO(db.prepare('SELECT * FROM profile_requests WHERE id = ?').get(id) as RequestRow);
    });
    r.delete('/profile-request', async (req) => {
      const res = db.prepare("DELETE FROM profile_requests WHERE student_id = ? AND status = 'pending'").run(req.studentId);
      if (!res.changes) throw notFound('درخواستی در انتظار نیست.');
      return { ok: true };
    });
  });
}
