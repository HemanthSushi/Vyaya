import { useEffect, useRef } from "react";
import { useInView, useMotionValue, useSpring } from "framer-motion";
import { splitMoneyParts } from "@/lib/currency";

interface NumberTickerProps {
  value: number;
  startValue?: number;
  direction?: "up" | "down";
  delay?: number;
  decimalPlaces?: number;
  locale?: string;
  currency?: string;
  className?: string;
  fractionClassName?: string;
}

export function NumberTicker({
  value,
  startValue = 0,
  direction = "up",
  delay = 0,
  decimalPlaces = 0,
  locale = "en-US",
  currency,
  className = "",
  fractionClassName = "",
}: NumberTickerProps) {
  const containerRef = useRef<HTMLSpanElement>(null);
  const integerRef = useRef<HTMLSpanElement>(null);
  const fractionRef = useRef<HTMLSpanElement>(null);

  const initialVal = direction === "down" ? value : startValue;
  const motionValue = useMotionValue(initialVal);
  const springValue = useSpring(motionValue, {
    damping: 60,
    stiffness: 180,
  });
  const isInView = useInView(containerRef, { once: true, margin: "0px" });

  useEffect(() => {
    if (!isInView) return;
    const target = direction === "down" ? startValue : value;
    const timer = window.setTimeout(() => {
      motionValue.set(target);
    }, delay * 1000);
    return () => window.clearTimeout(timer);
  }, [motionValue, isInView, delay, value, direction, startValue]);

  useEffect(() => {
    const updateDom = (latest: number) => {
      if (currency && integerRef.current && fractionRef.current) {
        const parts = splitMoneyParts(latest, currency);
        integerRef.current.textContent = parts.integer;
        fractionRef.current.textContent = parts.fraction;
        return;
      }
      if (integerRef.current) {
        integerRef.current.textContent = Intl.NumberFormat(locale, {
          minimumFractionDigits: decimalPlaces,
          maximumFractionDigits: decimalPlaces,
        }).format(Number(latest.toFixed(decimalPlaces)));
      }
    };

    updateDom(springValue.get());
    const unsubscribe = springValue.on("change", updateDom);
    return () => unsubscribe();
  }, [springValue, decimalPlaces, locale, currency]);

  if (currency) {
    const initialParts = splitMoneyParts(initialVal, currency);
    return (
      <span ref={containerRef} className="inline-flex items-start tabular-nums">
        <span ref={integerRef} className={className}>
          {initialParts.integer}
        </span>
        <span ref={fractionRef} className={fractionClassName}>
          {initialParts.fraction}
        </span>
      </span>
    );
  }

  return (
    <span
      ref={containerRef}
      className={`inline-block tabular-nums tracking-wider ${className}`}
    >
      <span ref={integerRef}>
        {Intl.NumberFormat(locale, {
          minimumFractionDigits: decimalPlaces,
          maximumFractionDigits: decimalPlaces,
        }).format(initialVal)}
      </span>
    </span>
  );
}
