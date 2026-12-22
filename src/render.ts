import width from "string-width";
import { Marked } from "marked";
import { markedTerminal } from "marked-terminal";
import { renderMermaidASCII } from "beautiful-mermaid";
import chalk from "chalk";
import { clean } from "./editor.js";

const symbols: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  theta: "θ",
  pi: "π",
  sigma: "σ",
  mu: "μ",
  lambda: "λ",
  Delta: "Δ",
  sum: "∑",
  prod: "∏",
  int: "∫",
  infty: "∞",
  pm: "±",
  times: "×",
  cdot: "·",
  div: "÷",
  le: "≤",
  ge: "≥",
  leq: "≤",
  geq: "≥",
  neq: "≠",
  approx: "≈",
  rightarrow: "→",
  to: "→",
  partial: "∂",
};
export function formula(raw: string) {
  const text = raw
    .trim()
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1)/($2)")
    .replace(/\\sqrt\{([^{}]+)\}/g, "√($1)")
    .replace(/\\([a-z]+)/gi, (m, k) => symbols[k] ?? m)
    .replace(/([_^])(?:\{(\d+)\}|(\d))/g, (_, op, d, n) =>
      Array.from<string>(d ?? n)
        .map((c) => (op === "^" ? "⁰¹²³⁴⁵⁶⁷⁸⁹" : "₀₁₂₃₄₅₆₇₈₉")[+c])
        .join(""),
    );
  return text.includes("\\") ? raw : text;
}
export function render(input: string, columns = process.stdout.columns || 80) {
  const md = new Marked(
    markedTerminal({
      width: Math.max(20, columns - 2),
      reflowText: true,
      emoji: false,
      hyperlinks: true,
    }),
  );
  md.use({
    extensions: [
      {
        name: "math",
        level: "inline",
        start: (s) => s.search(/\$|\\[[(]/),
        tokenizer(s) {
          const m =
            /^(?:\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\])/.exec(
              s,
            );
          if (m)
            return { type: "math", raw: m[0], text: m.slice(1).find(Boolean) };
        },
        renderer(t) {
          return chalk.yellow(formula(t.text));
        },
      },
    ],
    renderer: {
      code(token) {
        if (token.lang === "mermaid") {
          try {
            return "\n" + diagram(token.text) + "\n\n";
          } catch {
            return false;
          }
        }
        if (token.lang === "math" || token.lang === "latex")
          return "\n" + formula(token.text) + "\n\n";
        return false;
      },
    },
  });
  const text = clean(input.replace(/\r\n/g, "\n"));
  try {
    return md.parse(text, { async: false }).trimEnd();
  } catch {
    return text;
  }
}

// The diagram layout counts UTF-16 code units, so reserve the second cell
// of each wide BMP character before calculating box edges.
function diagram(source: string) {
  const pad = "\uE000";
  if (source.includes(pad)) throw Error("Unsupported label");
  const padded = Array.from(source, (c) =>
    c.length === 1 && width(c) === 2 ? c + pad : c,
  ).join("");
  return renderMermaidASCII(padded, { colorMode: "none" }).replaceAll(pad, "");
}
