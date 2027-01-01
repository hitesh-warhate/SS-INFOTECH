const prompt = "Describe the problem, contribution, and verified outcome.";

// Keep technical names, URLs and decimal versions intact.
export function projectPoints(value: string) {
  const splitter = new Intl.Segmenter("en", { granularity: "sentence" });
  return value.trim().replace(/^Describe the problem, contribution, and verified outcome\.\s*/, "")
    .split(/\r?\n|[•▪●]/)
    .flatMap(line => {
      const text = line.trim();
      const item = text.replace(/^(?:[-*–—]|\d+[.)])\s+/, "");
      if (!item) return [];
      return Array.from(splitter.segment(item), part => part.segment.trim());
    });
}

export function pasteProjectDescription(value: string, start: number, end: number, pasted: string) {
  const combined = value === prompt ? pasted : value.slice(0, start) + pasted + value.slice(end);
  return projectPoints(combined).map(point => "• " + point).join("\n");
}
