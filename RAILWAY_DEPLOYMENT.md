# Fair Invest — Railway Deployment Guide (PostgreSQL)

This guide documents the production deployment of **Fair Invest** on Railway using **Option A: Single Railway Web Service + Railway PostgreSQL + Railway Volume**.

In this architecture, one Express server serves:
- Root user frontend (`dist/`) at `/`
- Admin dashboard (`Adminpanel/dist/`) at `/admin/`
- REST API at `/api/*`
- Socket.IO real-time server at `/socket.io/*`
- Persistent uploaded media (deposit proofs, payment logos, plan images) at `/uploads/*`
- Health check endpoint at `/health` (and `/api/health`)

---

## 1. Required Railway Services

Create a Railway project containing:
1. **PostgreSQL Database** (`Add Service` → `Database` → `Add PostgreSQL`)
2. **Web Service** (`Add Service` → `GitHub Repo` → select this repository, Root Directory: `/` — repo root)
3. **Railway Volume** attached to the Web Service for persistent uploads

---

## 2. PostgreSQL Configuration

In the Web Service **Variables** tab, link the Railway PostgreSQL service using Reference Variables (recommended):

```env
DATABASE_URL=${{Postgres.DATABASE_URL}}
DB_CLIENT=pg
DB_TIMEZONE=Asia/Karachi
```

Alternatively, you can reference individual PostgreSQL variables instead of `DATABASE_URL`:

```env
PGHOST=${{Postgres.PGHOST}}
PGPORT=${{Postgres.PGPORT}}
PGUSER=${{Postgres.PGUSER}}
PGPASSWORD=${{Postgres.PGPASSWORD}}
PGDATABASE=${{Postgres.PGDATABASE}}
DB_CLIENT=pg
```

- Over Railway's private network (`*.railway.internal`), SSL is not required.
- If connecting via a public Railway TCP proxy (`*.proxy.rlwy.net`), SSL is automatically enabled (or force with `PG_SSL=true`).
- *(MySQL compatibility is also preserved if `DB_CLIENT=mysql2` / `MYSQL_URL` is configured.)*

---

## 3. Persistent Volume Creation & Mount Path

Railway container filesystems are ephemeral across deploys. To keep uploaded deposit proofs, payment account logos, and investment plan images persistent:

1. Open your **Web Service** → **Volumes** → **Add Volume**.
2. Set **Mount Path** to:
   ```text
   /data/uploads
   ```
3. Set the environment variable on the Web Service:
   ```env
   UPLOADS_DIR=/data/uploads
   ```

The backend automatically creates `/data/uploads/deposit-proofs`, `/data/uploads/payments`, and `/data/uploads/plans` at startup and serves them at `/uploads/*`.

---

## 4. Backend Environment Variables

Configure these in the Railway Web Service **Variables** tab:

