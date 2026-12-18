const bcrypt = require("bcryptjs");
const db = require("./knex");
const { insertReturningId } = require("../utils/dbHelpers");

async function ensureRoles() {
  const existing = await db("roles").select("id", "name");
  const byName = new Set(existing.map((r) => r.name));
  if (!byName.has("user")) {
    await db("roles").insert({ id: 1, name: "user" }).onConflict("id").ignore();
  }
  if (!byName.has("admin")) {
    await db("roles").insert({ id: 2, name: "admin" }).onConflict("id").ignore();
  }
}

async function ensureDefaultPlans() {
  const countRow = await db("investment_plans").count({ count: "*" }).first();
  if (Number(countRow?.count || 0) > 0) return;

  await db("investment_plans").insert([
    {
      slug: "starter",
      name: "Starter Plan",
      min_amount: 1,
      max_amount: 999,
      duration_days: 365,
      daily_return_percent: 2,
      total_return_percent: 730,
      features: JSON.stringify([
        "24/7 tracking",
        "Fast activation",
        "Basic analytics",
        "Referral eligible",
      ]),
      is_active: true,
    },
    {
      slug: "professional",
      name: "Professional Plan",
      min_amount: 1000,
      max_amount: 4999,
      duration_days: 365,
      daily_return_percent: 3,
      total_return_percent: 1095,
      features: JSON.stringify([
        "Priority support",
        "Weekly reports",
        "Higher referral bonus",
      ]),
      is_active: true,
    },
    {
      slug: "elite",
      name: "Elite Plan",
      min_amount: 5000,
      max_amount: null,
      duration_days: 365,
      daily_return_percent: 4,
      total_return_percent: 1460,
      features: JSON.stringify([
        "VIP support",
        "Premium analytics",
        "Unlimited allocation",
      ]),
      is_active: true,
    },
  ]);
  // eslint-disable-next-line no-console
  console.log("[Bootstrap] Seeded default investment plans.");
}

async function ensureInitialAdmin() {
  const adminEmail = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const adminPassword = String(process.env.ADMIN_PASSWORD || "").trim();
  const adminName = String(process.env.ADMIN_NAME || "Admin User").trim();

  if (!adminEmail || !adminPassword) {
    // eslint-disable-next-line no-console
    console.log(
      "[Bootstrap] ADMIN_EMAIL / ADMIN_PASSWORD not set; skipping initial admin creation.",
    );
    return;
  }

  if (adminPassword.length < 8) {
    throw new Error("ADMIN_PASSWORD must be at least 8 characters long.");
  }

  const adminRole = await db("roles").where({ name: "admin" }).first();
  const adminRoleId = adminRole ? adminRole.id : 2;

  const existing = await db("users").where({ email: adminEmail }).first();
  if (existing) {
    // Ensure existing account has admin role without overwriting password or user data.
    if (Number(existing.role_id) !== Number(adminRoleId)) {
      await db("users").where({ id: existing.id }).update({ role_id: adminRoleId });
      // eslint-disable-next-line no-console
      console.log(`[Bootstrap] Promoted existing user ${adminEmail} to admin role.`);
    } else {
      // eslint-disable-next-line no-console
      console.log(`[Bootstrap] Admin user ${adminEmail} already exists.`);
    }
    return;
  }

  const passwordHash = await bcrypt.hash(adminPassword, 10);
  await db.transaction(async (trx) => {
    const userId = await insertReturningId(trx, "users", {
      role_id: adminRoleId,
      name: adminName,
      email: adminEmail,
      phone: process.env.ADMIN_PHONE || null,
      password_hash: passwordHash,
      is_verified: true,
      country: "Pakistan",
    });
    await trx("wallets").insert({ user_id: userId, balance: 0, locked_balance: 0 });
    await trx("settings").insert({
      user_id: userId,
      email_notifications: true,
      sms_notifications: false,
      investment_updates: true,
      referral_activity: true,
    });
  });

  // eslint-disable-next-line no-console
  console.log(`[Bootstrap] Created initial admin account: ${adminEmail}`);
}

async function runBootstrap({ runMigrations = true } = {}) {
  await db.raw("SELECT 1");
  if (runMigrations) {
    const [batchNo, log] = await db.migrate.latest();
    // eslint-disable-next-line no-console
    console.log(
      log.length
        ? `[Bootstrap] Applied ${log.length} migration(s) in batch ${batchNo}: ${log.join(", ")}`
        : "[Bootstrap] Database migrations already up to date.",
    );
  }
  await ensureRoles();
  await ensureDefaultPlans();
  await ensureInitialAdmin();
}

if (require.main === module) {
  runBootstrap({ runMigrations: true })
    .then(async () => {
      // eslint-disable-next-line no-console
      console.log("[Bootstrap] Database bootstrap completed safely.");
      await db.destroy();
      process.exit(0);
    })
    .catch(async (error) => {
      // eslint-disable-next-line no-console
      console.error("[Bootstrap] Failed:", error.message);
      await db.destroy().catch(() => {});
      process.exit(1);
    });
}

module.exports = { runBootstrap };
