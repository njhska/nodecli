import pg from "pg";
import { readFileSync } from "node:fs";
import type { Session, Answer, Message } from "./gemini.js";
export const schema = readFileSync(
  new URL("../schema.sql", import.meta.url),
  "utf8",
);
export function titleOf(prompt: string) {
  const line = prompt.trim().replace(/\s*\n\s*/g, " ");
  let title = "",
    count = 0;
  for (const { segment } of new Intl.Segmenter().segment(line)) {
    if (count++ === 20) break;
    title += segment;
  }
  return title;
}
export class Store {
  constructor(readonly pool: pg.Pool) {}
  async list(filter: string) {
    const fields =
      "SELECT id,title,to_char(updated_at,'YYYY-MM-DD HH24:MI') AS time FROM nodecli_conversations";
    return (
      filter
        ? await this.pool.query(
            fields + " WHERE title LIKE '%' || $1 || '%' ORDER BY id",
            [filter],
          )
        : await this.pool.query(
            "SELECT * FROM (" +
              fields +
              " ORDER BY id DESC LIMIT 50) recent ORDER BY id",
          )
    ).rows;
  }
  async resume(key: string): Promise<Session> {
    if (key !== "last" && !/^\d+$/.test(key))
      throw Error("用法 /resume last 或 /resume ID");
    const {
      rows: [row],
    } = await this.pool.query(
      "SELECT id,model,system_prompt FROM nodecli_conversations WHERE ($1::bigint IS NULL OR id=$1) ORDER BY id DESC LIMIT 1",
      [key === "last" ? null : key],
    );
    if (!row) throw Error("找不到对话");
    const { rows: messages } = await this.pool.query<Message>(
      "SELECT role,content FROM nodecli_messages WHERE conversation_id=$1 ORDER BY id",
      [row.id],
    );
    return {
      id: row.id,
      model: row.model,
      system: row.system_prompt,
      messages,
    };
  }
  async save(s: Session, prompt: string, a: Answer) {
    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      const {
        rows: [row],
      } = s.id
        ? await db.query(
            "UPDATE nodecli_conversations SET model=$1,system_prompt=$2,updated_at=now() WHERE id=$3 RETURNING id",
            [s.model, s.system, s.id],
          )
        : await db.query(
            "INSERT INTO nodecli_conversations(model,system_prompt,title) VALUES($1,$2,$3) RETURNING id",
            [s.model, s.system, titleOf(prompt)],
          );
      const u = a.usage;
      await db.query(
        `INSERT INTO nodecli_messages(conversation_id,model,role,content,input_tokens,output_tokens,thinking_tokens,total_tokens,google_search_used,metadata)
 VALUES ($1,$2,'user',$3,NULL,NULL,NULL,NULL,NULL,NULL),($1,$2,'model',$4,$5,$6,$7,$8,$9,$10)`,
        [
          row.id,
          s.model,
          prompt,
          a.text,
          u.promptTokenCount,
          u.candidatesTokenCount,
          u.thoughtsTokenCount,
          u.totalTokenCount,
          a.searched,
          { queries: a.searches, usage: u },
        ],
      );
      await db.query("COMMIT");
      s.id = row.id;
      s.messages.push(
        { role: "user", content: prompt },
        { role: "model", content: a.text },
      );
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    } finally {
      db.release();
    }
  }
}
