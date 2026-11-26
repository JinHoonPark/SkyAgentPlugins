export type Flowchart = {
  direction: "TD" | "LR";
  nodes: { id: string; label: string }[];
  edges: { from: string; to: string; label?: string }[];
};

function statements(source: string) {
  const parts: { text: string; line: number }[] = [];
  let start = 0;
  let line = 1;
  let statementLine = 1;
  let bracket = false;
  let pipe = false;
  let quoted = false;
  for (let i = 0; i <= source.length; i++) {
    const char = source[i];
    const separator = char === "\n" || (char === ";" && !quoted && !bracket && !pipe) || i === source.length;
    if (separator) {
      const text = source.slice(start, i).trim();
      if (text) parts.push({ text, line: statementLine });
      if (char === "\n") line++;
      statementLine = line;
      start = i + 1;
      bracket = false;
      pipe = false;
      quoted = false;
    } else if (char === '"') quoted = !quoted;
    else if (!quoted && !pipe && char === "[") bracket = true;
    else if (!quoted && !pipe && char === "]") bracket = false;
    else if (!quoted && !bracket && char === "|") pipe = !pipe;
  }
  return parts;
}

export function parseFlowchart(source: string): Flowchart {
  const [first, ...rest] = statements(source);
  const direction = /^(?:flowchart|graph)\s+(TD|LR)$/.exec(first?.text ?? "")?.[1] as Flowchart["direction"] | undefined;
  if (!direction) throw new Error("flowchart 또는 graph 뒤에 TD 또는 LR 방향이 필요하다.");
  const nodes = new Map<string, { id: string; label: string }>();
  const edges: Flowchart["edges"] = [];

  for (const { text, line } of rest) {
    const fail = () => { throw new Error(line + "행에 지원하지 않는 순서도 구문이 있다."); };
    if (/^(?:click|link|style|classDef|class|linkStyle|subgraph|end|direction)\b/i.test(text)) fail();
    let remaining = text;

    function readNode() {
      const match = /^([a-zA-Z0-9_][a-zA-Z0-9_-]*?)(?=\s|\[|-->|$)/.exec(remaining);
      if (!match) return fail();
      const id = match[1];
      remaining = remaining.slice(match[0].length).trimStart();
      if (remaining.startsWith("[")) {
        const label = /^\[(?:"([^"]+)"|([^"\]]+))\]/.exec(remaining);
        if (!label || !(label[1] ?? label[2]).trim()) return fail();
        nodes.set(id, { id, label: (label[1] ?? label[2]).trim() });
        remaining = remaining.slice(label[0].length).trimStart();
      } else if (!nodes.has(id)) nodes.set(id, { id, label: id });
      return id;
    }

    let from = readNode();
    while (remaining) {
      if (!remaining.startsWith("-->")) fail();
      remaining = remaining.slice(3).trimStart();
      let label: string | undefined;
      if (remaining.startsWith("|")) {
        const stop = remaining.indexOf("|", 1);
        if (stop < 2) fail();
        label = remaining.slice(1, stop).trim();
        if (label.startsWith('"') && label.endsWith('"')) label = label.slice(1, -1).trim();
        if (!label) fail();
        remaining = remaining.slice(stop + 1).trimStart();
      }
      const to = readNode();
      edges.push({ from, to, ...(label === undefined ? {} : { label }) });
      from = to;
      if (edges.length > 256) throw new Error("다이어그램 간선은 256개까지 그릴 수 있다.");
    }
    if (nodes.size > 128) throw new Error("다이어그램 노드는 128개까지 그릴 수 있다.");
  }
  if (!nodes.size) throw new Error("다이어그램에 노드가 필요하다.");
  return { direction, nodes: [...nodes.values()], edges };
}
