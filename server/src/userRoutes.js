// What a normal user does next to the administrator: report an incident on a road (approved or
// rejected by an administrator or researcher; an approved one blocks the road in the live run) and
// see their own driving trips. Every route needs a signed-in session.
import { z } from 'zod';
import { createFleet, ensureCar } from './fleet.js';
import { ApproveSchema, RejectSchema, ReportSchema } from './protocol.js';

const MAX_PENDING = 3; // reports one user may have waiting for an answer

const invalid = (res, parsed) => res.status(400).json({ error: 'Invalid input', code: 'invalid',
  issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });

export function registerUserRoutes(app, { db, live, auth, requireAuth, requireRole }) {
  const operator = requireRole('ADMIN', 'RESEARCHER');
  const isOperator = (user) => user.role === 'ADMIN' || user.role === 'RESEARCHER';

  // Roads of the running network (junction-internal edges excluded); empty while nothing runs
  const roads = () => (live.network?.edges ?? []).map((e) => e.id).filter((id) => !id.startsWith(':'));
  const running = () => Boolean(live.proc) && Boolean(live.current) && !live.sawFinalStatus;

  // ---- incident reports ----------------------------------------------------------------------
  // Operators see every report (waiting ones first); a user sees only their own
  app.get('/api/reports', requireAuth, (req, res) => {
    const all = isOperator(req.user) && req.query.mine !== '1';
    res.json({ reports: db.listReports(all ? null : req.user.id), running: running() });
  });

  app.post('/api/reports', requireAuth, (req, res) => {
    const parsed = ReportSchema.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res, parsed);
    const known = roads();
    if (known.length && !known.includes(parsed.data.edge)) return res.status(400).json({ error: 'Unknown road', code: 'unknown_road' });
    if (db.pendingReports(req.user.id) >= MAX_PENDING) {
      return res.status(429).json({ error: `You already have ${MAX_PENDING} reports waiting for an answer`, code: 'too_many' });
    }
    const id = db.createReport({ ...parsed.data, user_id: req.user.id, user_name: req.user.name });
    auth.audit(req, 'report_create', { target: String(id), detail: `${parsed.data.type} on ${parsed.data.edge}` });
    live.reportsChanged();
    return res.status(201).json({ report: db.getReport(id) });
  });

  // The pending report with this id, or the answer explaining why there is none
  const pending = (req, res) => {
    const report = db.getReport(Number(req.params.id) || 0);
    if (!report) res.status(404).json({ error: 'No such report', code: 'not_found' });
    else if (report.status !== 'pending') res.status(409).json({ error: `This report is already ${report.status}`, code: 'decided' });
    else return report;
    return null;
  };

  app.post('/api/reports/:id/approve', operator, (req, res) => {
    const parsed = ApproveSchema.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res, parsed);
    const report = pending(req, res);
    if (!report) return undefined;
    if (!running()) return res.status(409).json({ error: 'Start a live run first: the report is put on the road of the running simulation', code: 'not_running' });
    if (!roads().includes(report.edge)) {
      return res.status(409).json({ error: `The running network has no road ${report.edge}`, code: 'unknown_road' });
    }
    const { duration_s } = parsed.data;
    if (!live.proc.send({ cmd: 'incident', id: report.id, edge: report.edge, type: report.type, duration: duration_s })) {
      return res.status(409).json({ error: 'The simulation is not accepting commands', code: 'not_running' });
    }
    db.decideReport(report.id, { status: 'approved', duration_s, run_id: live.current.run_id, decided_by: req.user.name });
    auth.audit(req, 'report_approve', { target: String(report.id), detail: `${report.type} on ${report.edge} for ${duration_s} s` });
    live.reportsChanged();
    return res.json({ report: db.getReport(report.id) });
  });

  app.post('/api/reports/:id/reject', operator, (req, res) => {
    const parsed = RejectSchema.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res, parsed);
    const report = pending(req, res);
    if (!report) return undefined;
    db.decideReport(report.id, { status: 'rejected', note: parsed.data.note || null, decided_by: req.user.name });
    auth.audit(req, 'report_reject', { target: String(report.id), detail: parsed.data.note });
    live.reportsChanged();
    return res.json({ report: db.getReport(report.id) });
  });

  // The road is clear again before the time is up
  app.post('/api/reports/:id/clear', operator, (req, res) => {
    const report = db.getReport(Number(req.params.id) || 0);
    if (!report) return res.status(404).json({ error: 'No such report', code: 'not_found' });
    if (report.status !== 'approved') return res.status(409).json({ error: 'Only an approved report can be cleared', code: 'decided' });
    if (running()) live.proc.send({ cmd: 'incident_clear', id: report.id });
    db.endReport(report.id);
    auth.audit(req, 'report_clear', { target: String(report.id) });
    live.reportsChanged();
    return res.json({ report: db.getReport(report.id) });
  });

  // ---- driving trips -------------------------------------------------------------------------
  // A user's own trips; administrators may ask for everyone's with ?all=1
  app.get('/api/driver/trips', requireAuth, (req, res) => {
    const all = req.query.all === '1' && req.user.role === 'ADMIN';
    res.json({ trips: db.listTripsOf(all ? null : req.user.id), all });
  });

  // ---- driver profiles -----------------------------------------------------------------------
  // An account, its registered car (created on first use), its trips and its incident reports
  const profileOf = (id) => {
    const car = ensureCar(db, id);
    const u = db.getUserById(id);
    if (!u) return null;
    const reports = db.listReports(id, 500);
    const trips = db.listTripsOf(id, 500);
    return {
      user: { id: u.id, username: u.username, name: u.name, email: u.email, role: u.role, status: u.status,
        created_at: u.created_at, last_login_at: u.last_login_at },
      car,
      driving_now: Boolean(live.driver?.seat) && trips[0]?.status === 'driving',
      trips,
      reports: { total: reports.length, approved: reports.filter((r) => r.status !== 'pending' && r.status !== 'rejected').length },
    };
  };

  app.get('/api/profile', requireAuth, (req, res) => res.json(profileOf(req.user.id)));

  const admin = requireRole('ADMIN');
  app.get('/api/drivers', admin, (_req, res) => res.json({ drivers: db.listDrivers() }));

  app.get('/api/drivers/:id', admin, (req, res) => {
    const id = Number(req.params.id);
    const profile = Number.isInteger(id) && id > 0 ? profileOf(id) : null;
    if (!profile) return res.status(404).json({ error: 'No such user', code: 'not_found' });
    return res.json(profile);
  });

  // Driver accounts user1 … user<count>, each with a car of the same name. New accounts get the
  // given password, or a random one each; passwords are shown once, in this answer only.
  app.post('/api/fleet', admin, async (req, res) => {
    const parsed = FleetSchema.safeParse(req.body ?? {});
    if (!parsed.success) return invalid(res, parsed);
    const domain = String(req.user.email).split('@')[1] || 'vanet.local';
    const accounts = await createFleet(db, { ...parsed.data, domain, hashPassword: auth.hashPassword });
    const made = accounts.filter((a) => a.created).length;
    auth.audit(req, 'fleet_create', { target: `user1-user${parsed.data.count}`, detail: `${made} new accounts` });
    return res.status(made ? 201 : 200).json({ accounts });
  });
}

const FleetSchema = z.object({
  count: z.coerce.number().int().min(1).max(100),
  password: z.string().min(10, 'Password must be at least 10 characters').max(72).optional().or(z.literal('').transform(() => undefined)),
}).strict();
