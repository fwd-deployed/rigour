/** Stands in for a commercial module that adds a settings page. */
export function registerCloudExtensions(register) {
  register({
    settingsNav: {
      items: async () => [
        { label: "Integrations", href: "/settings/integrations" },
        { label: "Team", href: "/settings/team" },
        { label: "Audit", href: "/settings/audit" },
        { label: "Billing", href: "/settings/billing" },
      ],
    },
  });
}
