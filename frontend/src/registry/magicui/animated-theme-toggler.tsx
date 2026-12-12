import { useCallback, useRef } from "react";
import { flushSync } from "react-dom";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/hooks/useTheme";

interface AnimatedThemeTogglerProps {
  variant?: "circle" | "square";
  duration?: number;
  className?: string;
}

export function AnimatedThemeToggler({
  variant = "square",
  duration = 450,
  className = "",
}: AnimatedThemeTogglerProps) {
  const { theme, toggleTheme } = useTheme();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const isDark = theme === "dark";

  const handleToggle = useCallback(async () => {
    const button = buttonRef.current;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    if (!button || !doc.startViewTransition || prefersReducedMotion) {
      toggleTheme();
      return;
    }

    const { top, left, width, height } = button.getBoundingClientRect();
    const x = left + width / 2;
    const y = top + height / 2;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const transition = doc.startViewTransition(() => {
      flushSync(() => {
        toggleTheme();
      });
    });

    await transition.ready;

    let clipFrames: string[];
    if (variant === "square") {
      const span = Math.max(x, vw - x, y, vh - y);
      clipFrames = [
        `polygon(${x}px ${y}px, ${x}px ${y}px, ${x}px ${y}px, ${x}px ${y}px)`,
        `polygon(${x - span}px ${y - span}px, ${x + span}px ${y - span}px, ${x + span}px ${y + span}px, ${x - span}px ${y + span}px)`,
      ];
    } else {
      const maxRadius = Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y));
      clipFrames = [
        `circle(0px at ${x}px ${y}px)`,
        `circle(${maxRadius}px at ${x}px ${y}px)`,
      ];
    }

    document.documentElement.animate(
      { clipPath: clipFrames },
      {
        duration,
        easing: "ease-in-out",
        pseudoElement: "::view-transition-new(root)",
      }
    );
  }, [duration, toggleTheme, variant]);

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={() => void handleToggle()}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      className={`inline-flex items-center justify-center bg-transparent p-1 text-neutral-900 transition active:scale-90 dark:text-zinc-100 ${className}`}
    >
      {isDark ? (
        <Sun className="h-5 w-5" strokeWidth={1.9} />
      ) : (
        <Moon className="h-5 w-5" strokeWidth={1.9} />
      )}
    </button>
  );
}
