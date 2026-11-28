import type { Ref } from "react";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, TextInput, View } from "react-native";
import type { SidebarColors } from "../theme.ts";

interface SearchInputProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly inputRef?: Ref<TextInput>;
  readonly colors: SidebarColors;
}

export function SearchInput({ value, onChange, inputRef, colors }: SearchInputProps) {
  const placeholder = "프로젝트·워크스페이스 검색";
  return (
    <View style={{
      marginHorizontal: 10, marginTop: 10, marginBottom: 6, height: 30, borderRadius: 7,
      borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface1,
      flexDirection: "row", alignItems: "center", paddingHorizontal: 8, gap: 7,
    }}>
      <Icon name="Search" size={14} color={colors.foregroundMuted} />
      <TextInput
        ref={inputRef}
        accessibilityLabel={placeholder}
        placeholder={placeholder}
        placeholderTextColor={colors.foregroundMuted}
        value={value}
        onChangeText={onChange}
        autoCorrect={false}
        autoCapitalize="none"
        onKeyPress={(event) => {
          event.stopPropagation();
          if (event.nativeEvent.key === "Escape") {
            event.preventDefault();
            onChange("");
          }
        }}
        style={{ flex: 1, minWidth: 0, paddingVertical: 0, color: colors.foreground, fontSize: 12.5 }}
      />
      {value !== "" && (
        <Pressable accessibilityRole="button" accessibilityLabel="검색어 지우기" onPress={() => onChange("")}>
          <Icon name="X" size={12} color={colors.foregroundMuted} />
        </Pressable>
      )}
    </View>
  );
}
