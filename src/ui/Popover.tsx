import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

type Anchor = HTMLElement | DOMRect | { x: number; y: number };

function rectOf(a: Anchor): DOMRect {
  if (a instanceof HTMLElement) return a.getBoundingClientRect();
  if (a instanceof DOMRect) return a;
  return new DOMRect(a.x, a.y, 0, 0);
}

export function Popover({
  anchor,
  onClose,
  children,
  placement = "bottom-start",
  className,
  width,
}: {
  anchor: Anchor;
  onClose: () => void;
  children: ReactNode;
  placement?: "bottom-start" | "bottom-end" | "right-start";
  className?: string;
  width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);

  useLayoutEffect(() => {
    const r = rectOf(anchor);
    const el = ref.current!;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = placement === "bottom-end" ? r.right - w : placement === "right-start" ? r.right + 4 : r.left;
    let top = placement === "right-start" ? r.top : r.bottom + 4;
    left = Math.max(8, Math.min(left, vw - w - 8));
    let maxHeight = vh - top - 12;
    if (h > maxHeight && r.top > vh - r.bottom) {
      // Pas la place en dessous : on ouvre au-dessus
      maxHeight = r.top - 12;
      top = Math.max(8, r.top - Math.min(h, maxHeight) - 4);
    }
    setPos({ left, top, maxHeight: Math.max(160, maxHeight) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t)) return;
      // Ne pas fermer si on clique dans un popover enfant (portail)
      if ((t as HTMLElement).closest?.(".popover")) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const t = setTimeout(() => document.addEventListener("pointerdown", onDown), 0);
    document.addEventListener("keydown", onKey, true);
    return () => {
      clearTimeout(t);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      className={"popover " + (className ?? "")}
      style={{
        left: pos?.left ?? -9999,
        top: pos?.top ?? -9999,
        maxHeight: pos?.maxHeight,
        width,
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body
  );
}

export interface MenuItem {
  label?: string;
  icon?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  checked?: boolean;
  divider?: boolean;
  hint?: string;
  disabled?: boolean;
  header?: string;
}

export function MenuList({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  return (
    <div className="menu">
      {items.map((it, i) =>
        it.divider ? (
          <div key={i} className="menu-divider" />
        ) : it.header ? (
          <div key={i} className="menu-header">
            {it.header}
          </div>
        ) : (
          <button
            key={i}
            className={"menu-item" + (it.danger ? " danger" : "")}
            disabled={it.disabled}
            onClick={() => {
              onClose();
              it.onClick?.();
            }}
          >
            <span className="menu-icon">{it.icon}</span>
            <span className="menu-label">{it.label}</span>
            {it.hint && <span className="menu-hint">{it.hint}</span>}
            {it.checked && <Icon name="check" size={14} />}
          </button>
        )
      )}
    </div>
  );
}

export function Menu({ anchor, items, onClose, placement }: { anchor: Anchor; items: MenuItem[]; onClose: () => void; placement?: "bottom-start" | "bottom-end" | "right-start" }) {
  return (
    <Popover anchor={anchor} onClose={onClose} placement={placement}>
      <MenuList items={items} onClose={onClose} />
    </Popover>
  );
}

export function Modal({
  onClose,
  children,
  className,
  wide,
}: {
  onClose: () => void;
  children: ReactNode;
  className?: string;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".popover")) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"modal " + (wide ? "wide " : "") + (className ?? "")} role="dialog">
        {children}
      </div>
    </div>,
    document.body
  );
}

/** Demande de confirmation simple */
export function confirmAction(message: string) {
  return window.confirm(message);
}
