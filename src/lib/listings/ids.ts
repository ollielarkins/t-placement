// Ids arrive in addresses and hidden form fields, so they come from the person's browser
// and can be anything. They are checked here before any query: Postgres raises an error
// for an id that is not shaped like one, and that should be "page not found", not a fault
// on our side.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
