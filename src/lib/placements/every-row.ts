// Reading every row of a query from an API that hands back a limited number of rows for
// one request (1,000 as set up, and it can be set lower without the app being told).
//
// `readAfter` reads rows in id order, starting after the id it is given (or from the start
// when given none). The first request also asks the database how many rows there are
// altogether, and the reading carries on, each time from the last id seen, until that many
// have arrived.
//
// Carrying on from an id, not from a position, means a row added between two requests can
// never push another row round to be read a second time. These rows are hours that get
// added up, and an hour counted twice is worse than one that shows up on the next visit.
export async function everyRow<Row extends { id: string }>(
  readAfter: (lastId: string | null) => Promise<{ rows: Row[]; count: number | null }>,
): Promise<Row[]> {
  const first = await readAfter(null);
  const rows = [...first.rows];
  const total = first.count ?? rows.length;
  while (rows.length < total) {
    const last = rows.at(-1);
    if (!last) break;
    const next = await readAfter(last.id);
    // Fewer rows than the count promised: some were removed in between. Stop with what there is.
    if (next.rows.length === 0) break;
    rows.push(...next.rows);
  }
  return rows;
}

// The same reading without the count, for rows that are dear to count: the database checks
// the access rules on every row it counts, so a count costs as much again as the reading.
// This one carries on, each time from the last id seen, until a request comes back empty.
// That is one request more than everyRow() makes, and it is a cheap one: it asks for nothing
// but the rows after the last.
export async function untilEmpty<Row extends { id: string }>(readAfter: (lastId: string | null) => Promise<Row[]>): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const batch = await readAfter(rows.at(-1)?.id ?? null);
    if (batch.length === 0) return rows;
    rows.push(...batch);
  }
}
