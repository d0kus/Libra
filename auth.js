const session = require('express-session');
const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const hashPassword = promisify(scrypt);
const librarian = { login: 'librarian', role: 'librarian' };
const administrator = { login: 'admin', role: 'administrator' };
const cookieName = 'libra.sid';

function getAccount(role) {
  return role === administrator.role ? administrator : librarian;
}

function canSetUp(account, req) {
  return account.role === librarian.role || req.session.role === librarian.role;
}

function requireRole(role, message) {
  return (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (req.session.role !== role) {
      return res.status(req.session.role ? 403 : 401).json({ error: message });
    }
    next();
  };
}

const requireLibrarian = requireRole(librarian.role, 'Войдите как библиотекарь.');
const requireAdministrator = requireRole(administrator.role, 'Войдите как администратор.');

function requireLibrarianPage(req, res, next) {
  res.set('Cache-Control', 'no-store');
  if (req.session.role !== librarian.role) {
    const page = req.path.toLowerCase().startsWith('/readers') ? '/readers' : '/loans';
    return res.redirect(`/login?next=${encodeURIComponent(page)}`);
  }
  next();
}

function requireAdministratorPage(req, res, next) {
  res.set('Cache-Control', 'no-store');
  if (req.session.role !== administrator.role) {
    if (req.path.toLowerCase().startsWith('/admin/readers')) {
      return res.redirect('/admin/login?next=%2Fadmin%2Freaders');
    }
    return res.redirect('/admin/login');
  }
  next();
}

function startSession(req, res, next, role) {
  req.session.regenerate((error) => {
    if (error) return next(error);
    req.session.role = role;
    res.sendStatus(204);
  });
}

function addAuth(app, db, parseJson) {
  const findUser = db.prepare(`
    SELECT password_salt, password_hash
    FROM users
    WHERE login = ? AND role = ?
  `);
  const createUser = db.prepare(`
    INSERT INTO users (login, role, password_salt, password_hash)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (login) DO NOTHING
  `);

  app.use(session({
    name: cookieName,
    secret: randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'strict', maxAge: 8 * 60 * 60 * 1000 },
  }));

  app.use('/api/auth', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/auth', (req, res) => {
    const account = getAccount(req.query.role);
    const currentUser = req.session.role ? getAccount(req.session.role) : null;
    res.json({
      login: account.login,
      authenticated: req.session.role === account.role,
      setupRequired: !findUser.get(account.login, account.role),
      canSetUp: canSetUp(account, req),
      currentUser,
    });
  });

  app.post('/api/auth/setup', parseJson, async (req, res, next) => {
    const account = getAccount(req.body?.role);
    if (!canSetUp(account, req)) {
      return res.status(403).json({ error: 'Сначала войдите как библиотекарь.' });
    }

    const alreadySetUp = 'Пароль уже создан. Обновите страницу и войдите.';
    if (findUser.get(account.login, account.role)) {
      return res.status(409).json({ error: alreadySetUp });
    }

    const password = req.body?.password;
    if (typeof password !== 'string' || password.length < 8 || password.length > 128 || !password.trim()) {
      return res.status(400).json({ error: 'Придумайте пароль длиной от 8 до 128 символов.' });
    }

    const salt = randomBytes(16).toString('hex');
    const hash = await hashPassword(password, salt, 64);
    if (createUser.run(account.login, account.role, salt, hash.toString('hex')).changes === 0) {
      return res.status(409).json({ error: alreadySetUp });
    }
    startSession(req, res, next, account.role);
  });

  app.post('/api/auth/login', parseJson, async (req, res, next) => {
    const { login, password, role } = req.body ?? {};
    const account = getAccount(role);
    const invalidLogin = 'Неверный логин или пароль.';
    if (typeof login !== 'string' || login.trim() !== account.login || typeof password !== 'string' || password.length > 128) {
      return res.status(401).json({ error: invalidLogin });
    }

    const user = findUser.get(account.login, account.role);
    if (!user) {
      return res.status(401).json({ error: invalidLogin });
    }

    const hash = await hashPassword(password, user.password_salt, 64);
    if (!timingSafeEqual(hash, Buffer.from(user.password_hash, 'hex'))) {
      return res.status(401).json({ error: invalidLogin });
    }
    startSession(req, res, next, account.role);
  });

  app.post('/logout', (req, res, next) => {
    req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie(cookieName);
      res.redirect(303, '/');
    });
  });
}

module.exports = {
  addAuth,
  requireLibrarian,
  requireLibrarianPage,
  requireAdministrator,
  requireAdministratorPage,
};
