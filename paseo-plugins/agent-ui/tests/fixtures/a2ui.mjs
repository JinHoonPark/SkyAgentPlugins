import { catalogId } from "../../shared/a2ui.ts";
import { segmentAnswer } from "../../shared/segment.ts";

export const text = (text = "합성", id = "root") => ({ id, component: "Text", text });
export const create = (id = "surface", components = [text()], dataModel = {}) =>
  ({ version: "1.0", createSurface: { surfaceId: id, catalogId, components, dataModel } });
export const components = (surfaceId, parts) => ({ version: "1.0", updateComponents: { surfaceId, components: parts } });
export const data = (surfaceId, value, path) => ({ version: "1.0", updateDataModel: { surfaceId, path, value } });
export const remove = surfaceId => ({ version: "1.0", deleteSurface: { surfaceId } });
export const fenced = value => "```a2ui\n" + (typeof value === "string" ? value : JSON.stringify(value)) + "\n```\n";
export const block = value => segmentAnswer(fenced(value))[0];

export function entry(seq, type, text, turnId = "turn-1", messageId = "msg-" + seq) {
  return { seqStart: seq, seqEnd: seq, turnId, item: { type, text, messageId, timestamp: new Date(seq).toISOString() } };
}
