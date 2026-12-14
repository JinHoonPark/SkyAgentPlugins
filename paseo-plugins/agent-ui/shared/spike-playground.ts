import { segmentAnswer } from "./segment.ts";

export const playgroundAgentMetadata = "agent-ui.playground";

// SPIKE: an unsupported response is a marker followed only by non-empty bullet lines.
export const spikeUnsupportedMarker = "AGENT_UI_UNSUPPORTED";

export const spikePurposeGuidance = [
  "지원 불가로 판정하기 전에 현재 카탈로그의 기존 부품 조합으로 사용자의 목적을 이룰 수 있는지 먼저 검토하세요.",
  "요청한 구현 방식 그대로는 불가능하더라도 필요한 기능과 제약을 유지하면서 목적을 이룰 수 있으면 지원 불가 대신 그 조합을 사용하세요.",
  '예: 두 카드를 반반 나란히 보여 주고 하나만 선택하게 하려면, 동일한 weight의 Card 두 개를 Row에 배치하고, 같은 value=$/경로와 label(질문), 서로 다른 option(카드 제목)을 지정하세요. 질문은 label에만 쓰고 카드 안에 option 이름을 되풀이하지 말며, 항목은 한 줄에 하나씩 쓰세요.',
].join("\n");

export function extractSpikeUnsupported(answer: string): string[] | undefined {
  const [marker, ...lines] = answer.trim().split(/\r?\n/);
  if (marker !== spikeUnsupportedMarker || !lines.length) return;
  const features = lines.map(line => /^- (.+)$/.exec(line)?.[1].trim());
  if (features.every((feature): feature is string => !!feature)) return features;
}

// SPIKE: use the existing fence scanner, not a second Express parser.
export function extractSpikeExpress(answer: string) {
  const blocks = segmentAnswer(answer).filter(block => block.kind === "block" && block.format === "express");
  if (blocks.length !== 1 || blocks[0].kind !== "block" || !blocks[0].closed || !blocks[0].body.trim())
    throw new Error("에이전트 답변에서 완결된 Express 블록 한 개를 찾지 못했습니다. 다시 지시해 주세요.");
  return blocks[0].body;
}

export function spikeRepairPrompt(errors: string[]) {
  return [
    "도구나 파일을 사용하지 말고, 직전 답변의 Express 블록에 아래 형식 오류가 있으니 수정하세요.",
    ...errors.map(error => "- " + error),
    spikePurposeGuidance,
    "새 화면을 만드는 전체 수정본을 a2ui-express 코드 펜스 한 개로 다시 쓰세요.",
    "목적 자체를 현재 카탈로그의 부품 조합으로 표현할 수 없을 때만 앞서 안내한 " + spikeUnsupportedMarker + " 형식으로만 답하세요.",
  ].join("\n");
}
