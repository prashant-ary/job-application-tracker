require("dotenv").config({ quiet: true });

const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const express = require("express");
const jwt = require("jsonwebtoken");
const nodemailer = require("nodemailer");
const path = require("path");
const { Pool } = require("pg");

const app = express();
const PORT = process.env.PORT || 3000;
const DATABASE_URL = process.env.DATABASE_URL;
const JWT_SECRET = process.env.JWT_SECRET || "replace-this-secret-before-production";
const APP_URL = process.env.APP_URL || `http://localhost:${PORT}`;
const STATUSES = new Set(["Applied", "Interview", "Offer", "Rejected"]);

if (!DATABASE_URL) {
  console.warn("DATABASE_URL is not set. Add it to .env before using the API.");
}

const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: process.env.PGSSLMODE === "require" ? { rejectUnauthorized: false } : undefined
});

const asyncHandler = (handler) => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

function createToken(user) {
  return jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: "7d" });
}

function createResetToken() {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

  return { token, tokenHash };
}

function createTransporter() {
  if (!process.env.SMTP_HOST) {
    return null;
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === "true",
    auth:
      process.env.SMTP_USER && process.env.SMTP_PASS
        ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS
          }
        : undefined
  });
}

async function sendPasswordResetEmail(user, resetUrl) {
  const transporter = createTransporter();

  if (!transporter) {
    return false;
  }

  await transporter.sendMail({
    from: process.env.EMAIL_FROM || "Job Application Tracker <no-reply@example.com>",
    to: user.email,
    subject: "Reset your Job Application Tracker password",
    text: `Hi ${user.name},\n\nUse this link to reset your password:\n${resetUrl}\n\nThis link expires in 1 hour.`,
    html: `
      <p>Hi ${user.name},</p>
      <p>Use this link to reset your password:</p>
      <p><a href="${resetUrl}">${resetUrl}</a></p>
      <p>This link expires in 1 hour.</p>
    `
  });

  return true;
}

function normalizeApplication(body) {
  return {
    company: String(body.company || "").trim(),
    role: String(body.role || "").trim(),
    link: String(body.link || "").trim(),
    notes: String(body.notes || "").trim(),
    status: body.status || "Applied"
  };
}

function validateApplication(application) {
  const errors = [];

  if (!application.company) errors.push("Company is required.");
  if (!application.role) errors.push("Role is required.");

  if (application.status && !STATUSES.has(application.status)) {
    errors.push("Status must be Applied, Interview, Offer, or Rejected.");
  }

  if (application.link) {
    try {
      new URL(application.link);
    } catch {
      errors.push("Link must be a valid URL.");
    }
  }

  return errors;
}

function normalizeReminder(body) {
  return {
    applicationId: Number(body.applicationId),
    message: String(body.message || "").trim(),
    remindAt: body.remindAt,
    completed: Boolean(body.completed)
  };
}

function validateReminder(reminder) {
  const errors = [];

  if (!Number.isInteger(reminder.applicationId)) {
    errors.push("Application is required.");
  }

  if (!reminder.message) {
    errors.push("Reminder message is required.");
  }

  if (!reminder.remindAt || Number.isNaN(new Date(reminder.remindAt).getTime())) {
    errors.push("Reminder date is required.");
  }

  return errors;
}

function mapApplication(row) {
  return {
    id: row.id,
    company: row.company,
    role: row.role,
    link: row.link || "",
    notes: row.notes || "",
    status: row.status,
    date: row.created_at
  };
}

