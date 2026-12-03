import type { PluginTimelineItemProps } from "@getpaseo/plugin/client";
import React from "react";
import { Text, View } from "react-native";
import { otherLabel, unselected, type SentReplyRow } from "../shared/answer.ts";

type Props = PluginTimelineItemProps<{ rows: SentReplyRow[] }>;

function numberedQuestionLabel(label: string, number: number) {
  return /^\d+\.\s+/.test(label) ? label : `${number}. ${label}`;
}

export function SentReplyMessage({ item: { data: { rows } }, theme: { colors }, layout }: Props) {
  let question = 0;
  const body = { fontSize: 14, color: colors.foreground, flexShrink: 1 };
  const label = { fontSize: 12, color: colors.foregroundMuted, flexShrink: 1 };
  return <View style={{ alignSelf: "flex-end", maxWidth: layout.compact ? "96%" : "88%", minWidth: 0,
    borderRadius: 12, backgroundColor: colors.surface2, paddingHorizontal: layout.compact ? 10 : 12, paddingVertical: 8 }}>
    {rows.map((row, index) => <React.Fragment key={index}>
      {index > 0 && <View style={{ height: 1, alignSelf: "stretch", backgroundColor: colors.foregroundMuted, marginVertical: 8 }} />}
      <View style={{ minWidth: 0, gap: 2 }}>
        {"heading" in row ? <Text selectable style={{ ...label, fontWeight: "600" }}>{row.heading}</Text> :
          "button" in row ? <>
            <Text selectable style={label}>버튼</Text>
            <Text selectable style={body}>{row.button}</Text>
          </> : <>
            <Text selectable style={label}>{numberedQuestionLabel(row.label, ++question)}</Text>
            {!row.answers.length && !row.other && <Text selectable style={{ ...body, color: colors.foregroundMuted,
              fontStyle: "italic" }}>{unselected}</Text>}
            {row.answers.length === 1 && !row.other && <Text selectable style={body}>{row.answers[0]}</Text>}
            {row.answers.length > 1 || (row.answers.length > 0 && row.other) ?
              <View style={{ flexDirection: "column", alignItems: "flex-start", gap: 4, minWidth: 0 }}>
                {row.answers.map((answer, chip) => <Text key={chip} selectable style={{ ...body, fontSize: 12,
                  maxWidth: "100%", borderWidth: 1, borderColor: colors.border, borderRadius: 10,
                  backgroundColor: colors.surface1, paddingHorizontal: 8, paddingVertical: 2 }}>{answer}</Text>)}
              </View> : null}
            {row.other && <Text selectable style={body}><Text style={label}>{otherLabel} </Text>{row.other}</Text>}
          </>}
      </View>
    </React.Fragment>)}
  </View>;
}
