export function TagChips({ tags }: { tags: readonly string[] }) {
  if (!tags.length) return null;

  return (
    <span className="inline-flex min-w-0 flex-wrap gap-1.5">
      {tags.map((tag) => (
        <span
          key={tag}
          className="min-w-0 rounded-md border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium wrap-anywhere text-muted-foreground"
        >
          {tag}
        </span>
      ))}
    </span>
  );
}
