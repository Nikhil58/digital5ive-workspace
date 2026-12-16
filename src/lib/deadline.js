import { getTodayISO, diffDays } from './dates.js';

export function getDeadlineBadge(deadlineISO, status, todayISO = getTodayISO()) {
  if (!deadlineISO) {
    return { label: 'No Deadline', classes: 'bg-zinc-800/80 text-zinc-400 border-zinc-700' };
  }
  if (status === 'done') {
    return { label: `Due ${deadlineISO}`, classes: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25' };
  }
  const d = diffDays(todayISO, deadlineISO);
  if (d < 0) {
    return {
      label: `Overdue (${Math.abs(d)}d) • ${deadlineISO}`,
      classes: 'bg-rose-500/15 text-rose-400 border-rose-500/40 font-semibold',
      isUrgent: true
    };
  }
  if (d === 0) {
    return {
      label: `Due Today • ${deadlineISO}`,
      classes: 'bg-amber-500/15 text-amber-300 border-amber-500/40 font-semibold',
      isUrgent: true
    };
  }
  if (d <= 2) {
    return { label: `Due in ${d}d • ${deadlineISO}`, classes: 'bg-sky-500/15 text-sky-300 border-sky-500/30' };
  }
  return { label: `Due ${deadlineISO}`, classes: 'bg-zinc-800/90 text-zinc-300 border-zinc-700' };
}
