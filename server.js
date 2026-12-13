// Autotrader Nexus backend: owner auth, EA vault, license keys, real email.
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DB_FILE = path.join(__dirname, 'data.json');
const PROD = process.env.NODE_ENV === 'production';
const mailer = process.env.SMTP_HOST ? nodemailer.createTransport({
  host: process.env.SMTP_HOST, port: +(process.env.SMTP_PORT || 465),
  secure: +(process.env.SMTP_PORT || 465) === 465,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
}) : null;

let db = { owner: null, robots: [], keys: [], blocked: [], sessions: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) }; } catch (e) {}
const save = () => { fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db)); fs.renameSync(DB_FILE + '.tmp', DB_FILE); };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const safeEq = (a, b) => { const x = Buffer.from(sha(a)), y = Buffer.from(sha(b)); return crypto.timingSafeEqual(x, y); };

async function sendMail(to, subject, html) {
  if (!mailer) { console.warn('[mail] SMTP not configured, not sent:', subject, '->', to); return false; }
  try { await mailer.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, html }); return true; }
  catch (e) { console.error('[mail] failed:', e.message); return false; }
}

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'"],
  styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://cdn.jsdelivr.net'], fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com', 'https://cdn.jsdelivr.net'],
  imgSrc: ["'self'", 'data:', 'blob:', 'https:'], connectSrc: ["'self'"] } } }));
app.use(express.json({ limit: '6mb' }));

// The Android app (served from its own origin) calls this credential-less public endpoint.
app.use('/api/activate', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// /app is the client web app (same UI as the Android APK). It uses Tailwind's CDN and inline scripts.
app.use(/^\/app(\.html)?$/, (req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob:; connect-src 'self'");
  next();
});

// Real APK download. Put the built file at downloads/autotrader-nexus.apk
app.get('/download/android', (req, res) => {
  const f = path.join(__dirname, 'downloads', 'autotrader-nexus.apk');
  if (!fs.existsSync(f)) return res.status(404).type('html').send('<h2>APK not uploaded yet</h2><p>The owner has not published the Android app. Use the <a href="/app">web app</a> meanwhile.</p>');
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.download(f, 'Autotrader-Nexus.apk');
});

const cookieOpts = { httpOnly: true, sameSite: 'strict', secure: PROD, maxAge: 8 * 3600 * 1000, path: '/' };
const getCookie = req => (/(?:^|; )nx_sid=([a-f0-9]+)/.exec(req.headers.cookie || '') || [])[1];
const authed = req => { const s = db.sessions[sha(getCookie(req) || 'x')]; return s && s.exp > Date.now(); };
const needOwner = (req, res, next) => {
  if (!authed(req)) return res.status(401).json({ error: 'Not signed in' });
  if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-requested-with'] !== 'nexus') return res.status(403).json({ error: 'Bad request' });
  next();
};
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, standardHeaders: true });
const activateLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true });

const clientIp = req => req.ip;
const isBlocked = req => db.blocked.some(b => b.ip === clientIp(req));

async function intrusion(req, email, reason) {
  const rec = { email: String(email).slice(0, 120) || '(empty)', ip: clientIp(req), device: String(req.headers['user-agent'] || '').slice(0, 120), reason, timestamp: new Date().toISOString() };
  db.blocked.unshift(rec); db.blocked = db.blocked.slice(0, 200); save();
  if (db.owner) await sendMail(db.owner.email, 'Security alert: blocked sign-in attempt',
    `<h2>Blocked sign-in attempt</h2><p><b>Email tried:</b> ${esc(rec.email)}<br><b>IP:</b> ${esc(rec.ip)}<br><b>Device:</b> ${esc(rec.device)}<br><b>Reason:</b> ${esc(reason)}<br><b>Time:</b> ${esc(rec.timestamp)}</p><p>This IP has been blocked from owner sign-in.</p>`);
  return rec;
}

const publicState = req => {
  const ok = authed(req);
  return { ownerBound: !!db.owner, authed: ok, blocked: isBlocked(req), mailConfigured: !!mailer,
    ...(ok ? { owner: db.owner.email, robots: db.robots, keys: db.keys.map(({ deviceId, ...k }) => ({ ...k, bound: !!deviceId })), intrusions: db.blocked } : {}) };
};

app.get('/api/state', (req, res) => res.json(publicState(req)));

app.post('/api/owner/bind', loginLimiter, async (req, res) => {
  if (db.owner) return res.status(403).json({ error: 'Owner already configured' });
  const { email, password, setupToken } = req.body || {};
  if (!process.env.SETUP_TOKEN || !safeEq(String(setupToken || ''), process.env.SETUP_TOKEN)) return res.status(403).json({ error: 'Invalid setup code' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || '') || String(password || '').length < 10) return res.status(400).json({ error: 'Valid email and a password of 10+ characters required' });
  db.owner = { email: email.trim().toLowerCase(), hash: await bcrypt.hash(password, 12), fails: 0, lockedUntil: 0 };
  save(); res.json({ ok: true });
});

