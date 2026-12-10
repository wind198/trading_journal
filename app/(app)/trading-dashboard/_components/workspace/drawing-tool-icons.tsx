import type { SVGProps } from "react";

// Geometry icons use the same 24px grid and currentColor as Lucide.
type DrawingIconProps = SVGProps<SVGSVGElement>;

function DrawingIcon({ children, ...props }: DrawingIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export function ParallelChannelIcon(props: DrawingIconProps) {
  return (
    <DrawingIcon {...props}>
      <path d="M3 14 17 3M7 21 21 10" />
      <path d="m5 17.5 14-11" strokeDasharray="2 3" />
      <circle cx={3} cy={14} r={1} />
      <circle cx={17} cy={3} r={1} />
      <circle cx={21} cy={10} r={1} />
    </DrawingIcon>
  );
}

export function TrendlineIcon(props: DrawingIconProps) {
  return (
    <DrawingIcon {...props}>
      <path d="m5.5 18.5 13-13" />
      <circle cx={4} cy={20} r={2} />
      <circle cx={20} cy={4} r={2} />
    </DrawingIcon>
  );
}

export function RectangleIcon(props: DrawingIconProps) {
  return (
    <DrawingIcon {...props}>
      <rect x={3} y={6} width={18} height={12} rx={0.5} />
    </DrawingIcon>
  );
}

export function FibonacciRangeIcon(props: DrawingIconProps) {
  return (
    <DrawingIcon {...props}>
      <path d="M3 3h18M3 8h18M3 12h18M3 16h18M3 21h18" />
      <path d="M4 21 16 3" strokeDasharray="2 3" />
    </DrawingIcon>
  );
}

export function FibonacciExtensionIcon(props: DrawingIconProps) {
  return (
    <DrawingIcon {...props}>
      <path d="M3 3h18M3 8h18M3 13h18M3 21h18" opacity={0.65} />
      <path d="m3 21 6-8 5 4 7-14M16 3h5v5" />
    </DrawingIcon>
  );
}

export function PolylineArrowIcon(props: DrawingIconProps) {
  return (
    <DrawingIcon {...props}>
      <path d="m3 20 5-12 6 7 7-12M15 4l6-1-1 6" />
    </DrawingIcon>
  );
}

export function WarningCircleIcon(props: DrawingIconProps) {
  return (
    <DrawingIcon {...props}>
      <circle cx={12} cy={12} r={9} />
      <path d="M12 7v6M12 16.5v.5" />
    </DrawingIcon>
  );
}
