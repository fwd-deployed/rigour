type Option = { id: string; label: string };

export function disambiguateOptions(options: Option[]): Option[] {
  const labelCounts = new Map<string, number>();
  const suffixCounts = new Map<string, number>();
  for (const { id, label } of options) {
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
    const key = `${label}\0${id.slice(-8)}`;
    suffixCounts.set(key, (suffixCounts.get(key) ?? 0) + 1);
  }
  return options.map(({ id, label }) => {
    if (labelCounts.get(label) === 1) return { id, label };
    const suffix = id.slice(-8);
    const identifier =
      suffixCounts.get(`${label}\0${suffix}`) === 1 ? suffix : id;
    return { id, label: `${label} (${identifier})` };
  });
}
