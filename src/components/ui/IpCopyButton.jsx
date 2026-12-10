import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import Tooltip from './Tooltip.jsx';

const COPIED_RECOVERY_MS = 1600;

/** Shared one-click IP copy affordance used in Capture and Inventory. */
export default function IpCopyButton({ ip, emptyFallback = null, onCopied = null }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  if (!ip) return emptyFallback;

  async function copy() {
    if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') {
      return;
    }
    try {
      await navigator.clipboard.writeText(ip);
    } catch {
      // Clipboard access failed or was denied: leave the IP visible without false confirmation.
      return;
    }
    if (!mounted.current) return;
    setCopied(true);
    onCopied?.(ip);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (mounted.current) setCopied(false);
    }, COPIED_RECOVERY_MS);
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
