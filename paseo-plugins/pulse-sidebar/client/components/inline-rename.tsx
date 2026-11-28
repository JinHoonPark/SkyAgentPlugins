import { useState } from "react";
import { TextInput } from "react-native";
import type { SidebarColors } from "../theme.ts";

interface InlineRenameProps {
  readonly initialName: string;
  readonly onConfirm: (title: string) => void;
  readonly onCancel: () => void;
  readonly colors: SidebarColors;
}

export function InlineRename({ initialName, onConfirm, onCancel, colors }: InlineRenameProps) {
  const [value, setValue] = useState(initialName);
  return (
    <TextInput
      autoFocus
      selectTextOnFocus
      accessibilityLabel="워크스페이스 이름 변경"
      value={value}
      onChangeText={setValue}
      onSubmitEditing={(event) => onConfirm(event.nativeEvent.text)}
      onKeyPress={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
      style={{
        flex: 1, minWidth: 0, height: 22, paddingVertical: 0, paddingHorizontal: 6, fontSize: 13,
        borderRadius: 5, borderWidth: 1, borderColor: colors.accent,
        backgroundColor: colors.surface0, color: colors.foreground,
      }}
    />
  );
}
