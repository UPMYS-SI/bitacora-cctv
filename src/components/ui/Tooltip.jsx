import { useId } from 'react';

/** Lightweight accessible tooltip for icon-only actions (hover + keyboard focus). */
export default function Tooltip({ content, side = 'top', disabled = false, className = '', children }) {
  const id = useId();
  if (!content || disabled) return children;
  return (
    <span className={`ui-tooltip-wrap ${className}`.trim()} aria-describedby={id}>
      {children}
      <span id={id} role="tooltip" data-side={side} className="ui-tooltip-bubble">
        {content}
      </span>
    </span>
  );
}
