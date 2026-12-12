import { Delete } from "lucide-react";

const KEYPAD_KEYS = [
  "7",
  "8",
  "9",
  "4",
  "5",
  "6",
  "1",
  "2",
  "3",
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

  if (current === "0") {
    return key === "0" ? "0" : key;
  }

  const next = `${current}${key}`;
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
      className="grid grid-cols-3 bg-[#FAFAFB] px-3 pt-2 pb-safe select-none dark:bg-zinc-900"
    >
      {KEYPAD_KEYS.map((key) => {
        const isBackspace = key === "backspace";
        return (
          <button
            key={key}
            type="button"
            onClick={() => onKeyPress(key)}
            aria-label={
              isBackspace ? "Backspace" : key === "." ? "Decimal point" : key
            }
            className="flex h-14 touch-manipulation items-center justify-center rounded-2xl text-[24px] font-normal text-neutral-600 transition active:scale-95 active:bg-neutral-200/60 dark:text-zinc-200 dark:active:bg-zinc-800"
          >
            {isBackspace ? (
              <Delete
                className="h-5 w-5 text-neutral-500 dark:text-zinc-400"
                strokeWidth={1.6}
              />
            ) : (
              key
            )}
          </button>
        );
      })}
    </div>
  );
}
