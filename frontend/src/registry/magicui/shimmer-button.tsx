import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";

interface ShimmerButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  shimmerColor?: string;
  shimmerSize?: string;
  borderRadius?: string;
  shimmerDuration?: string;
  background?: string;
  className?: string;
  children: ReactNode;
}

export function ShimmerButton({
  shimmerColor = "#ffffff",
  shimmerSize = "0.1em",
  shimmerDuration = "3s",
  borderRadius = "9999px",
  background = "#18181B",
  className = "",
  children,
  disabled,
  style,
  ...props
}: ShimmerButtonProps) {
  const customStyle = {
    "--spread": "90deg",
    "--shimmer-color": shimmerColor,
    "--radius": borderRadius,
    "--speed": shimmerDuration,
    "--cut": shimmerSize,
    "--bg": background,
    ...style,
  } as CSSProperties;

  return (
    <button
      style={customStyle}
      disabled={disabled}
      className={`group relative z-0 inline-flex cursor-pointer items-center justify-center overflow-hidden rounded-[var(--radius)] border border-white/10 px-4 py-1.5 whitespace-nowrap text-white [background:var(--bg)] transition-transform duration-200 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
      {...props}
    >
      {/* Rotating border shimmer spark */}
      {!disabled && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-20 overflow-hidden"
        >
          <span
            className="animate-shimmer-rotate absolute left-1/2 top-1/2 aspect-square w-[220%]"
            style={{
              background: `conic-gradient(from 0deg, transparent 0deg 280deg, ${shimmerColor} 325deg, transparent 360deg)`,
            }}
          />
        </span>
      )}

      {/* Inner pill backdrop leaving the shimmer visible on the edge */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-[1.5px] -z-10 rounded-[var(--radius)] [background:var(--bg)]"
      />

      {/* Subtle inner highlight */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 rounded-[var(--radius)] shadow-[inset_0_-6px_10px_#ffffff1f] transition-all duration-300 group-hover:shadow-[inset_0_-6px_10px_#ffffff33]"
      />

      <span className="relative z-10">{children}</span>
    </button>
  );
}
