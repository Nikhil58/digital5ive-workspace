import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Bell, CalendarClock, MessageSquare, X } from 'lucide-react';

// items: [{ key, type: 'chat' | 'task', title, text, tone?, onClick }]
export default function NotificationBell({ items, onDismiss, onClearAll }) {
  const [open, setOpen] = useState(false);
  const [perm, setPerm] = useState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const enable = async () => {
    try { setPerm(await Notification.requestPermission()); } catch { /* ignore */ }
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${items.length ? `, ${items.length} new` : ''}`}
        aria-expanded={open}
        className="relative p-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 transition-colors"
      >
        <Bell className="w-4 h-4" />
        {items.length > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
            {items.length > 9 ? '9+' : items.length}
          </span>
        )}
      </button>

      {open && (
        <div role="dialog" aria-label="Notifications"
          className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-zinc-900 border border-zinc-700 shadow-2xl z-50 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
            <h3 className="text-xs font-semibold text-white">Notifications</h3>
            {items.length > 0 && (
              <button onClick={onClearAll} className="text-[11px] text-indigo-300 hover:text-indigo-200">Mark all read</button>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto divide-y divide-zinc-800/70">
            {items.length === 0 && (
              <p className="px-4 py-8 text-center text-xs text-zinc-500">You're all caught up 🎉</p>
            )}
            {items.map((it) => (
              <div key={it.key} className="flex items-start gap-2.5 px-4 py-3 hover:bg-zinc-800/50">
                <button onClick={() => { it.onClick?.(); setOpen(false); }} className="flex items-start gap-2.5 flex-1 min-w-0 text-left">
                  <span className={`mt-0.5 shrink-0 ${it.type === 'chat' ? 'text-indigo-400' : it.tone === 'overdue' ? 'text-rose-400' : 'text-amber-300'}`}>
                    {it.type === 'chat' ? <MessageSquare className="w-4 h-4" /> : it.tone === 'overdue' ? <AlertCircle className="w-4 h-4" /> : <CalendarClock className="w-4 h-4" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-white truncate">{it.title}</span>
                    <span className="block text-[11px] text-zinc-400 truncate">{it.text}</span>
                  </span>
                </button>
                {it.type === 'task' && (
                  <button onClick={() => onDismiss(it)} aria-label="Dismiss" className="text-zinc-500 hover:text-zinc-300"><X className="w-3.5 h-3.5" /></button>
                )}
              </div>
            ))}
          </div>
          {perm === 'default' && (
            <button onClick={enable} className="w-full px-4 py-2.5 text-[11px] text-indigo-300 hover:bg-zinc-800 border-t border-zinc-800 text-left">
              Turn on desktop alerts for new messages
            </button>
          )}
          {perm === 'denied' && (
            <p className="px-4 py-2.5 text-[11px] text-zinc-500 border-t border-zinc-800">Desktop alerts are blocked in your browser settings.</p>
          )}
        </div>
      )}
    </div>
  );
}
