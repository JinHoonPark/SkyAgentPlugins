export function estimateTextWidth(text: string, fontSize = 14) {
  let max = 0;
  for (const line of text.split("\n")) {
    let units = 0;
    for (const char of line) {
      const cp = char.codePointAt(0)!;
      units += cp > 0xff ? 1.1 : /[MW@%]/.test(char) ? 0.85 : /[ilI.,: ]/.test(char) ? 0.35 : 0.62;
    }
    max = Math.max(max, units * fontSize);
  }
  return Math.ceil(max);
}
