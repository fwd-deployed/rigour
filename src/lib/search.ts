export type SearchItem = {
  id: string;
  label: string;
  subtitle: string | null;
  href: string;
};

export type SearchResults = Record<
  "accounts" | "deployments" | "contacts" | "asks",
  SearchItem[]
>;
