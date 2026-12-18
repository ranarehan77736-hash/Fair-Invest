/**
 * Store exact investment start time (not date-only) so 24h profit cycles are accurate.
 * @param {import('knex').Knex} knex
 */
exports.up = async function up(knex) {
  const hasTable = await knex.schema.hasTable("investments");
  if (!hasTable) return;

  const client = knex.client.config.client;
  if (client === "pg") {
    await knex.raw(`
      ALTER TABLE investments
      ALTER COLUMN start_date TYPE TIMESTAMP USING start_date::timestamp
    `);
    await knex.raw(`
      UPDATE investments
      SET start_date = created_at
      WHERE start_date IS NULL
    `);
  } else if (client !== "sqlite3") {
    await knex.raw(`
      ALTER TABLE investments
      MODIFY start_date DATETIME NOT NULL
    `);

    await knex.raw(`
      UPDATE investments
      SET start_date = created_at
      WHERE start_date IS NULL OR start_date = '0000-00-00 00:00:00'
    `);
  }
};

/**
 * @param {import('knex').Knex} knex
 */
exports.down = async function down(knex) {
  const client = knex.client.config.client;
  if (client === "pg") {
    await knex.raw(`
      ALTER TABLE investments
      ALTER COLUMN start_date TYPE DATE USING start_date::date
    `);
  } else if (client !== "sqlite3") {
    await knex.raw(`
      ALTER TABLE investments
      MODIFY start_date DATE NOT NULL
    `);
  }
};
