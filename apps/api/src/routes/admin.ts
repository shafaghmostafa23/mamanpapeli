import {publish} from '../storage.ts';
import {admission} from '../admission.ts';
import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { allGroups, board, groupByKey, history, shortDate, weekRange } from '../competition.ts';
import { ROLES, en, parseJ, type AdminStudentDTO } from '@mp/shared';
import type { DB } from '../db.ts';
import { j, nowIso } from '../db.ts';
import {
  HttpError,
  PHONE_MSG,
  assertStudentVisible,
  bad,
  forbidden,
  makeGuards,
  normPhone,
  notFound,
  requireArea,
  scopeFilter,
  type StaffCtx,
  type StaffRow,
  type StudentRow,
  pw,
} from '../core.ts';
import { birthText, getSetting, messageDTO, notify, requestDTO, setSetting, signupGrades, staffDTO, uploadUrl, type MessageRow, type RequestRow, avatarCrop } from '../repo.ts';
import { finishedExams, reviewDTO, studentPoints } from '../exams.ts';
import { saveUpload } from '../uploads.ts';
import { dropSubscription, leadStaff, notifyStaff, push, saveSubscription } from '../push.ts';
import { REQUEST_SELECT, requestByPhone, studentRequestDTO, type RequestRow as MRow } from '../membership.ts';

const access = z.object({ bank: z.enum(['none', 'view', 'full']), app: z.enum(['none', 'view', 'full']), team: z.enum(['none', 'view', 'full']) });

function studentsFor(db: DB, me: StaffCtx): StudentRow[] {
  const sc = scopeFilter(me);
  return (sc == null
    ? db.prepare('SELECT * FROM students ORDER BY id').all()
    : db.prepare('SELECT * FROM students WHERE mentor_id = ? ORDER BY id').all(sc)) as StudentRow[];
}

function adminStudentDTO(db: DB, s: StudentRow): AdminStudentDTO {
  const ex = db
    .prepare(`SELECT COUNT(*) n, AVG(CASE WHEN kind = 'desc' THEN c * 100.0 / n ELSE (c - w/3.0) * 100.0 / n END) avg, MAX(finished_at) last FROM exams WHERE student_id = ? AND status='finished'`)
    .get(s.id) as { n: number; avg: number | null; last: string | null };
  const lastEx = db.prepare(`SELECT name FROM exams WHERE student_id = ? AND status='finished' ORDER BY finished_at DESC LIMIT 1`).get(s.id) as { name: string } | undefined;
  const lm = db.prepare('SELECT m.*, st.name by_name FROM messages m LEFT JOIN staff st ON st.id = m.staff_id WHERE m.student_id = ? ORDER BY m.id DESC LIMIT 1').get(s.id) as MessageRow | undefined;
  const unread = (db.prepare('SELECT COUNT(*) n FROM messages WHERE student_id = ? AND from_student = 1 AND read_at IS NULL').get(s.id) as { n: number }).n;
  const mentor = s.mentor_id ? (db.prepare('SELECT name FROM staff WHERE id = ?').get(s.mentor_id) as { name: string } | undefined) : undefined;
  return {
    id: s.id,
    code: s.code,
    name: s.name,
    phone: s.phone,
    grade: s.grade,
    field: s.field,
    school: s.school,
    birth: birthText(s.birth),
    mentorId: s.mentor_id,
    mentorName: mentor?.name ?? null,
    joinedAt: s.created_at,
    exams: ex.n,
    avgNeg: ex.avg,
    lastExamAt: ex.last,
    lastExamName: lastEx?.name ?? null,
    lastMessage: lm ? messageDTO(lm) : null,
    avatarCrop: s.avatar ? avatarCrop(s.avatar_crop) : null,
    unread,
    avatarUrl: uploadUrl(s.avatar),
    points: studentPoints(db, s.id),
  };
}

