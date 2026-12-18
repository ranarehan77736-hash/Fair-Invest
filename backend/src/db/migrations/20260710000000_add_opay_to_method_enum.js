exports.up = async function (knex) {
  const client = knex.client.config.client;
  if (client === "pg") {
    await knex.raw(`ALTER TABLE payment_accounts DROP CONSTRAINT IF EXISTS payment_accounts_method_check`);
    await knex.raw(`
      ALTER TABLE payment_accounts
      ADD CONSTRAINT payment_accounts_method_check
      CHECK (method IN ('bank_transfer','opay','easypaisa','jazzcash','nayapay','sadapay','digit_plus','crypto'))
    `);
    await knex.raw(`ALTER TABLE deposits DROP CONSTRAINT IF EXISTS deposits_method_check`);
    await knex.raw(`
      ALTER TABLE deposits
      ADD CONSTRAINT deposits_method_check
      CHECK (method IN ('bank_transfer','opay','easypaisa','jazzcash','nayapay','sadapay','digit_plus','crypto'))
    `);
    await knex.raw(`ALTER TABLE withdrawals DROP CONSTRAINT IF EXISTS withdrawals_method_check`);
    await knex.raw(`
      ALTER TABLE withdrawals
      ADD CONSTRAINT withdrawals_method_check
      CHECK (method IN ('bank_transfer','opay','easypaisa','jazzcash','nayapay','sadapay','digit_plus','crypto'))
    `);
  } else if (client !== "sqlite3") {
    await knex.raw(`
      ALTER TABLE payment_accounts
      MODIFY method ENUM('bank_transfer','opay','easypaisa','jazzcash','nayapay','sadapay','digit_plus','crypto') NOT NULL
    `);
    await knex.raw(`
      ALTER TABLE deposits
      MODIFY method ENUM('bank_transfer','opay','easypaisa','jazzcash','nayapay','sadapay','digit_plus','crypto') NOT NULL
    `);
    await knex.raw(`
      ALTER TABLE withdrawals
      MODIFY method ENUM('bank_transfer','opay','easypaisa','jazzcash','nayapay','sadapay','digit_plus','crypto') NOT NULL
    `);
    await knex.raw(`
      ALTER TABLE transactions
      MODIFY method ENUM('bank_transfer','opay','easypaisa','jazzcash','nayapay','sadapay','digit_plus','crypto') NOT NULL
    `);
  }
};

exports.down = async function () {};
