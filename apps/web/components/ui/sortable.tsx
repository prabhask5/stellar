"use client";

import {
  type Active,
  closestCenter,
  DndContext,
  type DragEndEvent,
  type Modifier,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS as Css } from "@dnd-kit/utilities";
import { notifyManager } from "@tanstack/react-query";
import {
  createContext,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { play } from "@/lib/client/motion";

/**
 * What is carried stays within what it is one of. Pulled out of a list that scrolls it would make that
 * longer, and the list would run after it without an end.
 */
const within: Modifier = ({ transform, draggingNodeRect: row, containerNodeRect: all }) =>
  row && all
    ? {
        ...transform,
        x: Math.min(Math.max(transform.x, all.left - row.left), all.right - row.right),
        y: Math.min(Math.max(transform.y, all.top - row.top), all.bottom - row.bottom),
      }
    : transform;
const MODIFIERS = [within];

export interface SortableProps {
  ids: string[];
  /** Called with the moved id and its new neighbours (null at either end). */
  onMove: (id: string, beforeId: string | null, afterId: string | null) => void;
  layout?: "grid" | "list";
  children: ReactNode;
}

const carries = (on: boolean) => void document.documentElement.toggleAttribute("data-carries", on);

/**
 * Reordering with mouse (drag), touch (long-press, then drag) and keyboard
 * (focus the handle, Space, arrows, Space).
 */
export function Sortable({ ids, onMove, layout = "list", children }: SortableProps) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 260, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // While a row is carried, Escape is for putting it back.
  // (A list that goes while one is carried says nothing of it.)
  useEffect(() => () => carries(false), []);
  /** Where what is carried was let go. */
  const landing = useRef<{ id: string; at: DOMRect } | undefined>(undefined);
  const down = () => void setTimeout(() => carries(false));
  const release = ({ active }: { active: Active }) => {
    down();
    const row = document.querySelector(`[data-sortable="${CSS.escape(String(active.id))}"]`);
    if (row) landing.current = { id: String(active.id), at: row.getBoundingClientRect() };
  };
  const onDragEnd = (event: DragEndEvent) => {
    release(event);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const next = arrayMove(ids, from, to);
    // The rows stand in their new order with the very picture that takes the carrying off them. One
    // picture later they would jump back, and slide to where they had been already.
    notifyManager.setScheduler((tell) => tell());
    try {
      onMove(String(active.id), next[to - 1] ?? null, next[to + 1] ?? null);
    } finally {
      notifyManager.setScheduler((tell) => setTimeout(tell, 0));
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={MODIFIERS}
      onDragStart={() => carries(true)}
      onDragCancel={release}
      onDragEnd={onDragEnd}
    >
      <SortableContext
        items={ids}
        strategy={layout === "grid" ? rectSortingStrategy : verticalListSortingStrategy}
      >
        <Landing value={landing}>{children}</Landing>
      </SortableContext>
    </DndContext>
  );
}

const Landing = createContext<RefObject<{ id: string; at: DOMRect } | undefined>>({
  current: undefined,
});

export interface SortableRenderProps {
  /** Spread on the element that starts a drag (the 6-dot handle, or the whole card on touch). */
  handle: HTMLAttributes<HTMLElement>;
  dragging: boolean;
}

export function SortableItem({
  id,
  children,
  className,
}: {
  id: string;
  children: (props: SortableRenderProps) => ReactNode;
  className?: string;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    // The rows are in their places when it is let go, and it goes to its own by itself.
    animateLayoutChanges: () => false,
  });
  const row = useRef<HTMLDivElement>(null);
  const hold = useCallback(
    (el: HTMLDivElement | null) => {
      row.current = el;
      setNodeRef(el);
    },
    [setNodeRef],
  );
  const landing = useContext(Landing);
  useLayoutEffect(() => {
    const from = landing.current;
    if (isDragging || from?.id !== id || !row.current) return;
    landing.current = undefined;
    const to = row.current.getBoundingClientRect();
    play(
      row.current,
      [
        { transform: `translate(${from.at.left - to.left}px, ${from.at.top - to.top}px)` },
        { transform: "none" },
      ],
      { duration: 260 },
    );
  });
  const style: CSSProperties = {
    // Rows of other heights make room for it, and it keeps its own.
    transform: Css.Translate.toString(transform),
    transition,
    zIndex: isDragging ? 20 : undefined,
    position: "relative",
  };
  return (
    <div ref={hold} data-sortable={id} style={style} className={className}>
      {children({
        handle: { ...attributes, ...listeners } as HTMLAttributes<HTMLElement>,
        dragging: isDragging,
      })}
    </div>
  );
}
