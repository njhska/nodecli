// Run manually in a terminal with node test/terminal.js. No external services.
import pg from "pg";
pg.Pool.prototype.query = async () => ({ rows: [] });
pg.Pool.prototype.connect = async () => ({
  query: async () => ({ rows: [{ id: "1" }] }),
  release() {},
});
globalThis.fetch = async (url, opts) => {
  const req = JSON.parse(opts.body);
  const msg = req.contents.at(-1).parts[0].text;
  const frame = {
    candidates: [
      {
        finishReason: "STOP",
        content: { parts: [{ text: "**测试** " + msg }] },
      },
    ],
    usageMetadata: { totalTokenCount: 17 },
  };
  return new Response("data: " + JSON.stringify(frame) + "\n\n");
};
process.env.DATABASE_URL = "postgresql://localhost/test";
await import("../dist/index.js");
