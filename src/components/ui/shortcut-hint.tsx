export function ShortcutHint({ hint }: { hint: string }) {
  if (!hint.startsWith("⌘")) return hint;
  return (
    <>
      <span className="me-1">⌘</span>
      {hint.slice(1)}
    </>
  );
}
