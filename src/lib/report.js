import { getTodayISO, getMonthISO } from './dates.js';

// Compute monthly report stats. Pure so it can be unit tested.
export function computeMonthlyStats({ tasks, sessionLogs, reportMonth, currentSessionMinutes = 0, today = getTodayISO() }) {
  const monthTasks = tasks.filter(
    (t) =>
      (t.scheduledDate && t.scheduledDate.startsWith(reportMonth)) ||
      (t.deadline && t.deadline.startsWith(reportMonth)) ||
      (t.completedAt && t.completedAt.startsWith(reportMonth))
  );
  const completed = monthTasks.filter((t) => t.status === 'done');
  const inProcess = monthTasks.filter((t) => t.status === 'in-progress' || t.status === 'review');
  const overdueCount = monthTasks.filter((t) => t.status !== 'done' && t.deadline && t.deadline < today).length;
  const monthSessions = sessionLogs.filter((s) => s.date && s.date.startsWith(reportMonth));
  // The live session only counts toward the month it is happening in.
  const liveMinutes = reportMonth === today.slice(0, 7) ? currentSessionMinutes : 0;
  const totalMinutes = monthSessions.reduce((a, s) => a + (s.durationMinutes || 0), 0) + liveMinutes;
  return {
    monthTasks,
    completed,
    inProcess,
    overdueCount,
    monthSessions,
    totalHours: (totalMinutes / 60).toFixed(1),
    completionRate: monthTasks.length ? Math.round((completed.length / monthTasks.length) * 100) : 0
  };
}

export { getMonthISO };
