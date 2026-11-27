import { questionHeading } from "./card-header.ts";

export function verdictHeader(number: number | undefined, total: number, count: number, itemCount: number, past: boolean) {
  const heading = questionHeading(number, total, "판정 요청");
  const complete = !past && count === itemCount;
  const status = past ? "응답됨" : complete ? "✓ 판정 완료" : `${count}/${itemCount} 판정됨`;
  return { heading, status, complete };
}
