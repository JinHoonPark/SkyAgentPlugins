import { Text } from "react-native";
import type { SidebarColors } from "../theme.ts";

export function EmptySearch({ query, colors }: { query: string; colors: SidebarColors }) {
  if (query === "") return null;
  return (
    <Text style={{ color: colors.foregroundMuted, fontSize: 12, textAlign: "center", paddingVertical: 28, paddingHorizontal: 16 }}>
      {`'${query}'와 일치하는 프로젝트·워크스페이스가 없습니다`}
    </Text>
  );
}
