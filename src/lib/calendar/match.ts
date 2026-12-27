type Contact = { accountId: string; email: string | null };
type Account = { id: string; domain: string | null };
type UseCase = {
  id: string;
  accountId: string;
  stage: string;
  ownerEmail: string;
};

const activeStages = ["Scoping", "Validation", "Building"];

export function matchAccount(
  external: string[],
  accounts: Account[],
  contacts: Contact[],
) {
  const [best] = accounts
    .map(({ id, domain }) => {
      const known = external.filter((email) =>
        contacts.some(
          (contact) =>
            contact.accountId === id && contact.email?.toLowerCase() === email,
        ),
      );
      const byDomain = domain
        ? external.filter(
            (email) => email.split("@")[1] === domain.toLowerCase(),
          )
        : [];
      return {
        id,
        contacts: known.length,
        attendees: new Set([...known, ...byDomain]).size,
      };
    })
    .filter(({ attendees }) => attendees)
    .sort(
      (a, b) =>
        b.contacts - a.contacts ||
        b.attendees - a.attendees ||
        a.id.localeCompare(b.id),
    );
  return best?.id ?? null;
}

export function matchUseCase(
  accountId: string,
  attendees: string[],
  useCases: UseCase[],
) {
  const own = useCases.filter((useCase) => useCase.accountId === accountId);
  const active = own.filter(({ stage }) => activeStages.includes(stage));
  const candidates = active.length ? active : own;
  if (candidates.length === 1) return candidates[0].id;
  const attended = candidates.filter(({ ownerEmail }) =>
    attendees.includes(ownerEmail.toLowerCase()),
  );
  return attended.length === 1 ? attended[0].id : null;
}
