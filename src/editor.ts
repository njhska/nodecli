import width from "string-width";
import chalk from "chalk";
import { execFileSync } from "node:child_process";
import { stdin, stdout } from "node:process";

export const clean = (s: string) =>
  s.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, "");
const segmenter = new Intl.Segmenter();
type Row = { start: number; end: number; text: string };
export class Editor {
  text = "";
  pos = 0;
  armed = false;
  goal?: number;
  rows: Row[] = [];
  stops: number[] = [];
  line = 0;
  col = 0;
  insert(s: string) {
    s = clean(s.replace(/\r\n?/g, "\n")).replace(/\t/g, "    ");
    this.text = this.text.slice(0, this.pos) + s + this.text.slice(this.pos);
    this.pos += s.length;
    this.goal = undefined;
    this.armed = false;
  }
  private cachedText?: string;
  private cachedCols = 0;
  layout(cols: number) {
    if (this.text !== this.cachedText || cols !== this.cachedCols) {
      this.cachedText = this.text;
      this.cachedCols = cols;
      const rows: Row[] = [];
      const stops: number[] = [];
      let start = 0,
        x = 0;
      const push = (end: number) =>
        rows.push({ start, end, text: this.text.slice(start, end) });
      for (const { segment, index } of segmenter.segment(this.text)) {
        stops.push(index);
        const w = segment.length === 1 && segment < "\x7f" ? 1 : width(segment);
        if (segment === "\n") {
          push(index);
          start = index + 1;
          x = 0;
          continue;
        }
        if (x + w > cols) {
          push(index);
          start = index;
          x = 0;
        }
        x += w;
      }
      push(this.text.length);
      stops.push(this.text.length);
      this.rows = rows;
      this.stops = stops;
    }
    this.line = this.rows.findLastIndex((r) => r.start <= this.pos);
    this.col = width(this.text.slice(this.rows[this.line].start, this.pos));
  }
  move(key: string) {
    const r = this.rows[this.line];
    let i = 0,
      hi = this.stops.length - 1;
    while (i < hi) {
      const mid = (i + hi) >>> 1;
      if (this.stops[mid] < this.pos) i = mid + 1;
      else hi = mid;
    }
    const prev = this.stops[i - 1] ?? 0,
      next = this.stops[i + 1] ?? this.text.length;
    if (key === "A" || key === "B") {
      const destIndex = this.line + (key === "A" ? -1 : 1);
      const dest = this.rows[destIndex];
      if (!dest) return;
      this.goal ??= this.col;
      this.pos = dest.start;
      let x = 0;
      for (const { segment } of segmenter.segment(dest.text)) {
        x += width(segment);
        if (x > this.goal) break;
        this.pos += segment.length;
      }
      if (this.pos === dest.end && this.rows[destIndex + 1]?.start === dest.end)
        this.pos = this.stops[this.stops.indexOf(this.pos) - 1];
      return;
    }
    this.goal = undefined;
    if (key === "C") this.pos = next;
    if (key === "D") this.pos = prev;
    if (key === "H") this.pos = r.start;
    if (key === "F")
      this.pos =
        this.rows[this.line + 1]?.start === r.end
          ? this.stops[this.stops.indexOf(r.end) - 1]
          : r.end;
    if (key === "back") {
      this.text = this.text.slice(0, prev) + this.text.slice(this.pos);
      this.pos = prev;
    }
    if (key === "3~")
      this.text = this.text.slice(0, this.pos) + this.text.slice(next);
  }
}
function clipboard() {
  const cmds =
    process.platform === "darwin"
      ? [["pbpaste"]]
      : [
          ["wl-paste", "--no-newline"],
          ["xclip", "-selection", "clipboard", "-o"],
          ["xsel", "--clipboard", "--output"],
        ];
  for (const [cmd, ...args] of cmds)
    try {
      return execFileSync(cmd, args, {
        encoding: "utf8",
        timeout: 3000,
        maxBuffer: 32 * 1024 * 1024,
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {}
  return null;
}
const write = (s: string) => stdout.write(s);
const up = (n: number) => (n ? "\x1b[" + n + "A" : "");
export function readInput(model: string): Promise<string | null> {
  return new Promise((resolve) => {
    const e = new Editor();
    let cursor = 0,
      buffer = "",
      paste: string | null = null,
      hint = "",
      timer: NodeJS.Timeout | undefined;
    const erase = () => write("\r" + up(cursor) + "\x1b[J");
    function draw() {
      const cols = Math.max(2, (stdout.columns || 80) - 4);
      e.layout(cols);
      const height = Math.max(1, (stdout.rows || 24) - 2);
      const begin = Math.max(0, e.line - height + 1);
      const visible = e.rows.slice(begin, begin + height);
      erase();
      cursor = e.line - begin;
      const status =
        hint ||
        (e.armed
          ? "Enter 发送"
          : model + "  ·  Enter 换行  ·  Esc Enter 发送  ·  /help");
      let short = "";
      for (const c of status) {
        if (width(short + c) > cols) break;
        short += c;
      }
      write(
        visible
          .map((r, i) => (i ? "  " : chalk.cyan("❯ ")) + r.text)
          .join("\r\n") +
          "\r\n" +
          chalk.dim(short) +
          up(visible.length - cursor) +
          "\r\x1b[" +
          (2 + e.col) +
          "C",
      );
    }
    function done(value: string | null) {
      clearTimeout(timer);
      stdin.off("data", data);
      stdout.off("resize", draw);
      erase();
      resolve(value);
    }
    function data(s: string) {
      clearTimeout(timer);
      buffer += s;
      while (buffer) {
        if (paste !== null) {
          // The closing bracketed-paste marker may span two stdin chunks.
          const end = buffer.indexOf("\x1b[201~");
          if (end < 0) {
            paste += buffer.slice(0, -5);
            buffer = buffer.slice(-5);
            return;
          }
          e.insert(paste + buffer.slice(0, end));
          paste = null;
          buffer = buffer.slice(end + 6);
          continue;
        }
        hint = "";
        const plain = buffer.match(/^[^\x00-\x1f\x7f]+/)?.[0];
        if (plain) {
          e.insert(plain);
          buffer = buffer.slice(plain.length);
          continue;
        }
        if (/^\x1b(?:\[[0-9;]*|O)?$/.test(buffer)) {
          timer = setTimeout(() => {
            e.armed = buffer === "\x1b";
            buffer = "";
            draw();
          }, 65);
          break;
        }
        const seq = buffer.match(/^\x1b(?:\[|O)([0-9;]*[A-Za-z~])/);
        const k = buffer[0];
        buffer = buffer.slice(seq ? seq[0].length : 1);
        if (seq?.[1] === "200~") {
          paste = "";
          continue;
        }
        if (k === "\x04") return done(null);
        if (k === "\x03") return done("");
        if (k === "\r" || k === "\n") {
          if (e.armed || e.text.startsWith("/")) return done(e.text);
          e.insert("\n");
          continue;
        }
        e.armed = k === "\x1b" && !seq;
        if (k === "\x16") {
          const clip = clipboard();
          if (clip === null)
            hint = "无法读取剪贴板，请安装 wl-clipboard 或 xclip";
          else e.insert(clip);
        } else if (
          seq ||
          k === "\x7f" ||
          k === "\b" ||
          k === "\x01" ||
          k === "\x05"
        ) {
          e.layout(Math.max(2, (stdout.columns || 80) - 4));
          const key =
            seq?.[1] ?? (k === "\x01" ? "H" : k === "\x05" ? "F" : "back");
          e.move(
            ["1~", "7~"].includes(key)
              ? "H"
              : ["4~", "8~"].includes(key)
                ? "F"
                : key,
          );
        }
      }
      draw();
    }
    stdin.on("data", data);
    stdout.on("resize", draw);
    draw();
  });
}
