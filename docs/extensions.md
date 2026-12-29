# Extensions

Rigour is open core. This repository (MIT) is a complete, self-hostable app. A separate hosted or commercial distribution adds to it through the registry in [`src/lib/extensions/`](../src/lib/extensions/), without editing core files.

## Boundary

Core owns the CRM, self-hosted mode, MCP, bring-your-own-key and local AI, and the defaults below. Billing, enterprise SSO, managed AI keys and caps, hosted OAuth apps, and audit export belong in an extension module.

## Contracts

The types are in [`types.ts`](../src/lib/extensions/types.ts) and the defaults in [`defaults.ts`](../src/lib/extensions/defaults.ts).

| Key            | Interface               | Open-source default                                                                                                                       |
| -------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `entitlements` | `EntitlementsProvider`  | Every feature is enabled; seats and integrations are unlimited.                                                                           |
| `auth`         | `AuthExtensionProvider` | No SSO; the hook does not require email verification. Core hosted signup still does.                                                      |
| `ai`           | `AiProviderExtension`   | Leaves the AI configuration unchanged, with no caps or metering.                                                                          |
| `oauth`        | `OAuthConfigProvider`   | Reads Slack, Linear, GitHub App, Google Sign-In, and Google Calendar app credentials and applicable webhook secrets from the environment. |
| `audit`        | `AuditSink`             | Writes one JSON line per event to stdout and appends workspace-scoped events to `audit_logs` when a database is configured.               |
| `settingsNav`  | `SettingsNavExtension`  | Returns Integrations, Team, and Audit.                                                                                                    |

Registering an extension only affects features that call its hook. For example, team invitations check the seat limit, while hosted signup's email verification is enforced by core, independently of the `auth` hook.

## Writing a module

A module exports `registerCloudExtensions`. It receives `register`, which replaces the keys you pass and keeps the other defaults. It may be async.

```js
export function registerCloudExtensions(register) {
  register({
    audit: {
      async record(event) {
        await forward(event);
      },
    },
  });
}
```

Set `RIGOUR_EXTENSIONS_MODULE` to a package name, or to a file path that is absolute or starts with `./` or `../` (relative to the working directory):

```sh
RIGOUR_EXTENSIONS_MODULE=@rigour/cloud
```

The [web server](../src/instrumentation.ts) and [worker](../src/worker-cli.ts) each load it at startup. Configure both processes with the same module. Node.js loads it directly, outside the Next.js bundle, so it must be runnable JavaScript and cannot use the `@/` import alias. A module that cannot be imported or lacks `registerCloudExtensions` stops the process from starting normally rather than falling back to the defaults.

## Reading an extension

Call `getExtensions()` when handling a request, not at module load, so that registration has happened:

```ts
import { getExtensions } from "@/lib/extensions/registry";

const seat = await getExtensions().entitlements.checkSeatLimit(workspaceId);
```

The workspace sidebar lists the `settingsNav` items in order and shows `/settings/audit` to admins and owners only. When the password login API answers `403` with a `signInUrl`, the sign-in page links to it.

In tests, `registerExtensions()` installs a mock and `resetExtensions()` restores the defaults.
