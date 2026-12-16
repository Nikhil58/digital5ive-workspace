import { describe, it, expect } from 'vitest';
import { analyzeTextForTypos } from './typos.js';
import { getDeadlineBadge } from './deadline.js';
import { diffDays, toLocalISO } from './dates.js';
import { computeMonthlyStats } from './report.js';

describe('typos', () => {
  it('fixes known typos and keeps punctuation/case', () => {
    const r = analyzeTextForTypos('Teh proejct, wich i dont like.');
    expect(r.correctedText).toBe("The project, which I don't like.");
    expect(r.typos).toHaveLength(5);
  });
  it('does not corrupt URLs, acronyms or repeated letters', () => {
    const s = 'Visit www.example.com AAA zzz IM';
    expect(analyzeTextForTypos(s).correctedText).toBe(s);
  });
  it('keeps whitespace and handles empty input', () => {
    expect(analyzeTextForTypos('a  b').correctedText).toBe('a  b');
    expect(analyzeTextForTypos('').correctedText).toBe('');
    expect(analyzeTextForTypos(undefined).typos).toEqual([]);
  });
});

describe('dates & deadlines', () => {
  it('formats local dates, not UTC', () => {
    expect(toLocalISO(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
  it('diffDays is DST safe', () => {
    expect(diffDays('2026-03-07', '2026-03-09')).toBe(2);
    expect(diffDays('2026-11-01', '2026-10-31')).toBe(-1);
  });
  it('classifies deadlines', () => {
    const today = '2026-06-10';
    expect(getDeadlineBadge('2026-06-08', 'todo', today).label).toMatch(/Overdue \(2d\)/);
    expect(getDeadlineBadge('2026-06-10', 'todo', today).label).toMatch(/Due Today/);
    expect(getDeadlineBadge('2026-06-12', 'todo', today).label).toMatch(/Due in 2d/);
    expect(getDeadlineBadge('2026-06-01', 'done', today).label).toBe('Due 2026-06-01');
    expect(getDeadlineBadge('', 'todo', today).label).toBe('No Deadline');
  });
});

describe('monthly report', () => {
  const tasks = [
    { id: 1, status: 'done', scheduledDate: '2026-06-02', deadline: '2026-06-05', completedAt: '2026-06-04' },
    { id: 2, status: 'in-progress', scheduledDate: '2026-06-03', deadline: '2026-06-08', completedAt: null },
    { id: 3, status: 'todo', scheduledDate: '2026-05-03', deadline: '2026-05-08', completedAt: null }
  ];
  const sessionLogs = [{ date: '2026-06-02', durationMinutes: 120 }, { date: '2026-05-02', durationMinutes: 60 }];
  it('counts only the selected month and the live session only in the current month', () => {
    const june = computeMonthlyStats({ tasks, sessionLogs, reportMonth: '2026-06', currentSessionMinutes: 30, today: '2026-06-10' });
    expect(june.monthTasks).toHaveLength(2);
    expect(june.completionRate).toBe(50);
    expect(june.overdueCount).toBe(1);
    expect(june.totalHours).toBe('2.5');
    const may = computeMonthlyStats({ tasks, sessionLogs, reportMonth: '2026-05', currentSessionMinutes: 30, today: '2026-06-10' });
    expect(may.totalHours).toBe('1.0');
  });
  it('handles an empty month', () => {
    const r = computeMonthlyStats({ tasks: [], sessionLogs: [], reportMonth: '2026-06', today: '2026-06-10' });
    expect(r.completionRate).toBe(0);
  });
});
