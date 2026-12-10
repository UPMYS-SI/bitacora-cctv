import { useId } from 'react';

/** Lightweight accessible tooltip for icon-only actions (hover + keyboard focus). */
export default function Tooltip({ content, side = 'top', disabled = false, className = '', children }) {
  const id = useId();
  const active = Boolean(content) && !disabled;
  return (
    <span className={`ui-tooltip-wrap ${className}`.trim()} aria-describedby={active ? id : undefined}>
      {children}
      {active && (
        <span id={id} role="tooltip" data-side={side} className="ui-tooltip-bubble">
          {content}
        </span>
      )}
    </span>
  );
}