| Variable | Required | Example / Value | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | Yes | `production` | Enables production security checks and disables localhost CORS |
| `DATABASE_URL` | Yes | `${{Postgres.DATABASE_URL}}` | Or individual `PGHOST`/`PGPORT`/`PGUSER`/`PGPASSWORD`/`PGDATABASE` |
| `DB_CLIENT` | Yes | `pg` | PostgreSQL driver (`pg`) |
| `DB_TIMEZONE` | Recommended | `Asia/Karachi` | Matches Pakistan business day for daily profit calculations |
| `UPLOADS_DIR` | Yes | `/data/uploads` | Must match the Railway Volume mount path |
| `JWT_ACCESS_SECRET` | Yes | *(random 32+ char string)* | Mandatory in production; must differ from refresh secret |
| `JWT_REFRESH_SECRET` | Yes | *(random 32+ char string)* | Mandatory in production; must differ from access secret |
| `JWT_ACCESS_EXPIRES_IN` | Optional | `15m` | Access token TTL |
| `JWT_REFRESH_EXPIRES_IN` | Optional | `7d` | Refresh token TTL |
| `FRONTEND_URL` | Recommended | `https://your-app.up.railway.app` | Primary frontend origin (`RAILWAY_PUBLIC_DOMAIN` is auto-allowed) |
| `ADMIN_URL` | Recommended | `https://your-app.up.railway.app/admin` | Normalized automatically to origin for CORS |
| `CORS_ORIGINS` | Optional | `https://fairinvest.site,https://www.fairinvest.site` | Comma-separated additional allowed origins |
| `SERVE_STATIC` | Optional | `true` | Keep `true` for unified deployment; set `false` for API-only mode |
| `ADMIN_EMAIL` | First deploy | `admin@yourdomain.com` | Used by idempotent bootstrap to create initial admin if missing |
| `ADMIN_PASSWORD` | First deploy | *(strong password, >= 8 chars)* | Remove from Railway Variables after first bootstrap if preferred |
| `ADMIN_NAME` | Optional | `FairInvest Admin` | Initial admin display name |
| `SMTP_HOST` | For OTP emails | `smtp.example.com` | Required when `REQUIRE_SIGNUP_OTP=true` or for password reset |
| `SMTP_PORT` | For OTP emails | `465` | `465` (SSL) or `587` (STARTTLS) |
| `SMTP_SECURE` | For OTP emails | `true` | `true` for port `465`, `false` for `587` |
| `SMTP_USER` | For OTP emails | `no-reply@yourdomain.com` | SMTP username |
| `SMTP_PASS` | For OTP emails | *(SMTP password)* | SMTP password |
| `SMTP_FROM_NAME` | Optional | `FairInvest` | Email sender name |
| `SMTP_FROM_EMAIL` | For OTP emails | `no-reply@yourdomain.com` | Email sender address |
| `REQUIRE_SIGNUP_OTP` | Optional | `false` | Set `true` to require email OTP on registration |
| `ENABLE_FORGOT_PASSWORD_OTP` | Optional | `true` | Set `false` to disable password reset OTP |
| `AUTO_PROFIT_ENABLED` | Optional | `true` | Runs the automated daily profit scheduler |
| `AUTO_PROFIT_INTERVAL_MINUTES` | Optional | `5` | Scheduler interval (minimum 5 minutes) |
| `PROFIT_DAY_MODE` | Optional | `calendar` | `calendar` (midnight) or `rolling` (24h) |
| `PROFIT_UTC_OFFSET_HOURS` | Optional | `5` | UTC offset for profit day boundaries |
| `ENABLE_PRINCIPAL_REFUND` | Optional | `false` | Keeps principal non-refunded unless explicitly enabled |

> **Note**: Do NOT manually set `PORT` unless required — Railway automatically injects `PORT`, and the backend binds to `process.env.PORT`.

---

## 5. Frontend Environment Variables

In unified Option A deployment, the root frontend defaults to `/api` in production builds (`src/lib/api.js`), so no extra build variable is required. To override explicitly:

```env
VITE_API_BASE_URL=/api
```

Never put backend secrets into any `VITE_*` variable.

---

## 6. Admin Panel Environment Variables

The admin panel (`Adminpanel/src/lib/api.js`) also defaults to `/api` in production builds and is compiled with `base: '/admin/'` (`Adminpanel/vite.config.js`). To override explicitly:

```env
VITE_API_BASE_URL=/api
```

---

## 7. Build Command

Configured in `railway.json`:

```bash
npm ci && npm --prefix Adminpanel ci && npm --prefix backend ci && npm run build && npm --prefix Adminpanel run build
```

This installs dependencies for all three packages (including `pg` for PostgreSQL) and produces:
- Root frontend production bundle in `dist/`
- Admin panel production bundle in `Adminpanel/dist/`

---

## 8. Start Command

Configured in `railway.json`:

```bash
npm --prefix backend run bootstrap && npm --prefix backend start
```

- `npm --prefix backend run bootstrap` runs `knex migrate:latest` against PostgreSQL and idempotently ensures roles, default investment plans (only if empty), and the initial admin account (only if `ADMIN_EMAIL` + `ADMIN_PASSWORD` are set and absent).
- `npm --prefix backend start` starts `backend/src/server.js`, validates production secrets and PostgreSQL connectivity, mounts Express + Socket.IO, and starts the PostgreSQL advisory-locked auto-profit scheduler.

