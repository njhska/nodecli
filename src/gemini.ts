import type {
  GenerateContentResponse,
  GenerateContentResponseUsageMetadata,
} from "@google/genai";
import { createParser } from "eventsource-parser";

export type Message = { role: "user" | "model"; content: string };
export type Session = {
  id?: string;
  model: string;
  system: string;
  messages: Message[];
};
export type Answer = {
  text: string;
  usage: GenerateContentResponseUsageMetadata;
  searches: string[];
  searched: boolean | null;
};

export async function ask(
  base: string,
  s: Session,
  prompt: string,
  signal: AbortSignal,
  write: (chunk: string) => void,
): Promise<Answer> {
  const contents = [...s.messages, { role: "user", content: prompt }].map(
    (m) => ({ role: m.role, parts: [{ text: m.content }] }),
  );
  const res = await fetch(
    base.replace(/\/+$/, "") +
      "/v1beta/models/" +
      encodeURIComponent(s.model) +
      ":streamGenerateContent?alt=sse",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      signal,
      body: JSON.stringify({
        contents,
        systemInstruction: s.system
          ? { parts: [{ text: s.system }] }
          : undefined,
        tools: [{ googleSearch: {} }],
      }),
    },
  );
  if (!res.ok || !res.body)
    throw Error(
      "Gemini HTTP " + res.status + " " + (await res.text()).slice(0, 500),
    );
  const answer: Answer = { text: "", usage: {}, searches: [], searched: null };
  let finish = "";
  const parser = createParser({
    onEvent({ data }) {
      if (data.trim() === "[DONE]") return;
      const frame: GenerateContentResponse & { error?: { message: string } } =
        JSON.parse(data);
      if (frame.error) throw Error(frame.error.message);
      if (frame.promptFeedback?.blockReason)
        throw Error(frame.promptFeedback.blockReason);
      Object.assign(answer.usage, frame.usageMetadata);
      const c = frame.candidates?.[0];
      if (!c) return;
      const g = c.groundingMetadata;
      if (g?.webSearchQueries) answer.searches.push(...g.webSearchQueries);
      if (
        answer.searches.length ||
        g?.groundingChunks?.some((x) => x.web) ||
        g?.searchEntryPoint
      )
        answer.searched = true;
      else if (g?.webSearchQueries) answer.searched ??= false;
      for (const p of c.content?.parts ?? [])
        if (p.text && !p.thought) {
          answer.text += p.text;
          write(p.text);
        }
      if (c.finishReason) finish = c.finishReason;
    },
  });
  const decoder = new TextDecoder();
  for await (const b of res.body)
    parser.feed(decoder.decode(b, { stream: true }));
  parser.feed(decoder.decode() + "\n\n");
  if (!answer.text || finish !== "STOP")
    throw Error(
      "未获得完整回答 (" + (finish || "流中断或缺少 finishReason") + ")",
    );
  return answer;
}
