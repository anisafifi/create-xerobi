import { Hono } from "hono";

export interface Env {
  DB?: D1Database;
  BUCKET?: R2Bucket;
  ENVIRONMENT: string;
}

const app = new Hono<{ Bindings: Env }>();

app.get("/", (c) => c.json({ ok: true, message: "Xerobi Lab worker is running" }));

app.get("/health", (c) =>
  c.json({ ok: true, environment: c.env.ENVIRONMENT, timestamp: new Date().toISOString() })
);

export default app;