---

## 9. Migration Procedure

- Migrations in `backend/src/db/migrations/` are automatically applied on deploy via `npm --prefix backend run bootstrap`.
- To run migrations manually (e.g., via Railway CLI `railway run`):
  ```bash
  npm --prefix backend run migrate
  ```
- **Never** run `npm --prefix backend run seed` in production — `001_base_seed.js` is a development-only destructive seed that clears tables. Always use `npm --prefix backend run bootstrap` instead.

---

## 10. Initial Admin & Bootstrap Procedure

1. Before your first deploy, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` (min 8 chars) in Railway Variables.
2. Deploy the service. `backend/src/db/bootstrap.js` will create the admin user, wallet, and settings without duplicating or overwriting existing records.
3. Log in at `https://<your-domain>/admin/` using those credentials.
4. *(Recommended)* Remove `ADMIN_PASSWORD` from Railway Variables after verifying admin login.

---

## 11. Health Check & Scheduler Scaling Notes

- **Health Check Path**: `/health` (configured in `railway.json`, timeout `120s`). Returns HTTP `200` when Express is online and PostgreSQL responds to `SELECT 1`, or HTTP `503` if the database is unreachable.
- **Auto-Profit Scheduler**: Runs inside the web service using both an in-process overlap guard and a PostgreSQL advisory lock (`pg_try_advisory_lock(84291042)`) so multiple instances will not run duplicate cycles.
- **Scaling Note**: For a single Railway replica, in-process Socket.IO and the PostgreSQL-locked scheduler work out of the box. If you scale to multiple replicas later, attach a Redis adapter (`@socket.io/redis-adapter`) for cross-instance Socket.IO broadcasts and optionally disable `AUTO_PROFIT_ENABLED=false` on web replicas while running a dedicated worker replica with `AUTO_PROFIT_ENABLED=true`.

---

## 12. Custom Domain Configuration

1. In Railway Web Service → **Settings** → **Networking** → **Custom Domain**, add your domain (e.g., `fairinvest.site` and `www.fairinvest.site`) and configure the DNS CNAME/A records shown by Railway.
2. Update Railway Variables:
   ```env
   FRONTEND_URL=https://fairinvest.site
   ADMIN_URL=https://fairinvest.site/admin
   CORS_ORIGINS=https://fairinvest.site,https://www.fairinvest.site
   ```
3. Redeploy so CORS reflects the custom domains.

---

## 13. Post-Deployment Testing Checklist

Verify each item against your live Railway URL:
- [ ] `GET /health` returns HTTP `200` with `"db": "connected"`.
- [ ] `GET /` loads the user frontend with no console errors.
- [ ] `GET /admin/` loads the admin login page; refreshing a nested route (e.g., `/admin/deposits`) returns the SPA without a 404.
- [ ] Invalid login credentials on both `/` and `/admin/` return HTTP `401` and display an error toast (never fake-logging in).
- [ ] User registration creates a real row in PostgreSQL, logs in, and persists across page reloads.
- [ ] Admin login succeeds with the bootstrapped admin account, and ordinary user tokens receive HTTP `403` on `/api/admin/*`.
- [ ] Submitting a deposit with a proof screenshot stores the image in `/data/uploads/deposit-proofs/` and renders it in `/admin/deposits`.
- [ ] Redeploying the service preserves uploaded proof images (confirms Railway Volume mount).
- [ ] Approving a deposit in `/admin/deposits` updates the user's PostgreSQL wallet balance and cannot be double-credited.
- [ ] Creating an investment and requesting a withdrawal reflect real database balances and rules.
- [ ] Live support chat connects and persists messages in PostgreSQL.

---

## 14. Backup & Database Safety Notes

- Enable automated backups / snapshots on your Railway PostgreSQL service before onboarding real users.
- Before applying new schema migrations to production, take a PostgreSQL snapshot or `pg_dump` backup.
- Never run `knex seed:run` or `migrate:rollback` against a live production database without an explicit backup and maintenance window.
