import type {
  NewAccount,
  NewActivity,
  NewAsk,
  NewContact,
  NewDeployment,
  NewUseCase,
  NewUser,
} from "./schema";

type Fixture<T> = Omit<T, "workspaceId"> & { id: string };

function id(sequence: number) {
  return `7269676f-7572-4000-8000-${String(sequence).padStart(12, "0")}`;
}

export function demoData(now: Date) {
  const day = (offset: number) =>
    new Date(now.getTime() + offset * 24 * 60 * 60 * 1000);
  const date = (offset: number) => day(offset).toISOString().slice(0, 10);
  const maya = id(1);
  const alex = id(2);
  const northstar = id(101);
  const meridian = id(102);
  const kestrel = id(103);
  const clinical = id(201);
  const safety = id(202);
  const dispatch = id(203);
  const routing = id(204);
  const telemetry = id(205);
  const firewall = id(401);
  const northstarProduction = id(601);
  const northstarSandbox = id(602);
  const meridianStaging = id(603);
  const kestrelPilot = id(604);

  return {
    users: [
      {
        id: maya,
        name: "Maya Chen",
        email: "maya@rigour.example",
        passwordHash: "!",
      },
      {
        id: alex,
        name: "Alex Rivera",
        email: "alex@rigour.example",
        passwordHash: "!",
      },
    ] satisfies Fixture<NewUser>[],
    accounts: [
      {
        id: northstar,
        name: "Northstar Health",
        industry: "Healthcare",
        domain: "northstar.example",
        tier: "Enterprise",
        arr: 240000,
        health: "Green",
        fdeOwnerId: maya,
        partnerOwner: "Morgan Ellis",
        environmentNotes:
          "Customer-managed AWS. Run evals only against de-identified fixtures.",
        lastActivityAt: day(-1),
      },
      {
        id: meridian,
        name: "Meridian Logistics",
        industry: "Logistics",
        domain: "meridian.example",
        tier: "Mid-Market",
        arr: 120000,
        health: "Yellow",
        fdeOwnerId: alex,
        slackChannelUrl: "https://example.com/meridian/dispatch-channel",
        environmentNotes:
          "Staging runs in Azure. Customer IT owns inbound firewall rules.",
        lastActivityAt: day(-2),
      },
      {
        id: kestrel,
        name: "Kestrel Energy",
        industry: "Energy",
        domain: "kestrel.example",
        tier: "Startup",
        arr: 60000,
        health: "Red",
        fdeOwnerId: maya,
        environmentNotes:
          "Isolated pilot environment. Next review depends on site telemetry.",
        lastActivityAt: day(-12),
      },
    ] satisfies Fixture<NewAccount>[],
    deployments: [
      {
        id: northstarProduction,
        accountId: northstar,
        name: "Northstar Production — Dedicated US East",
        deploymentType: "Dedicated SaaS",
        environment: "Production",
        status: "Active",
        cloudProvider: "AWS",
        region: "us-east-1",
        networkingStack:
          "Private subnets across two availability zones. Inbound traffic uses AWS PrivateLink; outbound traffic passes through an allowlisted egress proxy.",
        connectors: [
          {
            name: "AWS PrivateLink",
            kind: "Private link",
            endpointOrTarget: "northstar-ingress.internal.example",
            status: "Active",
          },
          {
            name: "Snowflake",
            kind: "Data warehouse",
            endpointOrTarget: "northstar_analytics",
            status: "Active",
          },
          {
            name: "Okta",
            kind: "SSO / SCIM",
            endpointOrTarget: "northstar.okta.example",
            status: "Active",
          },
        ],
        securityAndComplianceNotes:
          "US data residency, dedicated isolation boundary, and customer-managed AWS KMS keys.",
      },
      {
        id: northstarSandbox,
        accountId: northstar,
        name: "Northstar Evaluation Sandbox",
        deploymentType: "SaaS",
        environment: "Sandbox",
        status: "Active",
        cloudProvider: "AWS",
        region: "us-east-1",
        networkingStack:
          "Shared SaaS ingress over TLS, with OAuth access to synthetic fixtures.",
        connectors: [
          {
            name: "Fixture catalog",
            kind: "OAuth API",
            endpointOrTarget: "fixtures.northstar.example",
            status: "Active",
          },
        ],
        securityAndComplianceNotes: "Synthetic fixtures only; no patient data.",
      },
      {
        id: meridianStaging,
        accountId: meridian,
        name: "Meridian Dispatch Staging",
        deploymentType: "Self-Hosted / VPC",
        environment: "Staging",
        status: "Provisioning",
        cloudProvider: "Azure",
        region: "eastus2",
        networkingStack:
          "Customer-managed virtual network with IP allowlisting and mTLS between dispatch services.",
        connectors: [
          {
            name: "Azure Private Link",
            kind: "Private link",
            endpointOrTarget: "dispatch-staging.meridian.example",
            status: "Pending",
          },
        ],
      },
      {
        id: kestrelPilot,
        accountId: kestrel,
        name: "Kestrel Telemetry Pilot",
        deploymentType: "On-Prem / Air-Gapped",
        environment: "Sandbox",
        status: "Degraded",
        cloudProvider: "On-Prem",
        region: "Site 02",
        networkingStack:
          "Isolated pilot VLAN. A local firewall denies external egress.",
        connectors: [
          {
            name: "Telemetry historian",
            kind: "Local data connector",
            endpointOrTarget: "historians.site02.internal.example",
            status: "Degraded",
          },
        ],
      },
    ] satisfies Fixture<NewDeployment>[],
    useCases: [
      {
        id: clinical,
        deploymentId: northstarProduction,
        accountId: northstar,
        fdeOwnerId: maya,
        title: "Clinical intake triage",
        stage: "Live",
        targetGoLiveDate: date(-14),
        successCriteria: "Route 95% of eligible cases to the right queue.",
        complianceNotes: "No patient identifiers in application logs.",
      },
      {
        id: safety,
        deploymentId: northstarSandbox,
        accountId: northstar,
        fdeOwnerId: maya,
        title: "Safety escalation evals",
        stage: "Validation",
        targetGoLiveDate: date(20),
        successCriteria:
          "Match manual escalation decisions on an agreed holdout set.",
      },
      {
        id: dispatch,
        deploymentId: meridianStaging,
        accountId: meridian,
        fdeOwnerId: alex,
        title: "Warehouse dispatch events",
        stage: "Building",
        targetGoLiveDate: date(12),
        promisedIntegrations: "Azure Event Hubs; warehouse dispatch webhook",
        trackerUrl: "https://example.com/meridian/dispatch-tracker",
      },
      {
        id: routing,
        deploymentId: meridianStaging,
        accountId: meridian,
        fdeOwnerId: alex,
        title: "Exception routing",
        stage: "Scoping",
        targetGoLiveDate: date(30),
      },
      {
        id: telemetry,
        deploymentId: kestrelPilot,
        accountId: kestrel,
        fdeOwnerId: maya,
        title: "Site telemetry pilot",
        stage: "Paused",
      },
      {
        id: id(206),
        accountId: kestrel,
        fdeOwnerId: maya,
        title: "Field diagnostics rollout",
        stage: "Scoping",
      },
    ] satisfies Fixture<NewUseCase>[],
    contacts: [
      {
        id: id(301),
        accountId: northstar,
        name: "Priya Rao",
        email: "priya@northstar.example",
        roleTitle: "Clinical Operations Director",
        persona: "Champion",
        commsChannel: "Slack: @priya",
      },
      {
        id: id(302),
        accountId: northstar,
        name: "Devin Cho",
        email: "devin@northstar.example",
        roleTitle: "VP of Operations",
        persona: "Exec Sponsor",
      },
      {
        id: id(303),
        accountId: meridian,
        name: "Marcus Lee",
        email: "marcus@meridian.example",
        roleTitle: "Platform Engineering Lead",
        persona: "Technical Lead",
      },
      {
        id: id(304),
        accountId: meridian,
        name: "Nadia Flores",
        roleTitle: "Dispatch Shift Lead",
        persona: "Operator",
      },
      {
        id: id(305),
        accountId: kestrel,
        name: "Samira Patel",
        email: "samira@kestrel.example",
        roleTitle: "Site Reliability Lead",
        persona: "Technical Lead",
      },
    ] satisfies Fixture<NewContact>[],
    asks: [
      {
        id: firewall,
        accountId: meridian,
        useCaseId: dispatch,
        title: "Approve staging firewall rule",
        description:
          "Customer IT needs to approve the dispatch webhook ingress rule before validation can resume.",
        kind: "Blocker",
        waitingOn: "Customer",
        status: "Blocked",
        priority: "P0",
        externalUrl: "https://example.com/meridian/firewall-ticket",
        createdAt: day(-3),
      },
      {
        id: id(402),
        accountId: northstar,
        useCaseId: safety,
        title: "Support audit log export",
        description:
          "Security reviewers need a scheduled export of audit events.",
        kind: "Product Feedback",
        waitingOn: "Core Product",
        status: "Open",
        priority: "P1",
        tags: ["audit-export", "compliance"],
        externalUrl: "https://example.com/product/audit-export",
        createdAt: day(-2),
      },
      {
        id: id(403),
        accountId: meridian,
        title: "Export dispatch audit history",
        description:
          "Operations wants downloadable audit history for dispatch exceptions.",
        kind: "Product Feedback",
        waitingOn: "Core Product",
        status: "Open",
        priority: "P1",
        tags: ["audit-export"],
        createdAt: day(-2),
      },
      {
        id: id(407),
        accountId: kestrel,
        title: "Export telemetry audit history",
        description:
          "Workaround: a nightly job copies the audit table to the customer's bucket as CSV.",
        kind: "Product Feedback",
        waitingOn: "Core Product",
        status: "Done",
        priority: "P2",
        tags: ["audit-export"],
        createdAt: day(-20),
      },
      {
        id: id(404),
        accountId: meridian,
        useCaseId: dispatch,
        title: "Commit an Event Hubs connector",
        kind: "Integration Promise",
        waitingOn: "FDE",
        status: "In Progress",
        priority: "P1",
        createdAt: day(-4),
      },
      {
        id: id(405),
        accountId: northstar,
        useCaseId: clinical,
        title: "Hand off incident runbook",
        kind: "Delivery Task",
        waitingOn: "FDE",
        status: "Done",
        priority: "P2",
        createdAt: day(-4),
      },
      {
        id: id(406),
        accountId: kestrel,
        useCaseId: telemetry,
        title: "Share a representative telemetry sample",
        kind: "Blocker",
        waitingOn: "Customer",
        status: "Blocked",
        priority: "P1",
        createdAt: day(-15),
      },
    ] satisfies Fixture<NewAsk>[],
    activities: [
      {
        id: id(501),
        accountId: northstar,
        useCaseId: clinical,
        kind: "Milestone",
        summary:
          "Triage is live. The customer operations team accepted the runbook.",
        authorId: maya,
        occurredAt: day(-1),
      },
      {
        id: id(502),
        accountId: meridian,
        useCaseId: dispatch,
        askId: firewall,
        kind: "Follow-up",
        summary: "Check with customer IT on firewall approval.",
        authorId: alex,
        occurredAt: day(-5),
        dueAt: day(-1),
      },
      {
        id: id(503),
        accountId: northstar,
        useCaseId: safety,
        kind: "Follow-up",
        summary: "Confirm the escalation holdout set with Priya.",
        authorId: maya,
        occurredAt: day(-2),
        dueAt: day(2),
      },
      {
        id: id(504),
        accountId: meridian,
        useCaseId: routing,
        kind: "Slack Decision",
        summary: "Start exception routing with one warehouse before expanding.",
        authorId: alex,
        occurredAt: day(-2),
      },
      {
        id: id(505),
        accountId: kestrel,
        useCaseId: telemetry,
        kind: "Call",
        summary: "Paused the pilot pending a telemetry sample from the site.",
        authorId: maya,
        occurredAt: day(-12),
      },
      {
        id: id(506),
        accountId: northstar,
        useCaseId: clinical,
        kind: "Follow-up",
        summary: "Send the use case runbook to the operations team.",
        authorId: maya,
        occurredAt: day(-5),
        dueAt: day(-2),
        completedAt: day(-3),
      },
    ] satisfies Fixture<NewActivity>[],
  };
}
