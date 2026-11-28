import { Platform } from "react-native";

export interface SurfaceKeyEvent {
  readonly key: string;
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly nativeEvent?: { readonly isComposing?: boolean };
  preventDefault(): void;
  stopPropagation(): void;
}

// RN Web forwards onKeyDown on View. Attach it through the RN surface on web only.
export function webKeyProps(onKeyDown: (event: SurfaceKeyEvent) => void) {
  return Platform.OS === "web" ? { onKeyDown } : {};
}
