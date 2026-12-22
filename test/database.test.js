import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { Store, schema } from "../dist/store.js";
test(
  "PostgreSQL 会话、排序、筛选和事务回滚",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const pool = new pg.Pool({
      connectionString: process.env.TEST_DATABASE_URL,
      max: 1,
      connectionTimeoutMillis: 7000,
    });
    try {
      await pool.query(
        schema.replaceAll("CREATE TABLE IF NOT EXISTS", "CREATE TEMP TABLE"),
      );
      const db = new Store(pool);
      const s = { model: "test", system: "prompt", messages: [] };
      const a = {
        text: "**你好**",
        usage: { totalTokenCount: 123 },
        searched: true,
        searches: ["x"],
      };
      await db.save(s, "第一行\n第二行", a);
      await pool.query(
        "INSERT INTO nodecli_conversations(title,model) SELECT '搜索'||n,'m' FROM generate_series(2,55) n",
      );
      await db.save(s, "继续", a);
      assert.deepEqual(await db.resume("1"), s);
      assert.equal((await db.resume("last")).id, "55");
      assert.deepEqual(
        (await db.list("")).map((x) => +x.id),
        Array.from({ length: 50 }, (_, i) => i + 6),
      );
      assert.equal((await db.list("搜索")).length, 54);
      assert.equal((await db.list("第一"))[0].title, "第一行 第二行");
      await assert.rejects(
        db.save({ ...s, id: undefined }, "回滚", { ...a, text: null }),
      );
      assert.equal((await db.resume("last")).id, "55");
    } finally {
      await pool.end();
    }
  },
);
