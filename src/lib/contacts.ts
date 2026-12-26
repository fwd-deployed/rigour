import type { Contact } from "@/db/schema";

export const contactPersonas = [
  "Champion",
  "Technical Lead",
  "Exec Sponsor",
  "Operator",
] as const satisfies readonly Contact["persona"][];
export type ContactPersona = Contact["persona"];
export type ContactFields = Pick<
  Contact,
  "name" | "email" | "roleTitle" | "persona" | "commsChannel"
>;

export const contactPersonaVariants = {
  Champion: "success",
  "Technical Lead": "secondary",
  "Exec Sponsor": "default",
  Operator: "outline",
} as const satisfies Record<ContactPersona, string>;

export function contactFormFields(form: FormData, initial?: ContactFields) {
  return Object.fromEntries(
    [...form].filter(
      ([key, value]) =>
        !initial || value !== (initial[key as keyof ContactFields] ?? ""),
    ),
  );
}

function fieldText(value: unknown, label: string, limit: number) {
  if (
    typeof value !== "string" ||
    value.trim().length > limit ||
    value.includes("\0")
  ) {
    throw new Error(`${label} must be text of at most ${limit} characters.`);
  }
  return value.trim();
}

export function parseContactFields(input: unknown): Partial<ContactFields> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Provide a contact object.");
  }
  const fields: Partial<ContactFields> = {};
  for (const [key, value] of Object.entries(input)) {
    switch (key) {
      case "name":
        fields.name = fieldText(value, "Name", 120);
        if (!fields.name) throw new Error("Enter a contact name.");
        break;
      case "persona": {
        const persona = contactPersonas.find((option) => option === value);
        if (!persona) throw new Error("Choose a valid persona.");
        fields.persona = persona;
        break;
      }
      case "email": {
        const email = value === null ? "" : fieldText(value, "Email", 254);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new Error("Enter a valid email address.");
        }
        fields.email = email || null;
        break;
      }
      case "roleTitle":
        fields.roleTitle =
          value === null ? null : fieldText(value, "Role title", 120) || null;
        break;
      case "commsChannel":
        fields.commsChannel =
          value === null
            ? null
            : fieldText(value, "Comms channel", 300) || null;
        break;
      default:
        throw new Error("Unsupported contact field.");
    }
  }
  return fields;
}
