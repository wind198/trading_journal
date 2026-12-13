function* wrappedLines(
  text: string,
  width: number,
  measure: (text: string) => number,
): Generator<string> {
  for (const paragraph of text.trim().split(/\r?\n/u)) {
    let line = "";
    for (const word of paragraph.match(/\S+/gu) ?? []) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next) <= width) {
        line = next;
        continue;
      }
      if (line) yield line;
      line = "";
      if (measure(word) <= width) {
        line = word;
        continue;
      }
      for (const character of word) {
        if (line && measure(line + character) > width) {
          yield line;
          line = "";
        }
        line += character;
      }
    }
    yield line;
  }
}

export function scenarioDescriptionLines(
  text: string,
  width: number,
  maxLines: number,
  measure: (text: string) => number,
): string[] {
  if (!text.trim() || maxLines < 1 || width < measure("…")) return [];
  const lines: string[] = [];
  for (const line of wrappedLines(text, width, measure)) {
    if (lines.length < maxLines) {
      lines.push(line);
      continue;
    }
    const last = Array.from(lines[maxLines - 1]);
    while (last.length && measure(last.join("") + "…") > width) last.pop();
    lines[maxLines - 1] = last.join("").trimEnd() + "…";
    break;
  }
  return lines;
}
