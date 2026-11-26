import { estimateTextWidth } from "./text-size.ts";

export const tableMinWidth = 72;
export const tableMaxWidth = 320;
export const tableCellPadding = 8;

export function tableColumnWidths(rows: readonly (readonly string[])[], measure = (text: string, _header: boolean) =>
  estimateTextWidth(text)) {
  return (rows[0] ?? []).map((_, column) => {
    const natural = Math.max(...rows.map((row, index) => measure(row[column] ?? "", index === 0)));
    return Math.min(tableMaxWidth, Math.max(tableMinWidth, Math.ceil(natural + tableCellPadding * 2 + 1)));
  });
}
