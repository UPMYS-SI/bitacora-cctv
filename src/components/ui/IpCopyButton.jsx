import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import Tooltip from './Tooltip.jsx';

const COPIED_RECOVERY_MS = 1600;

/** Shared one-click IP copy affordance used in Capture and Inventory. */
export default function IpCopyButton({ ip, emptyFallback = null, onCopied = null }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  if (!ip) return emptyFallback;

  async function copy() {
    try {
      await navigator.clipboard?.writeText(ip);
    } catch {
      // Clipboard access is optional: the IP remains visible for manual copying.
    }
    setCopied(true);
    onCopied?.(ip);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_RECOVERY_MS);
  }

  return (
    <Tooltip content={copied ? 'IP copiada al portapapeles' : `Copiar IP ${ip}`}>
      <button
        type="button"
        className={`ip-chip-btn${copied ? ' ip-chip-copied' : ''}`}
        aria-label={`Copiar IP ${ip}`}
        onClick={copy}
      >
        {copied
          ? <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
          : <Copy className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />}
        <span>{copied ? 'Copiada' : ip}</span>
      </button>
    </Tooltip>
  );
}
