import type { ReactNode, SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function Icon({ children, ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  );
}

export function CommandCenterIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="4" />
      <path d="M3 9h18M8 9v11M12 16l2.5-2.5 2 1.5 1.5-2" />
      <circle cx="7" cy="6.5" r=".8" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function AccountsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 21h18M5 21V6a3 3 0 0 1 3-3h5a3 3 0 0 1 3 3v15m0-11h1a2 2 0 0 1 2 2v9M9 7h3m-3 4h3m-3 4h3m-2 6v-2" />
    </Icon>
  );
}

export function DeploymentsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 14V3m-4 4 4-4 4 4M7 11H6a3 3 0 0 0-3 3v4a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-4a3 3 0 0 0-3-3h-1m-4 6.5h4" />
      <circle cx="7.5" cy="17.5" r="1.15" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function ContactsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="4" />
      <circle cx="9" cy="9.5" r="2" />
      <path d="M5.8 16a3.2 3.2 0 0 1 6.4 0M15 10h3m-3 4h3" />
    </Icon>
  );
}

export function AsksIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4h-6l-4 3v-3.5A4 4 0 0 1 4 14z" />
      <path d="M10 9.2a2 2 0 1 1 3.3 1.5c-.8.7-1.3 1-1.3 1.8" />
      <circle cx="12" cy="15" r="1" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function ActivitiesIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10 5h10M10 12h10m-10 7h10M5 6.5v4m0 3v4" />
      <circle cx="5" cy="5" r="1.5" />
      <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="5" cy="19" r="1.5" />
    </Icon>
  );
}

export function ProductFeedbackIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7 4h9a4 4 0 0 1 4 4v2m-3-3 3 3 2-3M17 20H8a4 4 0 0 1-4-4v-2m3 3-3-3-2 3" />
      <path d="M12 7.5c.6 2.8 1.7 3.9 4.5 4.5-2.8.6-3.9 1.7-4.5 4.5-.6-2.8-1.7-3.9-4.5-4.5 2.8-.6 3.9-1.7 4.5-4.5z" />
    </Icon>
  );
}
