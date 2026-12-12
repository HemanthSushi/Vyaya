import { Delete } from "lucide-react";

const KEYPAD_KEYS = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  ".",
  "0",
  "backspace",
] as const;

export type KeypadKey = (typeof KEYPAD_KEYS)[number];

export function applyKeypadInput(current: string, key: KeypadKey): string {
  if (key === "backspace") {
    if (current.length <= 1) return "0";
    const next = current.slice(0, -1);
    return next === "" ? "0" : next;
  }

  if (key === ".") {
    if (current.includes(".")) return current;
    return `${current}.`;
  }

  // Digit key ("0"-"9")
  if (current === "0") {
    return key === "0" ? "0" : key;
  }

  const next = `${current}${key}`;
  // Limit to 9 integer digits and 2 decimal places
  if (!/^\d{1,9}(\.\d{0,2})?$/.test(next)) {
    return current;
  }
  return next;
}

interface NumericKeypadProps {
  onKeyPress: (key: KeypadKey) => void;
}

export function NumericKeypad({ onKeyPress }: NumericKeypadProps) {
  return (
    <div
      role="group"
      aria-label="Amount keypad"
      className="grid grid-cols-3 gap-2 select-none"
    >
      {KEYPAD_KEYS.map((key) => {
        const isBackspace = key === "backspace";
        return (
          <button
            key={key}
            type="button"
            onClick={() => onKeyPress(key)}
            aria-label={isBackspace ? "Backspace" : key === "." ? "Decimal point" : key}
            className="flex h-13 touch-manipulation items-center justify-center rounded-2xl bg-[#F5F5F7] text-xl font-semibold text-neutral-950 transition active:scale-95 active:bg-neutral-200"
          >
            {isBackspace ? <Delete className="h-5 w-5" /> : key}
          </button>
        );
      })}
    </div>
  );
}
