import "dotenv/config";
import express from "express";
import cors from "cors";
import { apiRouter } from "./routes/api.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "4mb" }));
app.use(apiRouter);

const PORT = Number(process.env.PORT) || 3016;
// Posting a change request calls simulated S/4HANA once per item (~3 s each), so a large recovery plan
// can run for minutes; keep the request open well past Node's 5-minute default.
const server = app.listen(PORT, () => {
  console.log(`Procure to Pay Ontology API listening on http://localhost:${PORT}`);
});
server.requestTimeout = 15 * 60 * 1000;
server.headersTimeout = 15 * 60 * 1000 + 1000;
