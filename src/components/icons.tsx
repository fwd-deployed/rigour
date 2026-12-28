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

export function AccountsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 21h18M5 21V6a3 3 0 0 1 3-3h5a3 3 0 0 1 3 3v15m0-11h1a2 2 0 0 1 2 2v9M9 7h3m-3 4h3m-3 4h3m-2 6v-2" />
    </Icon>
  );
}

export function UseCasesIcon(props: IconProps) {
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

function pixelIcon(path: string) {
  return function PixelIcon(props: IconProps) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="currentColor"
        shapeRendering="crispEdges"
        {...props}
      >
        <path d={path} fillRule="evenodd" />
      </svg>
    );
  };
}

export const CommandCenterPixelIcon = pixelIcon(
  "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
);
export const AccountsPixelIcon = pixelIcon(
  "M4 10h2V8h2V6h2V4h4v2h2v2h2v2h2v10h-6v-6h-4v6H4zM10 8h4V6h-4zM6 12h2v6H6zM16 12h2v6h-2z",
);
export const ProductFeedbackPixelIcon = pixelIcon(
  "M6 4h12v16H6zM8 8h8V6H8zM8 12h8v-2H8zM8 16h6v-2H8z",
);
export const UseCasesPixelIcon = pixelIcon(
  "M10 2h4v2h2v14H8V4h2zM10 7h4v4h-4zM6 12h2v6H4v-4h2zM16 12h2v2h2v4h-4zM10 19h4v2h-1v2h-2v-2h-1z",
);
export const DeploymentsPixelIcon = pixelIcon(
  "M4 4h16v7H4zM6 6v3h2V6zM12 6v3h6V6zM4 13h16v7H4zM6 15v3h2v-3zM12 15v3h6v-3z",
);
export const PatternsPixelIcon = pixelIcon(
  "M9 3h6v6H9zM11 5v2h2V5zM11 9h2v2h5v4h-2v-2H8v2H6v-4h5zM4 15h6v6H4zM6 17v2h2v-2zM14 15h6v6h-6zM16 17v2h2v-2z",
);
export const CloseoutsPixelIcon = pixelIcon(
  "M9 3h6v2h4v16H5V5h4zM7 7v12h10V7h-2v2H9V7zM9 13h2v2h2v-2h2v-2h2v2h-2v2h-2v2h-2v-2H9z",
);
export const IntegrationsPixelIcon = pixelIcon(
  "M8 3h2v5h4V3h2v5h3v2h-2v5h-2v2h-2v4h-2v-4H9v-2H7v-5H5V8h3zM9 10v4h2v2h2v-2h2v-4z",
);
export const TeamPixelIcon = pixelIcon(
  "M5 5h6v6H5zM13 5h6v6h-6zM3 15h2v-2h6v2h2v5H3zM15 15h-2v-2h6v2h2v5h-6z",
);
export const WatchPixelIcon = pixelIcon(
  "M8 4h8v2h2v2h2v8h-2v2h-2v2H8v-2H6v-2H4V8h2V6h2zM8 8H6v8h2v2h8v-2h2V8h-2V6H8zM10 8h2v4h4v2h-6z",
);
export const SearchPixelIcon = pixelIcon(
  "M8 4h6v2h2v2h2v6h-2v2h-2v2H8v-2H6v-2H4V8h2V6h2zM8 8h6v6H8zM16 16h2v2h-2zM18 18h2v2h-2z",
);
