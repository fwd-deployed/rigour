const messages = {
  unavailable: "Google sign-in is unavailable. Use your email and password.",
  cancelled: "Google sign-in was cancelled.",
  failed: "Google sign-in didn’t complete. Try again.",
  untrusted_email:
    "Google can’t confirm that you own this email address. Use your email and password.",
  no_account:
    "No Rigour account matches this Google account. Ask a workspace admin for an invitation.",
  account_conflict:
    "This email is linked to a different Google account. Use your email and password.",
  no_access: "This account doesn’t have access to the workspace.",
};

export type GoogleSignInError = keyof typeof messages;

export function googleSignInMessage(code: unknown) {
  return typeof code === "string" && Object.hasOwn(messages, code)
    ? messages[code as GoogleSignInError]
    : undefined;
}
