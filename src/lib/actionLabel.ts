interface ActionLabelSource {
  action: string;
  action_zh?: string | null;
}

export function pickActionLabel(sc: ActionLabelSource, lang: string): string {
  return lang.startsWith("zh") && sc.action_zh ? sc.action_zh : sc.action;
}
