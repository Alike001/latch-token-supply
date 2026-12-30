// Local server for testing: npm run serve, then curl "localhost:3000/supply?token=USDC%20on%20Base"
import { createServer } from "node:http";

import { handle } from "../src/handler.js";

const port = Number(process.env.PORT ?? 3000);
createServer((req, res) => void handle(req, res)).listen(port, () => console.log(`listening on ${port}`));
