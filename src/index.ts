#!/usr/bin/env node
import { stdin, stdout, env } from "node:process";
import { existsSync } from "node:fs";
import pg from "pg";
import chalk from "chalk";
import Table from "cli-table3";
import { ask, type Session } from "./gemini.js";
import { Store, schema } from "./store.js";
import { readInput, clean } from "./editor.js";
import { render } from "./render.js";

const config = new URL("../.env", import.meta.url);
if (existsSync(config)) process.loadEnvFile(config);
const base = env.GEMINI_BASE_URL || "https://proxy.njhska.top:8080";
const fresh = (): Session => ({
  model: env.GEMINI_MODEL || "gemini-3.8-flash",
  system: "",
  messages: [],
});
const help = `/new             清屏，恢复默认模型并清空系统提示词
/system [内容]   查看或设置系统提示词
/model [名称]    查看或切换模型
/list [关键词]   最近 50 条或全部匹配的会话
/resume last|ID  恢复最大 ID 或指定会话
/clear           只清屏
/help            查看帮助
/exit            退出
Ctrl+C 取消输入或生成，Ctrl+D 退出`;
const label = (s: string) => console.log(chalk.bold.cyan("\n" + s));
function report(e: unknown) {
  const msg =
    e instanceof Error
      ? [e.message, e.cause instanceof Error ? e.cause.message : ""].join(" ")
      : String(e);
  console.error(chalk.red(clean(msg)));
}
async function command(s: Session, text: string, db: Store) {
  const [cmd] = text.split(/\s/, 1);
  const arg = text.slice(cmd.length).trim();
  switch (cmd) {
    case "/help":
      console.log(help);
      break;
    case "/new":
    case "/clear":
      stdout.write("\x1b[2J\x1b[3J\x1b[H");
      if (cmd === "/new") return fresh();
      break;
    case "/system":
      if (arg) s.system = arg;
      console.log("System · " + clean(s.system || "未设置"));
      break;
    case "/model":
      if (arg) s.model = arg;
      console.log("Model · " + clean(s.model));
      break;
    case "/resume": {
      const history = await db.resume(arg);
      label("#" + history.id + " · " + clean(history.model));
      for (const m of history.messages) {
        label(m.role === "user" ? "你" : "Gemini");
        console.log(render(m.content));
      }
      return history;
    }
    case "/list": {
      const table = new Table({
        head: ["ID", "主题", "更新时间"],
        wordWrap: true,
        colWidths: [8, Math.max(10, Math.min(44, stdout.columns - 33)), 20],
      });
      for (const row of await db.list(arg))
        table.push([row.id, clean(row.title), row.time]);
      console.log(table.length ? table.toString() : "暂无记录");
      break;
    }
    default:
      console.log("未知命令，输入 /help 查看帮助");
  }
  return s;
}
async function generate(s: Session, text: string, db: Store) {
  label("你");
  console.log(text);
  label("Gemini · " + clean(s.model));
  const ctrl = new AbortController();
  const cancel = (data: string) => {
    if (data.includes("\x03")) ctrl.abort();
  };
  stdin.on("data", cancel);
  try {
    const a = await ask(base, s, text, ctrl.signal, (chunk) =>
      stdout.write(clean(chunk)),
    );
    console.log();
    label("── Markdown ──");
    console.log(render(a.text));
    const u = a.usage;
    console.log(
      chalk.dim(
        [
          "Tokens  输入 " + (u.promptTokenCount ?? "—"),
          "输出 " + (u.candidatesTokenCount ?? "—"),
          "思考 " + (u.thoughtsTokenCount ?? "—"),
          "总计 " + (u.totalTokenCount ?? "—"),
          "Google Search " +
            (a.searched === null
              ? "未知（未返回搜索记录）"
              : a.searched
                ? "已调用"
                : "未调用"),
        ].join("  ·  "),
      ),
    );
    if (a.searches.length) console.log(clean(a.searches.join(" / ")));
    try {
      await db.save(s, text, a);
    } catch (e) {
      console.error("本轮未保存，也未加入上下文。");
      throw e;
    }
  } catch (e) {
    console.log();
    if (ctrl.signal.aborted) console.log("已取消");
    else throw e;
  } finally {
    stdin.off("data", cancel);
  }
}
async function main() {
  if (!stdin.isTTY || !stdout.isTTY) throw Error("请在交互式终端运行 nodecli");
  if (!env.DATABASE_URL) throw Error("请配置 DATABASE_URL");
  const pool = new pg.Pool({
    connectionString: env.DATABASE_URL,
    connectionTimeoutMillis: 8000,
  });
  pool.on("error", report);
  const db = new Store(pool);
  const restore = () => {
    stdin.setRawMode(false);
    stdin.pause();
    stdout.write("\x1b[?2004l");
  };
  try {
    await pool.query(schema);
    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.resume();
    stdout.write("\x1b[?2004h");
    process.on("exit", restore);
    let s = fresh();
    console.log(
      chalk.bold.cyan("Gemini") + "  ·  /help 查看命令  ·  Ctrl+D 退出",
    );
    while (true) {
      const text = await readInput(clean(s.model));
      if (text === null || text.trimEnd() === "/exit") break;
      if (!text.trim()) continue;
      try {
        if (text.startsWith("/")) s = await command(s, text.trim(), db);
        else await generate(s, text, db);
      } catch (e) {
        report(e);
      }
    }
  } finally {
    if (stdin.isRaw) restore();
    process.off("exit", restore);
    await pool.end();
  }
}
main().catch((e) => {
  report(e);
  process.exitCode = 1;
});