app.post('/api/login', loginLimiter, async (req, res) => {
  if (!db.owner) return res.status(400).json({ error: 'Owner not configured' });
  if (isBlocked(req)) return res.status(403).json({ error: 'blocked' });
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  const password = String((req.body || {}).password || '');
  if (email !== db.owner.email) { const rec = await intrusion(req, email, 'Unrecognized email'); return res.status(403).json({ error: 'blocked', intrusion: rec }); }
  if (db.owner.lockedUntil > Date.now()) return res.status(429).json({ error: 'Account temporarily locked. Try again later.' });
  if (!(await bcrypt.compare(password, db.owner.hash))) {
    db.owner.fails++;
    if (db.owner.fails >= 5) { db.owner.fails = 0; db.owner.lockedUntil = Date.now() + 15 * 60 * 1000; await intrusion(req, email, '5 wrong passwords: account locked 15 min'); }
    save(); return res.status(401).json({ error: 'Incorrect email or password' });
  }
  db.owner.fails = 0; save();
  const sid = crypto.randomBytes(32).toString('hex');
  db.sessions[sha(sid)] = { exp: Date.now() + 8 * 3600 * 1000 }; save();
  res.cookie('nx_sid', sid, cookieOpts).json({ ok: true });
});

app.post('/api/logout', (req, res) => { delete db.sessions[sha(getCookie(req) || 'x')]; save(); res.clearCookie('nx_sid').json({ ok: true }); });

app.post('/api/blocked/clear', needOwner, (req, res) => { db.blocked = []; save(); res.json({ ok: true }); });

// ---- EA vault ----
const cleanRobot = b => ({ id: b.id, fileName: String(b.fileName).slice(0, 100), fileSize: String(b.fileSize || '').slice(0, 20), customized: !!b.customized,
  displayName: String(b.displayName || b.fileName).slice(0, 100), pictureUrl: String(b.pictureUrl || ''), gifMode: String(b.gifMode || 'none'), gifUrl: String(b.gifUrl || ''), pairs: String(b.pairs || '').slice(0, 200) });
app.post('/api/robots', needOwner, (req, res) => { const r = cleanRobot({ ...req.body, id: 'bot-' + crypto.randomBytes(6).toString('hex') }); db.robots.unshift(r); save(); res.json(r); });
app.put('/api/robots/:id', needOwner, (req, res) => {
  const i = db.robots.findIndex(r => r.id === req.params.id); if (i < 0) return res.status(404).json({ error: 'Not found' });
  db.robots[i] = cleanRobot({ ...db.robots[i], ...req.body, id: req.params.id }); save(); res.json(db.robots[i]);
});
app.delete('/api/robots/:id', needOwner, (req, res) => { db.robots = db.robots.filter(r => r.id !== req.params.id); db.keys = db.keys.filter(k => k.robotId !== req.params.id); save(); res.json({ ok: true }); });

// ---- License keys ----
const newKey = () => { const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const p = () => Array.from(crypto.randomBytes(4), b => c[b % c.length]).join(''); let k; do k = `ATN-${p()}-${p()}-${p()}`; while (db.keys.some(x => x.key === k)); return k; };
app.post('/api/keys', needOwner, async (req, res) => {
  const { robotId, mt5Account, mt5Server, clientEmail } = req.body || {};
  const bot = db.robots.find(r => r.id === robotId);
  if (!bot || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clientEmail || '') || !mt5Account) return res.status(400).json({ error: 'Robot, MT5 account and valid client email required' });
  const rec = { key: newKey(), robotId, robotName: bot.displayName, mt5Account: String(mt5Account).slice(0, 30), mt5Server: String(mt5Server || '').slice(0, 60), clientEmail: clientEmail.trim().toLowerCase(), deviceId: null, revoked: false, createdAt: new Date().toISOString() };
  db.keys.unshift(rec); save();
  const emailed = await sendMail(rec.clientEmail, `Your Autotrader Nexus license key for ${bot.displayName}`,
    `<h2>Autotrader Nexus</h2><p>Your license key for <b>${esc(rec.robotName)}</b> (MT5 ${esc(rec.mt5Account)} / ${esc(rec.mt5Server)}):</p><p style="font-size:20px;font-family:monospace"><b>${rec.key}</b></p><p>Open the Autotrader Nexus app, enter this key and this email address (${esc(rec.clientEmail)}). The key locks to the first device that activates it.</p>`);
  res.json({ key: rec.key, emailed });
});
app.post('/api/keys/:key/revoke', needOwner, (req, res) => { const k = db.keys.find(x => x.key === req.params.key); if (k) { k.revoked = true; save(); } res.json({ ok: true }); });
app.post('/api/keys/:key/reset-device', needOwner, (req, res) => { const k = db.keys.find(x => x.key === req.params.key); if (k) { k.deviceId = null; save(); } res.json({ ok: true }); });

// ---- Client app activation (public) ----
app.post('/api/activate', activateLimiter, (req, res) => {
  const key = String((req.body || {}).key || '').trim().toUpperCase(), email = String((req.body || {}).email || '').trim().toLowerCase(), dev = String((req.body || {}).deviceId || '').slice(0, 80);
  const k = db.keys.find(x => x.key === key);
  if (!k || k.revoked || k.clientEmail !== email || !dev || (k.deviceId && k.deviceId !== dev)) return res.status(403).json({ error: 'Access denied' });
  if (!k.deviceId) { k.deviceId = dev; save(); }
  const bot = db.robots.find(r => r.id === k.robotId);
  res.json({ ok: true, robot: bot || null });
});

// Serve static assets (css/, js/, img/) from public/
app.use(express.static(path.join(__dirname, 'public')));

// Serve HTML pages from client/
const sendHtml = name => (req, res) => res.sendFile(path.join(__dirname, 'client', name));
app.get('/', sendHtml('index.html'));
app.get(['/index', '/index.html'], sendHtml('index.html'));
app.get(['/signin', '/signin.html'], sendHtml('signin.html'));
app.get(['/dashboard', '/dashboard.html'], sendHtml('dashboard.html'));
app.get(['/app', '/app.html'], sendHtml('app.html'));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Autotrader Nexus running on port ' + PORT);
});