function mapReminder(row) {
  return {
    id: row.id,
    applicationId: row.application_id,
    message: row.message,
    remindAt: row.remind_at,
    completed: row.completed,
    createdAt: row.created_at,
    applicationCompany: row.application_company,
    applicationRole: row.application_role
  };
}

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS applications (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      company TEXT NOT NULL,
      role TEXT NOT NULL,
      link TEXT,
      notes TEXT,
      status TEXT NOT NULL CHECK (status IN ('Applied', 'Interview', 'Offer', 'Rejected')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
      message TEXT NOT NULL,
      remind_at TIMESTAMPTZ NOT NULL,
      completed BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS applications_user_id_created_at_idx
      ON applications(user_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS reminders_user_id_remind_at_idx
      ON reminders(user_id, remind_at ASC);

    CREATE INDEX IF NOT EXISTS password_reset_tokens_token_hash_idx
      ON password_reset_tokens(token_hash);
  `);
}

async function authenticate(req, res, next) {
  const header = req.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!token) {
    return res.status(401).json({ errors: ["Please log in first."] });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const result = await pool.query("SELECT id, name, email FROM users WHERE id = $1", [payload.id]);

    if (!result.rows.length) {
      return res.status(401).json({ errors: ["Please log in again."] });
    }

    req.user = result.rows[0];
    next();
  } catch {
    res.status(401).json({ errors: ["Please log in again."] });
  }
}

app.post("/api/auth/signup", asyncHandler(async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const errors = [];

  if (!name) errors.push("Name is required.");
  if (!email || !email.includes("@")) errors.push("Valid email is required.");
  if (password.length < 8) errors.push("Password must be at least 8 characters.");

  if (errors.length) {
    return res.status(400).json({ errors });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      "INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email",
      [name, email, passwordHash]
    );
    const user = result.rows[0];

    res.status(201).json({ user, token: createToken(user) });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ errors: ["An account with that email already exists."] });
    }

    console.error(error);
    res.status(500).json({ errors: ["Could not create account."] });
  }
}));

app.post("/api/auth/login", asyncHandler(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");

  const result = await pool.query("SELECT id, name, email, password_hash FROM users WHERE email = $1", [email]);
  const user = result.rows[0];

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ errors: ["Email or password is incorrect."] });
  }

  res.json({
    user: { id: user.id, name: user.name, email: user.email },
    token: createToken(user)
  });
}));

app.post("/api/auth/forgot-password", asyncHandler(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const genericResponse = {
    message: "If an account exists for that email, a password reset link has been sent."
  };

  if (!email || !email.includes("@")) {
    return res.status(400).json({ errors: ["Valid email is required."] });
  }

  const result = await pool.query("SELECT id, name, email FROM users WHERE email = $1", [email]);
  const user = result.rows[0];

  if (!user) {
    return res.json(genericResponse);
  }

  const { token, tokenHash } = createResetToken();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

  await pool.query("DELETE FROM password_reset_tokens WHERE user_id = $1 OR expires_at < NOW()", [user.id]);
  await pool.query(
    "INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)",
    [user.id, tokenHash, expiresAt]
  );

  const resetUrl = `${APP_URL}/?resetToken=${token}`;
  let emailSent = false;

  try {
    emailSent = await sendPasswordResetEmail(user, resetUrl);
  } catch (error) {
    console.error("Could not send password reset email.");
    console.error(error.message);
  }

  res.json({
    ...genericResponse,
    emailSent,
    resetUrl: emailSent ? undefined : resetUrl
  });
}));

app.post("/api/auth/reset-password", asyncHandler(async (req, res) => {
  const token = String(req.body.token || "");
  const password = String(req.body.password || "");

  if (!token) {
    return res.status(400).json({ errors: ["Reset token is required."] });
  }

  if (password.length < 8) {
    return res.status(400).json({ errors: ["Password must be at least 8 characters."] });
  }

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const result = await pool.query(
    `SELECT password_reset_tokens.id, password_reset_tokens.user_id, users.name, users.email
     FROM password_reset_tokens
     JOIN users ON users.id = password_reset_tokens.user_id
     WHERE password_reset_tokens.token_hash = $1
       AND password_reset_tokens.used_at IS NULL
       AND password_reset_tokens.expires_at > NOW()`,
    [tokenHash]
  );
  const reset = result.rows[0];

  if (!reset) {
    return res.status(400).json({ errors: ["Reset link is invalid or expired."] });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [passwordHash, reset.user_id]);
  await pool.query("UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1", [reset.id]);

  const user = { id: reset.user_id, name: reset.name, email: reset.email };

  res.json({ user, token: createToken(user) });
}));

app.get("/api/auth/me", authenticate, (req, res) => {
  res.json({ user: req.user });
});

app.get("/api/applications", authenticate, asyncHandler(async (req, res) => {
  const result = await pool.query(
    "SELECT * FROM applications WHERE user_id = $1 ORDER BY created_at DESC",
    [req.user.id]
  );

  res.json(result.rows.map(mapApplication));
}));

app.post("/api/applications", authenticate, asyncHandler(async (req, res) => {
  const payload = normalizeApplication(req.body);
  const errors = validateApplication(payload);

  if (errors.length) {
    return res.status(400).json({ errors });
  }

  const result = await pool.query(
    `INSERT INTO applications (user_id, company, role, link, notes, status)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [req.user.id, payload.company, payload.role, payload.link || null, payload.notes || null, payload.status]
  );

  res.status(201).json(mapApplication(result.rows[0]));
}));