export default async function adminRoutes(app: FastifyInstance, { db, uploadsDir }: { db: DB; uploadsDir: string }) {
  const { staff } = makeGuards(db);
  const sign = (s: StaffRow) => app.jwt.sign({ kind: 'staff', id: s.id, v: s.token_ver }, { expiresIn: '14d' });
  const getStaff = (id: number) => {
    const s = db.prepare('SELECT * FROM staff WHERE id = ?').get(id) as StaffRow | undefined;
    if (!s) throw notFound('عضو پیدا نشد.');
    return s;
  };

  // ---------- public: login + accept invite ----------
  const chargeLogin=admission();
  app.post('/auth/login', async (req) => {
    chargeLogin('ip:'+req.ip,120);
    const b = z.object({ phone: z.string(), password: z.string() }).parse(req.body);
    const phone = normPhone(b.phone);
    if (!phone) throw bad(PHONE_MSG, { phone: PHONE_MSG });
    chargeLogin('account:'+phone,12);
    const s = db.prepare('SELECT * FROM staff WHERE phone = ?').get(phone) as StaffRow | undefined;
    if (s && s.status === 'invited') throw bad('این شماره هنوز ثبت‌نام نکرده؛ از «ثبت‌نام با دعوت» وارد شو.');
    if (!s || s.status !== 'active' || !s.pass_hash || !(await app.checkPassword(pw(b.password), s.pass_hash))) {
      throw new HttpError(401, 'invalid_credentials', 'شماره یا رمز عبور اشتباهه.');
    }
    chargeLogin('account:'+phone,0);
    return { token: sign(s), user: staffDTO(s) };
  });

  /** Step 1 of «ثبت‌نام با دعوت»: check the invited phone. */
  app.post('/auth/join/check', async (req) => {
    const { phone: raw } = z.object({ phone: z.string() }).parse(req.body);
    const phone = normPhone(raw);
    if (!phone) throw bad('شماره موبایل معتبر نیست.');
    const s = db.prepare('SELECT * FROM staff WHERE phone = ?').get(phone) as StaffRow | undefined;
    if (!s) throw bad('این شماره دعوت نشده. از مدیر تیم بخواه دعوتت کنه.');
    if (s.status === 'active') throw bad('این شماره قبلاً ثبت‌نام کرده؛ از صفحه‌ی ورود وارد شو.');
    return { ok: true, role: s.role };
  });
  app.post('/auth/join', async (req) => {
    const b = z.object({ phone: z.string(), name: z.string(), password: z.string(), password2: z.string() }).parse(req.body);
    const phone = normPhone(b.phone);
    const s = phone ? (db.prepare("SELECT * FROM staff WHERE phone = ? AND status = 'invited'").get(phone) as StaffRow | undefined) : undefined;
    if (!s) throw bad('این شماره دعوت نشده. از مدیر تیم بخواه دعوتت کنه.');
    if (!b.name.trim()) throw bad('اسمت رو بنویس.');
    if (b.password.length < 8) throw bad('رمز عبور حداقل ۸ کاراکتر باشه.');
    if (b.password !== b.password2) throw bad('تکرار رمز یکی نیست.');
    db.prepare("UPDATE staff SET name = ?, pass_hash = ?, status = 'active' WHERE id = ?").run(b.name.trim(), await bcrypt.hash(pw(b.password), 10), s.id);
    const n = getStaff(s.id);
    notifyStaff(db, leadStaff(db), 'team', 'عضو جدید تیم', n.name + ' ثبت‌نامش رو کامل کرد و وارد پنل شد.', 'team');
    return { token: sign(n), user: staffDTO(n) };
  });

  app.register(async (r) => {
    r.addHook('preHandler', staff);

    r.get('/badges',async req=>{
      const staff=req.staff!;
      return db.prepare(`SELECT
        (SELECT count(*) FROM profile_requests p JOIN students s ON s.id=p.student_id WHERE p.status='pending' AND (? IS NULL OR s.mentor_id=?)) requests,
        (SELECT count(*) FROM students s WHERE s.mentor_id=? AND EXISTS(SELECT 1 FROM messages m WHERE m.student_id=s.id AND from_student=1 AND read_at IS NULL)) unread,
        (SELECT count(*) FROM student_requests WHERE status='pending' AND ?) members`)
        .get(scopeFilter(staff),staff.id,staff.id,Number(staff.role!=='Member'));
    });
    // ---------- me ----------
    r.get('/me', async (req) => staffDTO(getStaff(req.staff!.id)));
    r.patch('/me', async (req) => {
      const b = z.object({ name: z.string(), tg: z.string().default(''), bale: z.string().default(''), title: z.string().optional(), removePhoto: z.boolean().optional() }).parse(req.body);
      if (!b.name.trim()) throw bad('اسم رو بنویس.');
      const clean = (x: string) => x.replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '');
      db.prepare('UPDATE staff SET name = ?, tg = ?, bale = ?, title = COALESCE(?, title) WHERE id = ?').run(b.name.trim(), clean(b.tg), clean(b.bale), b.title ?? null, req.staff!.id);
      if (b.removePhoto) db.prepare('UPDATE staff SET photo = NULL WHERE id = ?').run(req.staff!.id);
      return staffDTO(getStaff(req.staff!.id));
    });
    /** own password: the current one, then the new one twice; other devices are signed out */
    r.put('/me/password', async (req) => {
      const b = z.object({ old: z.string(), next: z.string(), confirm: z.string() }).parse(req.body);
      const s = db.prepare('SELECT * FROM staff WHERE id = ?').get(req.staff!.id) as StaffRow;
      if (!s.pass_hash || !(await bcrypt.compare(pw(b.old), s.pass_hash))) throw bad('رمز فعلی درست نیست.');
      if (pw(b.next).length < 8) throw bad('رمز جدید حداقل ۸ کاراکتر باشه.');
      if (b.next !== b.confirm) throw bad('تکرار رمز جدید یکی نیست.');
      if (b.next === b.old) throw bad('رمز جدید با رمز فعلی یکیه.');
      db.prepare('UPDATE staff SET pass_hash = ?, token_ver = token_ver + 1 WHERE id = ?').run(await bcrypt.hash(pw(b.next), 10), s.id);
      return { token: sign(getStaff(s.id)) };
    });
    r.post('/me/photo', async (req) => {
      const f = await req.file();
      if (!f || !f.mimetype.startsWith('image/')) throw bad('فقط تصویر');
      const p = await saveUpload(uploadsDir, 'staff', f, 2 * 1048576, 'حجم عکس باید کمتر از ۲ مگابایت باشه.');
      await publish(db,uploadsDir,p);
      db.prepare('UPDATE staff SET photo = ? WHERE id = ?').run(p, req.staff!.id);
      return staffDTO(getStaff(req.staff!.id));
    });

    // ---------- dashboard ----------
    r.get('/dashboard', async (req) => {
      const studs = studentsFor(db, req.staff!);
      const ids = new Set(studs.map((s) => s.id));
      const exams = (db.prepare(`SELECT student_id, n, c, w, finished_at FROM exams WHERE status='finished'`).all() as { student_id: number; n: number; c: number; w: number; finished_at: string }[]).filter((e) => ids.has(e.student_id));
      return {
        students: studs.map((s) => ({ id: s.id, grade: s.grade, joinedAt: s.created_at })),
        exams: exams.map((e) => ({ studentId: e.student_id, at: e.finished_at, neg: ((e.c - e.w / 3) / e.n) * 100 })),
      };
    });

    // ---------- profile change requests ----------
    r.get('/requests', async (req) => {
      const sc = scopeFilter(req.staff!);
      const rows = db
        .prepare(
          `SELECT r.*, s.name student_name, st.name reviewer_name FROM profile_requests r JOIN students s ON s.id = r.student_id
           LEFT JOIN staff st ON st.id = r.reviewer_id ${sc == null ? '' : 'WHERE s.mentor_id = ?'} ORDER BY r.id DESC`,
        )
        .all(...(sc == null ? [] : [sc])) as RequestRow[];
      return rows.map(requestDTO);
    });
    const loadReq = (id: number, me: StaffCtx) => {
      const rq = db.prepare('SELECT * FROM profile_requests WHERE id = ?').get(id) as RequestRow | undefined;
      if (!rq) throw notFound('درخواست پیدا نشد.');
      assertStudentVisible(db, me, rq.student_id);
      if (rq.status !== 'pending') throw bad('این درخواست قبلاً بررسی شده.');
      return rq;
    };
    r.post('/requests/:id/approve', async (req) => {
      const rq = loadReq(Number((req.params as { id: string }).id), req.staff!);
      const changes = j<{ key: string; to: string; iso?: string }[]>(rq.changes, []);
      db.transaction(() => {
        for (const c of changes) {
          if (c.key === 'birth') {
            const iso = c.iso ?? null;
            if (iso) db.prepare('UPDATE students SET birth = ? WHERE id = ?').run(iso, rq.student_id);
          } else if (['name', 'grade', 'field', 'school'].includes(c.key)) {
            const v = c.key === 'grade' && c.to === 'فارغ‌التحصیل' ? 'دوازدهم' : c.to;
            db.prepare(`UPDATE students SET ${c.key} = ? WHERE id = ?`).run(v, rq.student_id);
          }
        }
        db.prepare("UPDATE profile_requests SET status = 'approved', reviewer_id = ?, reviewed_at = ? WHERE id = ?").run(req.staff!.id, nowIso(), rq.id);
        notify(db, rq.student_id, 'request', 'درخواست تغییر اطلاعاتت تأیید شد', 'مشاورت تغییرات پروفایلت رو تأیید کرد و اعمال شد.', 'verified');
      })();
      return { ok: true };
    });
    r.post('/requests/:id/reject', async (req) => {
      const rq = loadReq(Number((req.params as { id: string }).id), req.staff!);
      const { reason } = z.object({ reason: z.string() }).parse(req.body);
      if (reason.trim().length < 5) throw bad('دلیل رد رو بنویس؛ برای دانش‌آموز نمایش داده می‌شه.');
      db.prepare("UPDATE profile_requests SET status = 'rejected', reason = ?, reviewer_id = ?, reviewed_at = ? WHERE id = ?").run(reason.trim(), req.staff!.id, nowIso(), rq.id);
      notify(db, rq.student_id, 'request', 'درخواست تغییر اطلاعاتت رد شد', 'برای جزئیات، وضعیت درخواست رو توی پروفایل ببین.', 'cancel');
      return { ok: true };
    });

    // ---------- students ----------
    r.get('/students', async (req) => studentsFor(db, req.staff!).map((s) => adminStudentDTO(db, s)));
    r.get('/mentees', async (req) =>
      (db.prepare('SELECT * FROM students WHERE mentor_id = ? ORDER BY id').all(req.staff!.id) as StudentRow[]).map((s) => adminStudentDTO(db, s)),
    );
    r.get('/students/:id', async (req) => {
      const id = Number((req.params as { id: string }).id);
      assertStudentVisible(db, req.staff!, id);
      const s = db.prepare('SELECT * FROM students WHERE id = ?').get(id) as StudentRow;
      return { ...adminStudentDTO(db, s), birthJ: s.birth ? parseJ(s.birth) : null, exams: finishedExams(db, id, true).map((e) => reviewDTO(db, e)) };
    });
    r.put('/students/:id/mentor', async (req) => {
      const id = Number((req.params as { id: string }).id);
      if (req.staff!.role === 'Member') throw forbidden('فقط ادمین‌ها می‌تونن منتور رو عوض کنن.');
      assertStudentVisible(db, req.staff!, id);
      const { mentorId } = z.object({ mentorId: z.number().int() }).parse(req.body);
      const m = db.prepare("SELECT * FROM staff WHERE id = ? AND status = 'active'").get(mentorId) as StaffRow | undefined;
      if (!m) throw bad('منتور معتبر نیست.');
      db.prepare('UPDATE students SET mentor_id = ? WHERE id = ?').run(mentorId, id);
      return { ok: true, mentorName: m.name };
    });
    r.put('/students/:id/password', async (req) => {
      const id = Number((req.params as { id: string }).id);
      assertStudentVisible(db, req.staff!, id);
      const s = db.prepare('SELECT mentor_id FROM students WHERE id = ?').get(id) as { mentor_id: number | null };
      if (req.staff!.role === 'Member' && s.mentor_id !== req.staff!.id) throw forbidden();
      const b = z.object({ password: z.string(), password2: z.string() }).parse(req.body);
      if (b.password.length < 6) throw bad('رمز باید حداقل ۶ کاراکتر باشه.');
      if (b.password !== b.password2) throw bad('تکرار رمز یکی نیست.');
      db.prepare('UPDATE students SET pass_hash = ?, token_ver = token_ver + 1 WHERE id = ?').run(await bcrypt.hash(pw(b.password), 10), id);
      return { ok: true };
    });

    // ---------- chat ----------
    // ---------- membership (approval sign-up) ----------
    const canMembers = (me: StaffCtx) => {
      if (me.role === 'Member') throw forbidden('فقط ادمین‌ها درخواست‌های عضویت رو بررسی می‌کنن.');
    };
    r.get('/signup-mode', async () => ({ mode: getSetting(db, 'signupMode') }));
    r.put('/signup-mode', async (req) => {
      requireArea(req.staff!, 'team', 'full');
      const { mode } = z.object({ mode: z.enum(['open', 'approval']) }).parse(req.body);
      setSetting(db, 'signupMode', mode);
      return { mode };
    });
    r.get('/student-requests', async (req) => {
      canMembers(req.staff!);
      const rows = db.prepare(`${REQUEST_SELECT} ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, r.id DESC`).all() as MRow[];
      return rows.map(studentRequestDTO);
    });
    r.get('/student-requests/count', async (req) =>
      ({ pending: req.staff!.role === 'Member' ? 0 : (db.prepare("SELECT COUNT(*) n FROM student_requests WHERE status = 'pending'").get() as { n: number }).n }),
    );
    const addOne = (me: StaffCtx, v: { name: string; phone: string; grade?: string | null; field?: string | null; mentorId?: number | null }) => {
      const phone = normPhone(v.phone);
      if (!phone) throw bad('شماره‌ی «' + v.phone + '» درست نیست (۱۱ رقم، با ۰۹).');
      if (v.name.trim().length < 3) throw bad('اسم و فامیل رو کامل بنویس.');
      if (db.prepare('SELECT 1 FROM students WHERE phone = ?').get(phone)) throw bad('شماره‌ی ' + phone + ' قبلاً دانش‌آموز اپه.');
      const tx = getSetting(db, 'taxonomy');
      const grade = v.grade && signupGrades(tx).includes(v.grade) ? v.grade : null;
      const field = v.field && tx.fields.includes(v.field) ? v.field : null;
      const mentor = v.mentorId ? (db.prepare("SELECT id FROM staff WHERE id = ? AND status = 'active'").get(v.mentorId) as { id: number } | undefined)?.id ?? null : null;
      const old = requestByPhone(db, phone);
      if (old) {
        db.prepare("UPDATE student_requests SET name = ?, status = 'approved', grade = COALESCE(?, grade), field = COALESCE(?, field), mentor_id = COALESCE(?, mentor_id), decided_by = ?, decided_at = ? WHERE id = ?")
          .run(v.name.trim().slice(0, 60), grade, field, mentor, me.id, nowIso(), old.id);
        return old.id;
      }
      return Number(db.prepare("INSERT INTO student_requests(phone, name, status, origin, grade, field, mentor_id, decided_by, decided_at) VALUES (?,?, 'approved', 'admin', ?,?,?,?,?)")
        .run(phone, v.name.trim().slice(0, 60), grade, field, mentor, me.id, nowIso()).lastInsertRowid);
    };
    /** add a student before they sign up: their number may finish sign-up right away */
    r.post('/student-requests', async (req) => {
      canMembers(req.staff!);
      const b = z.object({ name: z.string(), phone: z.string(), grade: z.string().nullish(), field: z.string().nullish(), mentorId: z.number().int().nullish() }).parse(req.body);
      const id = addOne(req.staff!, b);
      return studentRequestDTO(db.prepare(`${REQUEST_SELECT} WHERE r.id = ?`).get(id) as MRow);
    });
    /** many at once: one per line, «اسم و فامیل، شماره» (any order; comma, tab or space between) */
    r.post('/student-requests/bulk', async (req) => {
      canMembers(req.staff!);
      const b = z.object({ text: z.string().max(200_000), grade: z.string().nullish(), field: z.string().nullish(), mentorId: z.number().int().nullish() }).parse(req.body);
      let added = 0;
      const skipped: { line: number; text: string; reason: string }[] = [];
      b.text.split(/\r?\n/).forEach((raw, i) => {
        const line = raw.trim();
        if (!line) return;
        const m = en(line).match(/(?:\+98|0098|0)?9\d{9}/);
        if (!m) return void skipped.push({ line: i + 1, text: line, reason: 'شماره پیدا نشد' });
        const name = en(line).replace(m[0], ' ').replace(/[,،;\t|]+/g, ' ').replace(/\s+/g, ' ').trim();
        try {
          addOne(req.staff!, { name, phone: m[0], grade: b.grade, field: b.field, mentorId: b.mentorId });
          added++;
        } catch (e) {
          skipped.push({ line: i + 1, text: line, reason: e instanceof Error ? e.message : 'خطا' });
        }
      });
      return { added, skipped };
    });
    const loadMember = (id: number) => {
      const x = db.prepare('SELECT * FROM student_requests WHERE id = ?').get(id) as MRow | undefined;
      if (!x) throw notFound('درخواست پیدا نشد.');
      return x;
    };
    r.post('/student-requests/:id/approve', async (req) => {
      canMembers(req.staff!);
      const x = loadMember(Number((req.params as { id: string }).id));
      const b = z.object({ mentorId: z.number().int().nullish(), grade: z.string().nullish(), field: z.string().nullish() }).parse(req.body ?? {});
      addOne(req.staff!, { name: x.name, phone: x.phone, grade: b.grade, field: b.field, mentorId: b.mentorId });
      return { ok: true };
    });
    r.post('/student-requests/:id/reject', async (req) => {
      canMembers(req.staff!);
      const x = loadMember(Number((req.params as { id: string }).id));
      db.prepare("UPDATE student_requests SET status = 'rejected', decided_by = ?, decided_at = ? WHERE id = ?").run(req.staff!.id, nowIso(), x.id);
      return { ok: true };
    });
    r.delete('/student-requests/:id', async (req) => {
      canMembers(req.staff!);
      const x = loadMember(Number((req.params as { id: string }).id));
      db.prepare('DELETE FROM student_requests WHERE id = ?').run(x.id);
      return { ok: true };
    });

    r.get('/students/:id/chat', async (req) => {
      const id = Number((req.params as { id: string }).id);
      assertStudentVisible(db, req.staff!, id);
      db.prepare('UPDATE messages SET read_at = ? WHERE student_id = ? AND from_student = 1 AND read_at IS NULL').run(nowIso(), id);
      return (db.prepare('SELECT m.*, st.name by_name FROM messages m LEFT JOIN staff st ON st.id = m.staff_id WHERE m.student_id = ? ORDER BY m.id').all(id) as MessageRow[]).map(messageDTO);
    });
    r.post('/students/:id/chat', async (req) => {
      const id = Number((req.params as { id: string }).id);
      assertStudentVisible(db, req.staff!, id);
      const t = z.object({ text: z.string() }).parse(req.body).text.trim();
      if (!t) throw bad('پیام خالیه.');
      const mid = db.prepare('INSERT INTO messages(student_id, staff_id, from_student, text) VALUES (?,?,0,?)').run(id, req.staff!.id, t).lastInsertRowid;
      notify(db, id, 'message', 'پیام جدید از ' + (getStaff(req.staff!.id).name || 'منتورت'), t.length > 120 ? t.slice(0, 117) + '…' : t, 'chat');
      return messageDTO(db.prepare('SELECT m.*, st.name by_name FROM messages m LEFT JOIN staff st ON st.id = m.staff_id WHERE m.id = ?').get(mid) as MessageRow);
    });

    // ---------- notifications (bell) ----------
    r.get('/notifications', async (req) => {
      const rows = db.prepare('SELECT * FROM staff_notifs WHERE staff_id = ? ORDER BY id DESC LIMIT 60').all(req.staff!.id) as { id: number; kind: string; title: string; body: string; link: string; read: number; created_at: string }[];
      const unread = (db.prepare('SELECT COUNT(*) n FROM staff_notifs WHERE staff_id = ? AND read = 0').get(req.staff!.id) as { n: number }).n;
      return { unread, items: rows.map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, link: n.link, read: !!n.read, at: n.created_at })) };
    });
    r.post('/notifications/read', async (req) => {
      const b = z.object({ id: z.number().int().optional() }).parse(req.body ?? {});
      if (b.id) db.prepare('UPDATE staff_notifs SET read = 1 WHERE id = ? AND staff_id = ?').run(b.id, req.staff!.id);
      else db.prepare('UPDATE staff_notifs SET read = 1 WHERE staff_id = ?').run(req.staff!.id);
      return { ok: true };
    });
    r.post('/push/subscribe', async (req) => {
      const b = z.object({ endpoint: z.string().url().max(800), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }).parse(req.body);
      saveSubscription(db, 'staff', req.staff!.id, b);
      return { ok: true };
    });
    r.post('/push/unsubscribe', async (req) => {
      dropSubscription(db, z.object({ endpoint: z.string().max(800) }).parse(req.body).endpoint);
      return { ok: true };
    });

    // ---------- announcements to students ----------
    const audienceSchema = z.object({ kind: z.enum(['all', 'grade', 'field', 'mine', 'student']), value: z.string().max(60).optional() });
    const recipients = (staffRow: StaffCtx, a: z.infer<typeof audienceSchema>): number[] => {
      const where: string[] = [];
      const args: unknown[] = [];
      if (a.kind === 'grade') (where.push('grade = ?'), args.push(a.value ?? ''));
      if (a.kind === 'field') (where.push('field = ?'), args.push(a.value ?? ''));
      if (a.kind === 'mine') (where.push('mentor_id = ?'), args.push(staffRow.id));
      if (a.kind === 'student') (where.push('id = ?'), args.push(Number(a.value)));
      // a mentor who sees only their own students can only reach them
      const sc = scopeFilter(staffRow);
      if (sc != null) (where.push('mentor_id = ?'), args.push(staffRow.id));
      return (db.prepare(`SELECT id FROM students ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`).all(...args) as { id: number }[]).map((x) => x.id);
    };
    r.post('/broadcast/count', async (req) => ({ count: recipients(req.staff!, audienceSchema.parse(req.body)).length }));
    r.post('/broadcast', async (req) => {
      const b = z.object({ title: z.string().max(80), body: z.string().max(500), audience: audienceSchema }).parse(req.body);
      if (!b.title.trim()) throw bad('عنوان اعلان رو بنویس.');
      if (!b.body.trim()) throw bad('متن اعلان رو بنویس.');
      const ids = recipients(req.staff!, b.audience);
      if (!ids.length) throw bad('هیچ دانش‌آموزی با این انتخاب نیست.');
      db.transaction(() => {
        const ins = db.prepare("INSERT INTO notifications(student_id, kind, title, body, icon) VALUES (?, 'broadcast', ?, ?, 'notifications')");
        for (const id of ids) ins.run(id, b.title.trim(), b.body.trim());
        db.prepare('INSERT INTO broadcasts(staff_id, title, body, audience, recipients) VALUES (?,?,?,?,?)').run(req.staff!.id, b.title.trim(), b.body.trim(), JSON.stringify(b.audience), ids.length);
      })();
      push(db, 'student', ids, { title: b.title.trim(), body: b.body.trim(), url: '/?open=notifs', tag: 'broadcast' });
      return { ok: true, sent: ids.length };
    });
    r.get('/broadcasts', async () =>
      (db.prepare('SELECT b.*, st.name by_name FROM broadcasts b LEFT JOIN staff st ON st.id = b.staff_id ORDER BY b.id DESC LIMIT 50').all() as { id: number; title: string; body: string; audience: string; recipients: number; created_at: string; by_name: string | null }[]).map((x) => ({
        id: x.id, title: x.title, body: x.body, audience: JSON.parse(x.audience), recipients: x.recipients, at: x.created_at, by: x.by_name,
      })),
    );

    // ---------- team ----------
    // competition: groups and their weekly history (read-only)
    r.get('/competition/groups', async (req) => {
      const sc = scopeFilter(req.staff!);
      const groups = allGroups(db);
      if (sc == null) return groups;
      // mentors with «assigned» scope only see groups that contain one of their students
      return groups.filter((g) => groupByKey(db, g.key)?.members.some((m) => m.mentor_id === sc));
    });
    r.get('/competition/history', async (req) => {
      const q = z.object({ group: z.string(), weeks: z.coerce.number().int().min(1).max(52).default(12) }).parse(req.query);
      const g = groupByKey(db, q.group);
      if (!g) throw notFound('گروه پیدا نشد.');
      const sc = scopeFilter(req.staff!);
      if (sc != null && !g.members.some((m) => m.mentor_id === sc)) throw notFound('گروه پیدا نشد.');
      const wk = weekRange();
      return {
        group: { key: g.key, name: g.name, size: g.members.length },
        current: { label: shortDate(wk.from) + ' تا ' + shortDate(wk.to), rows: board(db, g.members, wk.from, wk.to).filter((r) => r.exams > 0) },
        weeks: history(db, g.members, q.weeks),
      };
    });

    r.get('/team', async (req) => {
      requireArea(req.staff!, 'team', 'view');
      const rows = db.prepare('SELECT * FROM staff ORDER BY CASE role WHEN \'Owner\' THEN 0 WHEN \'Super Admin\' THEN 1 WHEN \'Admin\' THEN 2 ELSE 3 END, id').all() as StaffRow[];
      return rows.map((s) => ({ ...staffDTO(s), students: (db.prepare('SELECT COUNT(*) n FROM students WHERE mentor_id = ?').get(s.id) as { n: number }).n }));
    });
    /** Active staff (for mentor pickers) — visible to everyone. */
    r.get('/mentors', async () =>
      (db.prepare("SELECT * FROM staff WHERE status = 'active' ORDER BY id").all() as StaffRow[]).map((s) => ({ id: s.id, name: s.name, role: s.role })),
    );
    r.post('/team/invite', async (req) => {
      requireArea(req.staff!, 'team', 'full');
      const b = z.object({ phone: z.string(), role: z.enum(['Admin', 'Member']), access, scope: z.enum(['all', 'assigned']) }).parse(req.body);
      const phone = normPhone(b.phone);
      if (!phone) throw bad('شماره موبایل باید ۱۱ رقم و با ۰۹ شروع بشه.');
      if (db.prepare('SELECT 1 FROM staff WHERE phone = ?').get(phone)) throw bad('این شماره قبلاً عضو تیمه.');
      const id = db.prepare("INSERT INTO staff(phone, role, access, scope, status) VALUES (?,?,?,?, 'invited')").run(phone, b.role, JSON.stringify(b.access), b.scope).lastInsertRowid;
      // SMS delivery is an integration point; the invitee signs up in the panel with this phone.
      return staffDTO(getStaff(Number(id)));
    });
    r.put('/team/:id', async (req) => {
      requireArea(req.staff!, 'team', 'full');
      const id = Number((req.params as { id: string }).id);
      const t = getStaff(id);
      if (t.role === 'Owner') throw forbidden('دسترسی Owner قابل تغییر نیست.');
      if (t.role === 'Super Admin' && req.staff!.role !== 'Owner') throw forbidden();
      const b = z.object({ role: z.enum(ROLES), access, scope: z.enum(['all', 'assigned']) }).parse(req.body);
      if ((b.role === 'Owner' || b.role === 'Super Admin') && req.staff!.role !== 'Owner') throw forbidden('فقط Owner می‌تونه Super Admin تعیین کنه.');
      if (b.role === 'Owner') throw forbidden('Owner فقط یکیه.');
      db.prepare('UPDATE staff SET role = ?, access = ?, scope = ? WHERE id = ?').run(b.role, JSON.stringify(b.access), b.scope, id);
      return staffDTO(getStaff(id));
    });
    r.delete('/team/:id', async (req) => {
      requireArea(req.staff!, 'team', 'full');
      const id = Number((req.params as { id: string }).id);
      const t = getStaff(id);
      if (t.role === 'Owner') throw forbidden('Owner حذف نمی‌شه.');
      if (id === req.staff!.id) throw bad('خودت رو نمی‌تونی حذف کنی.');
      const owner = db.prepare("SELECT id FROM staff WHERE role = 'Owner' ORDER BY id LIMIT 1").get() as { id: number };
      db.transaction(() => {
        db.prepare('UPDATE students SET mentor_id = ? WHERE mentor_id = ?').run(owner.id, id);
        db.prepare('DELETE FROM staff WHERE id = ?').run(id);
      })();
      return { ok: true, movedTo: owner.id };
    });
  });
}
