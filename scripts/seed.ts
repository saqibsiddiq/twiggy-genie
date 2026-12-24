/** npm run seed: creates the schema and loads the dataset. The app also does this on first use. */
import { getDb } from "../lib/db";
const [r] = await (await getDb()).query("SELECT (SELECT count(*) FROM restaurants)::int restaurants, (SELECT count(*) FROM dishes)::int dishes");
console.log("Seeded:", r);
process.exit(0);