app.put("/api/applications/:id", authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const currentResult = await pool.query("SELECT * FROM applications WHERE id = $1 AND user_id = $2", [
    id,
    req.user.id
  ]);

  if (!currentResult.rows.length) {
    return res.status(404).json({ errors: ["Application not found."] });
  }

  const current = mapApplication(currentResult.rows[0]);
  const payload = normalizeApplication({ ...current, ...req.body });
  const errors = validateApplication(payload);

  if (errors.length) {
    return res.status(400).json({ errors });
  }

  const result = await pool.query(
    `UPDATE applications
     SET company = $1, role = $2, link = $3, notes = $4, status = $5, updated_at = NOW()
     WHERE id = $6 AND user_id = $7
     RETURNING *`,
    [payload.company, payload.role, payload.link || null, payload.notes || null, payload.status, id, req.user.id]
  );

  res.json(mapApplication(result.rows[0]));
}));

app.delete("/api/applications/:id", authenticate, asyncHandler(async (req, res) => {
  const result = await pool.query("DELETE FROM applications WHERE id = $1 AND user_id = $2 RETURNING id", [
    Number(req.params.id),
    req.user.id
  ]);

  if (!result.rows.length) {
    return res.status(404).json({ errors: ["Application not found."] });
  }

  res.status(204).end();
}));

app.get("/api/reminders", authenticate, asyncHandler(async (req, res) => {
  const result = await pool.query(
    `SELECT reminders.*, applications.company AS application_company, applications.role AS application_role
     FROM reminders
     JOIN applications ON applications.id = reminders.application_id
     WHERE reminders.user_id = $1
     ORDER BY reminders.completed ASC, reminders.remind_at ASC`,
    [req.user.id]
  );

  res.json(result.rows.map(mapReminder));
}));

app.post("/api/reminders", authenticate, asyncHandler(async (req, res) => {
  const payload = normalizeReminder(req.body);
  const errors = validateReminder(payload);

  if (errors.length) {
    return res.status(400).json({ errors });
  }

  const applicationResult = await pool.query("SELECT id FROM applications WHERE id = $1 AND user_id = $2", [
    payload.applicationId,
    req.user.id
  ]);

  if (!applicationResult.rows.length) {
    return res.status(404).json({ errors: ["Application not found."] });
  }

  const result = await pool.query(
    `INSERT INTO reminders (user_id, application_id, message, remind_at, completed)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [req.user.id, payload.applicationId, payload.message, new Date(payload.remindAt), payload.completed]
  );

  const reminder = await pool.query(
    `SELECT reminders.*, applications.company AS application_company, applications.role AS application_role
     FROM reminders
     JOIN applications ON applications.id = reminders.application_id
     WHERE reminders.id = $1 AND reminders.user_id = $2`,
    [result.rows[0].id, req.user.id]
  );

  res.status(201).json(mapReminder(reminder.rows[0]));
}));

app.put("/api/reminders/:id", authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const currentResult = await pool.query("SELECT * FROM reminders WHERE id = $1 AND user_id = $2", [
    id,
    req.user.id
  ]);

  if (!currentResult.rows.length) {
    return res.status(404).json({ errors: ["Reminder not found."] });
  }

  const current = currentResult.rows[0];
  const payload = normalizeReminder({
    applicationId: current.application_id,
    message: current.message,
    remindAt: current.remind_at,
    completed: current.completed,
    ...req.body
  });
  const errors = validateReminder(payload);

  if (errors.length) {
    return res.status(400).json({ errors });
  }

  const applicationResult = await pool.query("SELECT id FROM applications WHERE id = $1 AND user_id = $2", [
    payload.applicationId,
    req.user.id
  ]);

  if (!applicationResult.rows.length) {
    return res.status(404).json({ errors: ["Application not found."] });
  }

  const result = await pool.query(
    `UPDATE reminders
     SET application_id = $1, message = $2, remind_at = $3, completed = $4
     WHERE id = $5 AND user_id = $6
     RETURNING *`,
    [payload.applicationId, payload.message, new Date(payload.remindAt), payload.completed, id, req.user.id]
  );

  res.json(mapReminder(result.rows[0]));
}));

app.delete("/api/reminders/:id", authenticate, asyncHandler(async (req, res) => {
  const result = await pool.query("DELETE FROM reminders WHERE id = $1 AND user_id = $2 RETURNING id", [
    Number(req.params.id),
    req.user.id
  ]);

  if (!result.rows.length) {
    return res.status(404).json({ errors: ["Reminder not found."] });
  }

  res.status(204).end();
}));

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.use((error, req, res, next) => {
  console.error(error);
  res.status(500).json({ errors: ["Something went wrong on the server."] });
});

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Job Application Tracker running at http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Could not connect to PostgreSQL or initialize tables.");
    console.error(error.message);
    process.exit(1);
  });
