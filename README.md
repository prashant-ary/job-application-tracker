# Job Application Tracker

A persisted job application tracker MVP with user accounts, PostgreSQL storage, application status tracking, and reminders.

## Features

- Create an account and log in.
- Store applications per user in PostgreSQL.
- Add applications with company, role, link, notes, and status.
- View, search, filter, update, and delete applications.
- Add reminders tied to specific applications.
- Mark reminders complete or delete them.
- Enable browser notifications for due reminders while the app is open.
- Request password reset links by email when SMTP is configured.
- See dashboard counts by status.

## Setup

1. Create a PostgreSQL database named `job_tracker`.
2. Copy `.env.example` to `.env`.
3. Update `DATABASE_URL` and `JWT_SECRET` in `.env`.
4. Install dependencies and start the app:

```bash
npm install
npm start
```

Then open `http://localhost:3000`.

The server creates the required tables automatically on startup:

- `users`
- `applications`
- `reminders`

## Environment

```bash
DATABASE_URL=postgres://postgres:postgres@localhost:5432/job_tracker
JWT_SECRET=change-this-to-a-long-random-secret
APP_URL=http://localhost:3000
PORT=3000

SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
EMAIL_FROM=Job Application Tracker <no-reply@example.com>
```

SMTP settings are optional. If they are not configured, password reset requests return a local reset link in the app so you can test the flow during development.

For hosted PostgreSQL providers that require SSL, set `PGSSLMODE=require`.

## Deploy

This app is ready to deploy as a Node.js web service with PostgreSQL. The included `render.yaml` is configured for Render, and `Procfile` works for platforms that use Procfile-based Node apps.

### Render Blueprint

1. Push this project to a GitHub repository.
2. In Render, create a new Blueprint from the repository.
3. Render will create:
   - a Node web service
   - a PostgreSQL database
   - `DATABASE_URL`
   - `JWT_SECRET`
4. After the first deploy, set `APP_URL` to your Render web service URL, for example:

```bash
APP_URL=https://job-application-tracker.onrender.com
```

5. Redeploy the service.

The app creates its database tables automatically on startup.

### Manual Deploy

Use these settings on any Node hosting provider:

```bash
Build command: npm install
Start command: npm start
Health check: /health
```

Required environment variables:

```bash
DATABASE_URL=your_postgres_connection_string
JWT_SECRET=a_long_random_secret
APP_URL=https://your-app-domain.com
NODE_ENV=production
```

Optional environment variables:

```bash
PGSSLMODE=require
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
EMAIL_FROM=Job Application Tracker <no-reply@example.com>
```

## API

Authentication:

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `GET /api/auth/me`

Applications:

- `GET /api/applications`
- `POST /api/applications`
- `PUT /api/applications/:id`
- `DELETE /api/applications/:id`

Reminders:

- `GET /api/reminders`
- `POST /api/reminders`
- `PUT /api/reminders/:id`
- `DELETE /api/reminders/:id`

Protected routes require an `Authorization: Bearer <token>` header.

## Next Steps

- Add server-side scheduled reminder emails for users who prefer email alerts.
- Add a Kanban board for drag-and-drop status changes.
- Add deployment configuration for a hosted PostgreSQL database.
