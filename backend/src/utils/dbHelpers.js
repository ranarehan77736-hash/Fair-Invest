function getClientName(qb) {
  return String(qb?.client?.config?.client || "").toLowerCase();
}

function isPgClient(qb) {
  const name = getClientName(qb);
  return name === "pg" || name === "postgres" || name === "postgresql";
}

function isMysqlClient(qb) {
  const name = getClientName(qb);
  return name.includes("mysql");
}

function isSqliteClient(qb) {
  const name = getClientName(qb);
  return name.includes("sqlite");
}

/**
 * Cross-dialect insert helper that returns the newly inserted numeric primary key `id`
 * across PostgreSQL (requires `.returning('id')`), MySQL, and SQLite.
 */
async function insertReturningId(qb, tableName, payload) {
  if (isPgClient(qb)) {
    const rows = await qb(tableName).insert(payload).returning("id");
    const first = Array.isArray(rows) ? rows[0] : rows;
    return typeof first === "object" && first !== null ? Number(first.id) : Number(first);
  }
  const inserted = await qb(tableName).insert(payload);
  const first = Array.isArray(inserted) ? inserted[0] : inserted;
  return typeof first === "object" && first !== null ? Number(first.id) : Number(first);
}

module.exports = {
  getClientName,
  isPgClient,
  isMysqlClient,
  isSqliteClient,
  insertReturningId,
};
