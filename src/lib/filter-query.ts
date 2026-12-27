export function toSearchParams(
  searchParams: Record<string, string | string[] | undefined>,
) {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(searchParams)) {
    for (const entry of Array.isArray(value) ? value : [value]) {
      if (entry !== undefined) query.append(name, entry);
    }
  }
  return query;
}

export function withoutFilters(
  query: URLSearchParams,
  names: readonly string[],
) {
  const next = new URLSearchParams(query);
  for (const name of names) next.delete(name);
  return next;
}

export function queryHref(path: string, query: URLSearchParams) {
  const search = query.toString();
  return search ? `${path}?${search}` : path;
}
