const { HttpError, parseId } = require("./http");

function catalogPage(query) {
  const page = parseId(query.page ?? "1");
  const limit = parseId(query.limit ?? "50");
  if (!page || page > 1000 || !limit || limit > 100) {
    throw new HttpError(400, "Use page 1–1000 and limit 1–100");
  }
  return { page, limit, offset: (page - 1) * limit };
}

function pageResult(rows, { page, limit }) {
  const data = rows.slice(0, limit);
  return { success: true, count: data.length, data, page, limit,
    nextPage: rows.length > limit && page < 1000 ? page + 1 : null };
}

module.exports = { catalogPage, pageResult };
