export function tooltip(label: string, name = label) {
  return { "data-tooltip": label, "aria-label": name };
}
