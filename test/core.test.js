import test from "node:test";
import assert from "node:assert/strict";
import { Editor } from "../dist/editor.js";
import { titleOf } from "../dist/store.js";
import { ask } from "../dist/gemini.js";
import { render } from "../dist/render.js";
import width from "string-width";
test("标题按字素截断", () => {
  assert.equal(titleOf("👨‍👩‍👧‍👦" + "中".repeat(30)), "👨‍👩‍👧‍👦" + "中".repeat(19));
});
test("多行、宽字符、光标与删除", () => {
  const e = new Editor();
  const move = (k) => {
    e.layout(20);
    e.move(k);
  };
  e.insert("a中🙂\r\nbcd");
  move("A");
  assert.equal(e.pos, 2);
  move("3~");
  assert.equal(e.text, "a中\nbcd");
  move("H");
  move("C");
  move("B");
  assert.equal(e.pos, 4);
  move("F");
  move("D");
  move("back");
  assert.equal(e.text, "a中\nbd");
  e.insert("长文本".repeat(30000));
  e.layout(80);
  assert.ok(e.rows.length > 2000);
});
test("公式、中文流程图、表格、代码保真", () => {
  const out = render(
    "$$E=mc^2$$\n\n~~~mermaid\nflowchart TD\n A[开始] --> B[结束]\n~~~\n\n|甲|乙|\n|---|---|\n|一|二|\n\n`$x^2$`",
  );
  assert.match(out, /mc²/);
  assert.match(out, /┬/);
  assert.match(out, /\$x\^2\$/);
  const lines = out.split("\n");
  assert.equal(
    width(lines.find((l) => l.includes("开始"))),
    width(lines.find((l) => l.includes("┌"))),
  );
});
const session = {
  model: "test",
  system: "hello",
  messages: [{ role: "user", content: "历史" }],
};
test("无密钥 SSE 分片、搜索元数据与上下文", async (t) => {
  const frames = [
    {
      candidates: [
        {
          content: { parts: [{ text: "一" }] },
          groundingMetadata: { webSearchQueries: ["关键词"] },
        },
      ],
    },
    {
      candidates: [
        { content: { parts: [{ text: "二" }] }, finishReason: "STOP" },
      ],
      usageMetadata: { totalTokenCount: 5 },
    },
  ];
  const bytes = Buffer.from(
    frames.map((x) => "data: " + JSON.stringify(x) + "\n\n").join(""),
  );
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(
      url,
      "https://example.org/v1beta/models/test:streamGenerateContent?alt=sse",
    );
    const req = JSON.parse(opts.body);
    assert.equal(req.contents.length, 2);
    assert.deepEqual(req.tools, [{ googleSearch: {} }]);
    assert.equal(req.systemInstruction.parts[0].text, "hello");
    return new Response(
      new ReadableStream({
        start(c) {
          for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
          c.close();
        },
      }),
    );
  });
  const chunks = [];
  const a = await ask(
    "https://example.org/",
    session,
    "问题",
    new AbortController().signal,
    (x) => chunks.push(x),
  );
  assert.deepEqual(chunks, ["一", "二"]);
  assert.equal(a.text, "一二");
  assert.equal(a.searched, true);
  assert.equal(a.usage.totalTokenCount, 5);
});
test("中途断流拒绝保存", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        'data: {"candidates":[{"content":{"parts":[{"text":"abc"}]}}]}\n\n',
      ),
  );
  await assert.rejects(
    ask(
      "https://example.org",
      session,
      "hi",
      new AbortController().signal,
      () => {},
    ),
    /流中断/,
  );
});
