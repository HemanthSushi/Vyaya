import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type MotionValue,
} from "framer-motion";

export interface FloatingDockItem {
  id: string;
  title: string;
  icon: ReactNode;
  active?: boolean;
  onClick: () => void;
}

interface FloatingDockProps {
  items: FloatingDockItem[];
  className?: string;
}

function DockIconContainer({
  mouseX,
  item,
  showClickedLabel,
  onTriggerClick,
}: {
  mouseX: MotionValue<number>;
  item: FloatingDockItem;
  showClickedLabel: boolean;
  onTriggerClick: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState(false);

  const distance = useTransform(mouseX, (val) => {
    const bounds = ref.current?.getBoundingClientRect() ?? { x: 0, width: 0 };
    return val - bounds.x - bounds.width / 2;
  });

  const widthTransform = useTransform(distance, [-120, 0, 120], [42, 58, 42]);
  const heightTransform = useTransform(distance, [-120, 0, 120], [42, 58, 42]);
  const iconScaleTransform = useTransform(distance, [-120, 0, 120], [1, 1.22, 1]);

  const width = useSpring(widthTransform, {
    mass: 0.1,
    stiffness: 170,
    damping: 14,
  });
  const height = useSpring(heightTransform, {
    mass: 0.1,
    stiffness: 170,
    damping: 14,
  });
  const iconScale = useSpring(iconScaleTransform, {
    mass: 0.1,
    stiffness: 170,
    damping: 14,
  });

  const isLabelVisible = hovered || showClickedLabel;

  return (
    <motion.button
      ref={ref}
      type="button"
      onClick={() => {
        onTriggerClick();
        item.onClick();
      }}
      aria-label={item.title}
      aria-current={item.active ? "page" : undefined}
      style={{ width, height }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      whileTap={{ scale: 0.9 }}
      className={`relative flex items-center justify-center rounded-2xl bg-transparent transition-colors ${
        item.active
          ? "text-[#18181B] dark:text-zinc-50"
          : "text-neutral-400 hover:text-neutral-700 dark:text-zinc-500 dark:hover:text-zinc-300"
      }`}
    >
      <AnimatePresence>
        {isLabelVisible && (
          <motion.span
            initial={{ opacity: 0, y: 8, x: "-50%" }}
            animate={{ opacity: 1, y: 0, x: "-50%" }}
            exit={{ opacity: 0, y: 4, x: "-50%" }}
            transition={{ duration: 0.18 }}
            className="pointer-events-none absolute -top-8 left-1/2 w-max rounded-lg border border-neutral-200 bg-white px-2 py-0.5 text-[11px] font-medium text-neutral-800 shadow-xs dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          >
            {item.title}
          </motion.span>
        )}
      </AnimatePresence>

      <motion.div
        style={{ scale: iconScale }}
        className="flex items-center justify-center"
      >
        {item.icon}
      </motion.div>
    </motion.button>
  );
}

export function FloatingDock({ items, className = "" }: FloatingDockProps) {
  const mouseX = useMotionValue(Infinity);
  const [clickedLabelId, setClickedLabelId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleItemClick = (id: string) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setClickedLabelId(id);
    timerRef.current = window.setTimeout(() => {
      setClickedLabelId(null);
      timerRef.current = null;
    }, 3500);
  };

  return (
    <motion.div
      onMouseMove={(e) => mouseX.set(e.pageX)}
      onMouseLeave={() => mouseX.set(Infinity)}
      className={`mx-auto flex h-14 items-center gap-3 rounded-2xl border border-transparent bg-white/95 px-3 shadow-lg shadow-black/[0.06] backdrop-blur-md dark:bg-[#09090B]/95 dark:shadow-black/40 ${className}`}
    >
      {items.map((item) => (
        <DockIconContainer
          key={item.id}
          mouseX={mouseX}
          item={item}
          showClickedLabel={clickedLabelId === item.id}
          onTriggerClick={() => handleItemClick(item.id)}
        />
      ))}
    </motion.div>
  );
}
