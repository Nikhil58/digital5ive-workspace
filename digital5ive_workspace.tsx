import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  LayoutGrid, FileText, Clock, Sparkles, CheckCircle2, Plus, Search, Calendar, AlertCircle,
  LogOut, Wand2, X, Menu, Edit3, Trash2, Copy, Columns, Table, BarChart3, HelpCircle,
  GripVertical, ChevronLeft, ChevronRight, Shield, FolderKanban, CheckSquare, Layers,
  LogIn, UserPlus, Check, Eye, EyeOff, Lock, Mail, Users, Loader2, CloudOff, MessageSquare
} from 'lucide-react';
import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth, onAuthStateChanged, getRedirectResult, GoogleAuthProvider, signInWithPopup,
  signInWithRedirect, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, sendEmailVerification, updateProfile, signOut
} from 'firebase/auth';
import { getFirestore, doc, setDoc, onSnapshot, collection, getDocs } from 'firebase/firestore';
import { getTodayISO, getOffsetDateISO, getMonthISO } from './src/lib/dates.js';
import { analyzeTextForTypos } from './src/lib/typos.js';
import { getDeadlineBadge } from './src/lib/deadline.js';
import { computeMonthlyStats } from './src/lib/report.js';
import { callAI } from './src/lib/ai.js';
import Messages, { usePublishDirectory, useChat, useAdminDirectoryBackfill } from './src/Messages.jsx';
import NotificationBell from './src/NotificationBell.jsx';

// ==========================================
// FIREBASE CONFIG (public client config - security comes from firestore.rules)
// ==========================================
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDsy4Look2Q_PVulqXMsJnFeA0WzDo6fkw',
  authDomain: 'digital5ive-projectmanagement.firebaseapp.com',
  databaseURL: 'https://digital5ive-projectmanagement-default-rtdb.firebaseio.com',
  projectId: 'digital5ive-projectmanagement',
  storageBucket: 'digital5ive-projectmanagement.firebasestorage.app',
  messagingSenderId: '699475855132',
  appId: '1:699475855132:web:e8c8d67cd043e4251adcd9',
  measurementId: 'G-21C8Z246GX'
};

// The admin badge/panel needs this email AND a verified address. Firestore rules enforce the same.
const ADMIN_EMAIL = 'pillinikhil5@gmail.com';
const MAX_SESSION_LOGS = 500;

let app = null;
let auth = null;
let db = null;
try {
  app = getApps().length === 0 ? initializeApp(FIREBASE_CONFIG) : getApps()[0];
  auth = getAuth(app);
  db = getFirestore(app);
} catch (e) {
  console.error('Firebase initialization error:', e);
}

function getGoogleAuthErrorMessage(error) {
  switch (error?.code) {
    case 'auth/unauthorized-domain':
      return 'This website domain is not authorized for Firebase sign-in. Add the current domain in Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in is disabled for this Firebase project. Enable the Google provider in Firebase Console → Authentication → Sign-in method.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
    case 'auth/network-request-failed':
      return 'Could not reach Firebase. Check your internet connection and try again.';
    case 'auth/web-storage-unsupported':
      return 'Sign-in requires browser storage. Enable cookies and site data, then try again.';
    default:
      return `Google sign-in failed (${error?.code || 'unknown error'}). Check the Firebase Authentication provider and authorized domains, then try again.`;
  }
}

function getEmailAuthErrorMessage(error) {
  switch (error?.code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/invalid-email':
      return 'That email address is not valid.';
    case 'auth/weak-password':
      return 'Password is too weak. Use at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes or reset your password.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact your administrator.';
    case 'auth/network-request-failed':
      return 'Could not reach Firebase. Check your internet connection and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/password sign-in is disabled. Enable it in Firebase Console → Authentication → Sign-in method.';
    default:
      return `Authentication failed (${error?.code || 'unknown error'}). Please try again.`;
  }
}

const makeId = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const serializeData = (w, t, d, s) => JSON.stringify([w, t, d, s]);
const safeParse = (value, fallback) => {
  if (value == null) return fallback;
  if (typeof value !== 'string') return Array.isArray(value) ? value : fallback;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
};
const emailToName = (email) =>
  (email || '').split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
const formatClock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// ==========================================
// MINIMALIST HOVER TOOLTIP (?) - FIXED POSITION
// ==========================================
function InfoTooltip({ text, position = 'bottom' }) {
  const [coords, setCoords] = useState(null);
  const iconRef = useRef(null);

  const show = () => {
    if (!iconRef.current) return;
    const rect = iconRef.current.getBoundingClientRect();
    const tooltipWidth = 224;
    const clampedLeft = Math.max(12, Math.min(rect.left + rect.width / 2 - tooltipWidth / 2, window.innerWidth - tooltipWidth - 12));
    const top = position === 'top' ? Math.max(12, rect.top - 8) : rect.bottom + 8;
    setCoords({ left: clampedLeft, top, isTop: position === 'top' });
  };

  return (
    <span
      ref={iconRef}
      onMouseEnter={show}
      onMouseLeave={() => setCoords(null)}
      onFocus={show}
      onBlur={() => setCoords(null)}
      tabIndex={0}
      role="note"
      aria-label={text}
      className="relative inline-flex items-center ml-1.5 align-middle shrink-0 outline-none"
    >
      <HelpCircle className="w-3.5 h-3.5 text-zinc-500 hover:text-zinc-300 cursor-help transition-colors shrink-0" />
      {coords && (
        <span
          style={{ position: 'fixed', left: `${coords.left}px`, top: `${coords.top}px`, transform: coords.isTop ? 'translateY(-100%)' : 'none' }}
          className="pointer-events-none z-[9999] w-56 p-2.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px] font-normal text-zinc-200 shadow-2xl leading-relaxed text-left"
        >
          {text}
        </span>
      )}
    </span>
  );
}

// ==========================================
// DEFAULT STARTER DATA (NEW ACCOUNTS ONLY)
// ==========================================
const DEFAULT_WORKSPACES = [
  { id: 'ws-core', name: 'Core Operations', color: 'bg-indigo-500' },
  { id: 'ws-client', name: 'Client Deliverables', color: 'bg-emerald-500' },
  { id: 'ws-product', name: 'Product & Engineering', color: 'bg-amber-500' }
];

const DEFAULT_TASKS = [
  {
    id: 'd5-1', workspaceId: 'ws-product', title: 'Client Portal Architecture & API Integration',
    description: 'Finalize REST endpoints, authentication middleware, and production deployment pipeline.',
    status: 'in-progress', priority: 'High', tag: 'Engineering',
    scheduledDate: getTodayISO(), deadline: getOffsetDateISO(2), completedAt: null,
    subtasks: [
      { id: 's-1', text: 'Configure production environment variables', done: true },
      { id: 's-2', text: 'Verify rate limiting and security headers', done: true },
      { id: 's-3', text: 'Deploy staging build for QA sign-off', done: false }
    ]
  },
  {
    id: 'd5-2', workspaceId: 'ws-client', title: 'Q4 UI/UX Design System Audit',
    description: 'Standardize component tokens, spacing scales, and dark theme contrast ratios.',
    status: 'todo', priority: 'Medium', tag: 'Design',
    scheduledDate: getOffsetDateISO(1), deadline: getTodayISO(), completedAt: null,
    subtasks: [
      { id: 's-4', text: 'Audit form controls and modal dialogs', done: false },
      { id: 's-5', text: 'Export final Figma tokens', done: false }
    ]
  },
  {
    id: 'd5-3', workspaceId: 'ws-core', title: 'Production Database Backup & Security Review',
    description: 'Automated snapshot verification and role-based access control audit.',
    status: 'done', priority: 'Urgent', tag: 'DevOps',
    scheduledDate: getOffsetDateISO(-3), deadline: getOffsetDateISO(-1), completedAt: getOffsetDateISO(-1),
    subtasks: [
      { id: 's-6', text: 'Verify point-in-time recovery configuration', done: true },
      { id: 's-7', text: 'Document compliance checklist', done: true }
    ]
  },
  {
    id: 'd5-4', workspaceId: 'ws-core', title: 'Monthly Stakeholder Performance Deck',
    description: 'Compile sprint velocity metrics, key deliverables completed, and next month roadmap.',
    status: 'review', priority: 'High', tag: 'Operations',
    scheduledDate: getTodayISO(), deadline: getOffsetDateISO(-1), completedAt: null,
    subtasks: [
      { id: 's-8', text: 'Aggregate deliverables across workspaces', done: true },
      { id: 's-9', text: 'Final executive review', done: false }
    ]
  }
];

const DEFAULT_NOTES = [
  { id: 'n-1', workspaceId: 'ws-core', type: 'h1', content: 'Executive Operations & Sprint Notes' },
  { id: 'n-2', workspaceId: 'ws-core', type: 'p', content: 'Core deployment milestones and weekly operational priorities are tracked here. All changes sync automatically to your account in Firebase.' },
  { id: 'n-3', workspaceId: 'ws-core', type: 'todo', content: 'Approve monthly engineering resource allocation', checked: true },
  { id: 'n-4', workspaceId: 'ws-core', type: 'todo', content: 'Finalize client onboarding schedule for next week', checked: false }
];

const WORKSPACE_COLORS = ['bg-indigo-500', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500', 'bg-sky-500', 'bg-purple-500'];

// ==========================================
// MAIN APPLICATION COMPONENT
// ==========================================
export default function App() {
  // ---- Auth ----
  const [fbUser, setFbUser] = useState(null);
  const [authReady, setAuthReady] = useState(!auth);
  const [profileTick, setProfileTick] = useState(0);
  const [authMode, setAuthMode] = useState('signin');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginName, setLoginName] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginNotice, setLoginNotice] = useState('');

  // ---- Cloud sync ----
  const [hydrated, setHydrated] = useState(false);
  const [syncState, setSyncState] = useState('loading'); // loading | synced | saving | error
  const [syncError, setSyncError] = useState('');
  const lastSavedRef = useRef('');

  // ---- Session timing ----
  const [currentLoginStartMs, setCurrentLoginStartMs] = useState(null);
  const [currentSessionMinutes, setCurrentSessionMinutes] = useState(0);
  const [sessionLogs, setSessionLogs] = useState([]);

  // ---- Workspace data ----
  const [workspaces, setWorkspaces] = useState(DEFAULT_WORKSPACES);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState('ws-core');
  const [newWorkspaceModalOpen, setNewWorkspaceModalOpen] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [newWorkspaceColor, setNewWorkspaceColor] = useState('bg-indigo-500');
  const [tasks, setTasks] = useState(DEFAULT_TASKS);
  const [docBlocks, setDocBlocks] = useState(DEFAULT_NOTES);

  // ---- Layout / filters ----
  const [activeNav, setActiveNav] = useState('board');
  const [boardLayout, setBoardLayout] = useState('kanban');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterPriority, setFilterPriority] = useState('All');
  const [reportScope, setReportScope] = useState('all');
  const [draggedTaskId, setDraggedTaskId] = useState(null);
  const [dragOverColumn, setDragOverColumn] = useState(null);
  const [selectedDate, setSelectedDate] = useState(getTodayISO());
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [reportMonth, setReportMonth] = useState(() => getMonthISO());
  const [aiReportSummary, setAiReportSummary] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  // ---- Admin panel ----
  const [adminUsers, setAdminUsers] = useState([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState('');

  // ---- Task modal ----
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [draftStatus, setDraftStatus] = useState('todo');
  const [draftPriority, setDraftPriority] = useState('Medium');
  const [draftTag, setDraftTag] = useState('Engineering');
  const [draftWorkspaceId, setDraftWorkspaceId] = useState('ws-core');
  const [draftScheduledDate, setDraftScheduledDate] = useState(getTodayISO());
  const [draftDeadline, setDraftDeadline] = useState(getOffsetDateISO(2));
  const [draftSubtasks, setDraftSubtasks] = useState([]);
  const [newSubtaskText, setNewSubtaskText] = useState('');

  // ---- Toast ----
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const showToast = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);
  useEffect(() => () => clearTimeout(toastTimerRef.current), []);

  // The signed-in user is derived directly from Firebase Auth (single source of truth).
  const sessionUser = useMemo(() => {
    if (!fbUser?.email) return null;
    const email = fbUser.email.trim().toLowerCase();
    const name = (fbUser.displayName || '').trim() || emailToName(email);
    const avatar = name.split(' ').filter(Boolean).map((p) => p[0]).join('').toUpperCase().slice(0, 2) || 'D';
    const isAdmin = email === ADMIN_EMAIL && fbUser.emailVerified === true;
    return { uid: fbUser.uid, name, email, avatar, role: isAdmin ? 'Admin' : 'Member' };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fbUser, profileTick]);
  const isAdmin = sessionUser?.role === 'Admin';
  const uid = sessionUser?.uid;
  usePublishDirectory(db, sessionUser);
  useAdminDirectoryBackfill(db, sessionUser);
  const chat = useChat(db, sessionUser, activeNav === 'messages');
  const unreadChats = chat.unread.length;
  const [chatTarget, setChatTarget] = useState(null);
  const [dismissedAlerts, setDismissedAlerts] = useState([]);
  useEffect(() => {
    try { setDismissedAlerts(JSON.parse(localStorage.getItem(`d5-dismissed-${uid}`) || '[]')); } catch { setDismissedAlerts([]); }
  }, [uid]);
  const dismissAlerts = (keys) => {
    setDismissedAlerts((prev) => {
      const next = [...new Set([...prev, ...keys])].slice(-300);
      try { localStorage.setItem(`d5-dismissed-${uid}`, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };
  const taskAlerts = useMemo(() => tasks
    .filter((t) => t.status !== 'done' && t.deadline)
    .map((t) => ({ t, b: getDeadlineBadge(t.deadline, t.status) }))
    .filter(({ b }) => b.isUrgent || b.label.startsWith('Due in'))
    .map(({ t, b }) => ({
      key: `task-${t.id}-${t.deadline}`, type: 'task', taskId: t.id, workspaceId: t.workspaceId,
      tone: b.label.startsWith('Overdue') ? 'overdue' : 'soon', title: t.title, text: b.label
    }))
    .filter((a) => !dismissedAlerts.includes(a.key)), [tasks, dismissedAlerts]);
  const bellItems = [
    ...chat.unread.map((c) => ({
      key: `chat-${c.id}`, type: 'chat', title: c.title, text: c.text || 'New message',
      onClick: () => { setActiveNav('messages'); chat.setActiveId(c.id); }
    })),
    ...taskAlerts.map((a) => ({
      ...a,
      onClick: () => { if (a.workspaceId) setActiveWorkspaceId(a.workspaceId); setActiveNav('board'); }
    }))
  ];
  useEffect(() => {
    const base = 'Digital5ive Workspace';
    document.title = sessionUser && bellItems.length ? `(${bellItems.length}) ${base}` : base;
  }, [bellItems.length, sessionUser]);

  // ==========================================
  // 1. AUTH STATE LISTENER
  // ==========================================
  useEffect(() => {
    if (!auth) return undefined;
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setFbUser(u);
      setAuthReady(true);
    });
    getRedirectResult(auth).catch((err) => {
      console.error('Google sign-in redirect failed:', err);
      setLoginError(getGoogleAuthErrorMessage(err));
    });
    // Never leave users on the splash screen if Firebase is unreachable.
    const readyTimer = setTimeout(() => setAuthReady(true), 8000);
    return () => {
      clearTimeout(readyTimer);
      unsubscribe();
    };
  }, []);

  // Session start survives page reloads (per tab) so a refresh isn't logged as a new session.
  useEffect(() => {
    if (!uid) {
      setCurrentLoginStartMs(null);
      return;
    }
    const key = `d5-session-start-${uid}`;
    let start = Date.now();
    try {
      const saved = Number(sessionStorage.getItem(key));
      if (saved > 0 && saved <= Date.now()) start = saved;
      else sessionStorage.setItem(key, String(start));
    } catch {
      /* storage unavailable */
    }
    setCurrentLoginStartMs(start);
    setCurrentSessionMinutes(Math.max(0, Math.floor((Date.now() - start) / 60000)));
  }, [uid]);

  useEffect(() => {
    if (!uid || !currentLoginStartMs) return undefined;
    const tick = () => setCurrentSessionMinutes(Math.max(0, Math.floor((Date.now() - currentLoginStartMs) / 60000)));
    const interval = setInterval(tick, 15000);
    return () => clearInterval(interval);
  }, [uid, currentLoginStartMs]);

  const currentLoginFormatted = currentLoginStartMs ? formatClock(currentLoginStartMs) : '';

  // ==========================================
  // 2. FIRESTORE LOAD + REALTIME SYNC  (users/{uid}, protected by firestore.rules)
  // ==========================================
  useEffect(() => {
    if (!uid) {
      setHydrated(false);
      return undefined;
    }
    setHydrated(false);
    setSyncState('loading');
    setSyncError('');
    lastSavedRef.current = '';
    // Never show the previous account's data while the new one loads.
    setWorkspaces(DEFAULT_WORKSPACES);
    setActiveWorkspaceId('ws-core');
    setTasks(DEFAULT_TASKS);
    setDocBlocks(DEFAULT_NOTES);
    setSessionLogs([]);
    setAiReportSummary('');

    if (!db) {
      setSyncState('error');
      setSyncError('firestore-unavailable');
      setHydrated(true);
      return undefined;
    }

    let cancelled = false;
    const unsub = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (cancelled || snap.metadata.hasPendingWrites) return; // ignore our own optimistic echo
        if (snap.exists()) {
          const data = snap.data();
          const ws = safeParse(data.workspaces, DEFAULT_WORKSPACES);
          const ts = safeParse(data.tasks, DEFAULT_TASKS);
          const nb = safeParse(data.docBlocks, DEFAULT_NOTES);
          const sl = safeParse(data.sessionLogs, []);
          lastSavedRef.current = serializeData(ws, ts, nb, sl);
          setWorkspaces(ws.length ? ws : DEFAULT_WORKSPACES);
          setActiveWorkspaceId((cur) => (ws.some((w) => w.id === cur) ? cur : ws[0]?.id || 'ws-core'));
          setTasks(ts);
          setDocBlocks(nb);
          setSessionLogs(sl);
        }
        // New account: keep the starter data; the save effect will create the document.
        setSyncState('synced');
        setSyncError('');
        setHydrated(true);
      },
      (err) => {
        console.error('Firestore sync error:', err);
        if (cancelled) return;
        setSyncState('error');
        setSyncError(err?.code || 'unknown');
        setHydrated(true); // allow local use, but be honest that nothing is being saved
      }
    );
    return () => {
      cancelled = true;
      unsub();
    };
  }, [uid]);

  // Debounced save whenever data actually changes (skips remote echoes via lastSavedRef).
  useEffect(() => {
    if (!uid || !hydrated || !db) return undefined;
    const serialized = serializeData(workspaces, tasks, docBlocks, sessionLogs);
    if (serialized === lastSavedRef.current) return undefined;
    const timer = setTimeout(() => {
      setSyncState('saving');
      setDoc(
        doc(db, 'users', uid),
        {
          email: sessionUser.email,
          name: sessionUser.name,
          role: sessionUser.role,
          workspaces: JSON.stringify(workspaces),
          tasks: JSON.stringify(tasks),
          docBlocks: JSON.stringify(docBlocks),
          sessionLogs: JSON.stringify(sessionLogs),
          updatedAt: Date.now()
        },
        { merge: true }
      )
        .then(() => {
          lastSavedRef.current = serialized;
          setSyncState('synced');
          setSyncError('');
        })
        .catch((err) => {
          console.error('Firestore save error:', err);
          setSyncState('error');
          setSyncError(err?.code || 'unknown');
        });
    }, 600);
    return () => clearTimeout(timer);
  }, [uid, hydrated, workspaces, tasks, docBlocks, sessionLogs, sessionUser]);

  // ==========================================
  // 3. ADMIN: LOAD ALL MEMBERS (needs verified admin email + rules)
  // ==========================================
  const loadAdminUsers = useCallback(async () => {
    if (!db || !isAdmin) return;
    setAdminLoading(true);
    setAdminError('');
    try {
      const snap = await getDocs(collection(db, 'users'));
      const month = getMonthISO();
      const rows = snap.docs.map((d) => {
        const data = d.data();
        const ts = safeParse(data.tasks, []);
        const logs = safeParse(data.sessionLogs, []);
        const minutes = logs.filter((s) => s.date?.startsWith(month)).reduce((a, s) => a + (s.durationMinutes || 0), 0);
        return {
          uid: d.id,
          name: data.name || '—',
          email: data.email || '—',
          role: data.role || 'Member',
          total: ts.length,
          done: ts.filter((t) => t.status === 'done').length,
          overdue: ts.filter((t) => t.status !== 'done' && t.deadline && t.deadline < getTodayISO()).length,
          hours: (minutes / 60).toFixed(1),
          lastSeen: data.lastLogoutAt || (data.updatedAt ? new Date(data.updatedAt).toISOString() : '')
        };
      });
      rows.sort((a, b) => a.email.localeCompare(b.email));
      setAdminUsers(rows);
    } catch (err) {
      setAdminError(err?.code === 'permission-denied'
        ? 'Permission denied. Publish firestore.rules and make sure the admin email is verified.'
        : `Could not load members (${err?.code || 'error'}).`);
    } finally {
      setAdminLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (activeNav === 'admin') {
      if (isAdmin) loadAdminUsers();
      else setActiveNav('board');
    }
  }, [activeNav, isAdmin, loadAdminUsers]);

  const formatMinutes = (mins) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  };

  // Close modals with Escape.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setTaskModalOpen(false);
      setNewWorkspaceModalOpen(false);
      setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ==========================================
  // 4. AUTH HANDLERS
  // ==========================================
  const handleEmailPasswordSubmit = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoginNotice('');
    const rawEmail = (loginEmail || '').trim().toLowerCase();
    if (!rawEmail || !/^[^\s@]+@([^\s@]+\.)+[^\s@]+$/.test(rawEmail)) {
      setLoginError('Please enter a valid email address.');
      return;
    }
    if (!loginPassword || loginPassword.length < 6) {
      setLoginError('Password must be at least 6 characters.');
      return;
    }
    if (!auth) {
      setLoginError('Firebase Authentication could not be initialized. Reload this page.');
      return;
    }
    setAuthLoading(true);
    try {
      if (authMode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, rawEmail, loginPassword);
        if (loginName.trim()) {
          try {
            await updateProfile(cred.user, { displayName: loginName.trim() });
            setProfileTick((n) => n + 1);
          } catch { /* display name is optional */ }
        }
        sendEmailVerification(cred.user).catch(() => {});
        showToast(`Account created for ${rawEmail}`);
      } else {
        await signInWithEmailAndPassword(auth, rawEmail, loginPassword);
        showToast(`Signed in as ${rawEmail}`);
      }
      setLoginPassword('');
    } catch (err) {
      if (err?.code === 'auth/email-already-in-use') {
        setLoginError('This email is already registered. Please sign in with your password.');
        setAuthMode('signin');
      } else {
        setLoginError(getEmailAuthErrorMessage(err));
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordReset = async () => {
    setLoginError('');
    setLoginNotice('');
    const rawEmail = (loginEmail || '').trim().toLowerCase();
    if (!rawEmail) {
      setLoginError('Enter your email address above, then choose "Forgot password".');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, rawEmail);
      // Same message whether or not the account exists (prevents account enumeration).
      setLoginNotice('If an account exists for that email, a password reset link has been sent.');
    } catch (err) {
      if (err?.code === 'auth/invalid-email') setLoginError('That email address is not valid.');
      else if (err?.code === 'auth/network-request-failed') setLoginError(getEmailAuthErrorMessage(err));
      else setLoginNotice('If an account exists for that email, a password reset link has been sent.');
    }
  };

  const handleGoogleOAuthPopup = async () => {
    setLoginError('');
    setLoginNotice('');
    if (!auth) {
      setLoginError('Firebase Authentication could not be initialized. Check the Firebase app configuration and reload this page.');
      return;
    }
    setAuthLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        await signInWithPopup(auth, provider);
      } catch (err) {
        if (err?.code === 'auth/popup-blocked' || err?.code === 'auth/operation-not-supported-in-this-environment') {
          await signInWithRedirect(auth, provider);
          return;
        }
        throw err;
      }
    } catch (err) {
      const code = err?.code || '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        console.error('Google sign-in failed:', err);
        setLoginError(getGoogleAuthErrorMessage(err));
      }
    } finally {
      setAuthLoading(false);
    }
  };

  // Records the attendance entry, flushes data to the cloud, then signs out.
  const handleSignOutWithLog = async () => {
    if (sessionUser && currentLoginStartMs) {
      const now = Date.now();
      const newLog = {
        id: makeId('sess'),
        date: getTodayISO(),
        loginTime: currentLoginFormatted,
        logoutTime: formatClock(now),
        durationMinutes: Math.max(1, Math.round((now - currentLoginStartMs) / 60000))
      };
      const updatedLogs = [newLog, ...sessionLogs].slice(0, MAX_SESSION_LOGS);
      if (db && hydrated) {
        try {
          await setDoc(
            doc(db, 'users', sessionUser.uid),
            {
              email: sessionUser.email,
              name: sessionUser.name,
              role: sessionUser.role,
              workspaces: JSON.stringify(workspaces),
              tasks: JSON.stringify(tasks),
              docBlocks: JSON.stringify(docBlocks),
              sessionLogs: JSON.stringify(updatedLogs),
              lastLogoutAt: new Date(now).toISOString(),
              updatedAt: now
            },
            { merge: true }
          );
        } catch (err) {
          console.error('Could not save final session log:', err);
        }
      }
      try {
        sessionStorage.removeItem(`d5-session-start-${sessionUser.uid}`);
      } catch { /* ignore */ }
    }
    try {
      if (auth) await signOut(auth);
    } catch (err) {
      console.error('Sign out failed:', err);
    }
    setLoginPassword('');
    setActiveNav('board');
    setMobileMenuOpen(false);
  };

  // ==========================================
  // WORKSPACE HANDLERS
  // ==========================================
  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0] || DEFAULT_WORKSPACES[0],
    [workspaces, activeWorkspaceId]
  );

  const handleCreateWorkspace = (e) => {
    e.preventDefault();
    const name = newWorkspaceName.trim();
    if (!name) return;
    if (workspaces.some((w) => w.name.toLowerCase() === name.toLowerCase())) {
      showToast('A workspace with that name already exists');
      return;
    }
    const newWs = { id: makeId('ws'), name, color: newWorkspaceColor };
    setWorkspaces((prev) => [...prev, newWs]);
    setActiveWorkspaceId(newWs.id);
    setNewWorkspaceName('');
    setNewWorkspaceModalOpen(false);
    showToast(`Workspace "${newWs.name}" created`);
  };

  const handleDeleteWorkspace = (wsId) => {
    if (workspaces.length <= 1) {
      showToast('At least one workspace is required');
      return;
    }
    const ws = workspaces.find((w) => w.id === wsId);
    const taskCount = tasks.filter((t) => t.workspaceId === wsId).length;
    const noteCount = docBlocks.filter((b) => b.workspaceId === wsId).length;
    if (!window.confirm(`Delete workspace "${ws?.name}" and its ${taskCount} work item(s) and ${noteCount} note(s)? This cannot be undone.`)) return;
    const remaining = workspaces.filter((w) => w.id !== wsId);
    setWorkspaces(remaining);
    setTasks((prev) => prev.filter((t) => t.workspaceId !== wsId));
    setDocBlocks((prev) => prev.filter((b) => b.workspaceId !== wsId));
    if (activeWorkspaceId === wsId) setActiveWorkspaceId(remaining[0].id);
    showToast('Workspace removed');
  };

  const moveTaskToStatus = (taskId, newStatus) => {
    setTasks((prev) =>
      prev.map((t) =>
        t.id !== taskId ? t : { ...t, status: newStatus, completedAt: newStatus === 'done' ? t.completedAt || getTodayISO() : null }
      )
    );
  };

  const handleDragStart = (e, taskId) => {
    setDraggedTaskId(taskId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', taskId);
  };
  const handleDragOver = (e, colKey) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColumn !== colKey) setDragOverColumn(colKey);
  };
  const handleDrop = (e, targetStatus) => {
    e.preventDefault();
    const droppedId = e.dataTransfer.getData('text/plain') || draggedTaskId;
    if (droppedId) moveTaskToStatus(droppedId, targetStatus);
    setDraggedTaskId(null);
    setDragOverColumn(null);
  };
  const handleDragEnd = () => {
    setDraggedTaskId(null);
    setDragOverColumn(null);
  };

  // Proofread everything in the active workspace (count is computed from current state, not inside updaters).
  const handlePolishWorkspaceText = () => {
    let fixed = 0;
    const nextTasks = tasks.map((t) => {
      if ((t.workspaceId || 'ws-core') !== activeWorkspaceId) return t;
      const tc = analyzeTextForTypos(t.title);
      const dc = analyzeTextForTypos(t.description);
      fixed += tc.typos.length + dc.typos.length;
      return tc.typos.length || dc.typos.length ? { ...t, title: tc.correctedText, description: dc.correctedText } : t;
    });
    const nextBlocks = docBlocks.map((b) => {
      if ((b.workspaceId || 'ws-core') !== activeWorkspaceId) return b;
      const bc = analyzeTextForTypos(b.content);
      fixed += bc.typos.length;
      return bc.typos.length ? { ...b, content: bc.correctedText } : b;
    });
    if (fixed > 0) {
      setTasks(nextTasks);
      setDocBlocks(nextBlocks);
    }
    showToast(fixed > 0 ? `Auto-corrected ${fixed} typo(s)` : 'All workspace text is clean');
  };

  const openTaskModal = (task = null, defaultStatus = 'todo', defaultDate = getTodayISO()) => {
    if (task) {
      setEditingTask(task);
      setDraftTitle(task.title || '');
      setDraftDesc(task.description || '');
      setDraftStatus(task.status);
      setDraftPriority(task.priority);
      setDraftTag(task.tag || '');
      setDraftWorkspaceId(task.workspaceId || activeWorkspaceId);
      setDraftScheduledDate(task.scheduledDate || getTodayISO());
      setDraftDeadline(task.deadline || '');
      setDraftSubtasks(task.subtasks || []);
    } else {
      setEditingTask(null);
      setDraftTitle('');
      setDraftDesc('');
      setDraftStatus(defaultStatus);
      setDraftPriority('Medium');
      setDraftTag('Engineering');
      setDraftWorkspaceId(activeWorkspaceId);
      setDraftScheduledDate(defaultDate);
      setDraftDeadline(defaultDate);
      setDraftSubtasks([]);
    }
    setNewSubtaskText('');
    setTaskModalOpen(true);
  };

  const handleSaveTask = () => {
    if (!draftTitle.trim()) {
      showToast('Please enter a title');
      return;
    }
    if (draftDeadline && draftScheduledDate && draftDeadline < draftScheduledDate) {
      showToast('Deadline cannot be before the schedule date');
      return;
    }
    const tCheck = analyzeTextForTypos(draftTitle.trim());
    const dCheck = analyzeTextForTypos(draftDesc.trim());
    // Include a half-typed checklist step instead of silently dropping it.
    let subtasks = draftSubtasks;
    if (newSubtaskText.trim()) {
      subtasks = [...subtasks, { id: makeId('st'), text: analyzeTextForTypos(newSubtaskText.trim()).correctedText, done: false }];
    }
    const fields = {
      workspaceId: draftWorkspaceId,
      title: tCheck.correctedText,
      description: dCheck.correctedText,
      status: draftStatus,
      priority: draftPriority,
      tag: draftTag.trim() || 'General',
      scheduledDate: draftScheduledDate,
      deadline: draftDeadline,
      subtasks
    };
    if (editingTask) {
      setTasks((prev) =>
        prev.map((t) =>
          t.id === editingTask.id
            ? { ...t, ...fields, completedAt: draftStatus === 'done' ? t.completedAt || getTodayISO() : null }
            : t
        )
      );
      showToast('Work item updated');
    } else {
      setTasks((prev) => [
        { id: makeId('d5'), ...fields, completedAt: draftStatus === 'done' ? getTodayISO() : null },
        ...prev
      ]);
      showToast('Work item added');
    }
    setTaskModalOpen(false);
  };

  const handleDeleteTask = (id) => {
    if (!window.confirm('Delete this work item? This cannot be undone.')) return;
    setTasks((prev) => prev.filter((t) => t.id !== id));
    setTaskModalOpen(false);
    showToast('Work item removed');
  };

  const addDraftSubtask = () => {
    if (!newSubtaskText.trim()) return;
    const c = analyzeTextForTypos(newSubtaskText.trim());
    setDraftSubtasks((prev) => [...prev, { id: makeId('st'), text: c.correctedText, done: false }]);
    setNewSubtaskText('');
  };

  const getIdToken = async () => {
    try {
      return auth?.currentUser ? await auth.currentUser.getIdToken() : null;
    } catch {
      return null;
    }
  };

  // AI refine (server-side Gemini proxy) with local fallback.
  const handleAiPolishDraft = async () => {
    if (!draftTitle.trim()) {
      showToast('Enter a title first');
      return;
    }
    setAiLoading(true);
    const tCheck = analyzeTextForTypos(draftTitle);
    const dCheck = analyzeTextForTypos(draftDesc);
    const prompt = `Task: "${tCheck.correctedText}". Notes: "${dCheck.correctedText}". Return ONLY valid JSON:
{"correctedTitle":"concise professional title","correctedDescription":"clear specification","subtasks":["step 1","step 2","step 3"]}`;
    const res = await callAI(prompt, await getIdToken());
    if (res) {
      try {
        const parsed = JSON.parse(res.replace(/```json|```/g, '').trim());
        if (parsed.correctedTitle) setDraftTitle(String(parsed.correctedTitle));
        if (parsed.correctedDescription) setDraftDesc(String(parsed.correctedDescription));
        if (Array.isArray(parsed.subtasks)) {
          setDraftSubtasks(parsed.subtasks.map((s) => ({ id: makeId('st'), text: String(s), done: false })));
        }
        setAiLoading(false);
        return;
      } catch {
        /* fall through to local template */
      }
    }
    setDraftTitle(tCheck.correctedText);
    setDraftDesc(dCheck.correctedText || `Execute deliverables for ${tCheck.correctedText}.`);
    if (draftSubtasks.length === 0) {
      setDraftSubtasks(
        ['Scope technical & operational requirements', 'Complete primary implementation', 'Quality review and deployment sign-off'].map(
          (text) => ({ id: makeId('st'), text, done: false })
        )
      );
    }
    showToast('AI service unavailable - used the built-in template');
    setAiLoading(false);
  };

  const handleGenerateMonthlySummary = async (monthTasks, completedList, totalSessionHours) => {
    setAiLoading(true);
    const prompt = `Generate a concise 3-sentence executive monthly summary for ${sessionUser?.name} for month ${reportMonth}.
Total tasks tracked: ${monthTasks.length}. Completed: ${completedList.length}. Total attendance session hours logged: ${totalSessionHours} hours.
Completed items: ${completedList.map((t) => t.title).join('; ') || 'In progress'}.`;
    const res = await callAI(prompt, await getIdToken());
    if (res) {
      setAiReportSummary(res);
    } else {
      setAiReportSummary(
        `During ${reportMonth}, ${completedList.length} of ${monthTasks.length} scheduled deliverables were completed across your workspaces with ${totalSessionHours} hours of logged login sessions. Key velocity centered around ${completedList[0]?.tag || 'core operations'}, maintaining structured progress against deadlines.`
      );
    }
    setAiLoading(false);
  };

  const handleCopyReport = async (stats) => {
    const lines = [
      `DIGITAL5IVE WORKSPACE - MONTHLY REPORT (${reportMonth})`,
      `User: ${sessionUser.name} (${sessionUser.email})`,
      `Completed Deliverables: ${stats.completed.length} / ${stats.monthTasks.length} (${stats.completionRate}%)`,
      `Total Login Attendance Hours: ${stats.totalHours} hrs`,
      '',
      'COMPLETED WORK:',
      ...stats.completed.map((t) => `- [DONE] ${t.title} (Due: ${t.deadline || 'N/A'})`),
      '',
      'LOGIN / LOGOUT SESSIONS:',
      ...stats.monthSessions.map((s) => `- ${s.date}: Login ${s.loginTime} -> Logout ${s.logoutTime} (${formatMinutes(s.durationMinutes)})`)
    ].join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      showToast('Monthly Report copied to clipboard');
    } catch {
      showToast('Copy failed - your browser blocked clipboard access');
    }
  };

  // ==========================================
  // COMPUTED DATA
  // ==========================================
  const workspaceTasks = useMemo(
    () => tasks.filter((t) => (t.workspaceId || 'ws-core') === activeWorkspaceId),
    [tasks, activeWorkspaceId]
  );

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workspaceTasks.filter((t) => {
      const matchSearch =
        !q ||
        (t.title || '').toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q) ||
        (t.tag || '').toLowerCase().includes(q);
      return matchSearch && (filterPriority === 'All' || t.priority === filterPriority);
    });
  }, [workspaceTasks, searchQuery, filterPriority]);

  const workspaceNotes = useMemo(
    () => docBlocks.filter((b) => (b.workspaceId || 'ws-core') === activeWorkspaceId),
    [docBlocks, activeWorkspaceId]
  );

  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstDayOfWeek = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells = Array.from({ length: firstDayOfWeek }, () => null);
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, iso, tasks: workspaceTasks.filter((t) => t.scheduledDate === iso || t.deadline === iso) });
    }
    return cells;
  }, [calendarMonth, workspaceTasks]);

  const monthlyStats = useMemo(
    () =>
      computeMonthlyStats({
        tasks: reportScope === 'all' ? tasks : workspaceTasks,
        sessionLogs,
        reportMonth,
        currentSessionMinutes
      }),
    [tasks, workspaceTasks, reportScope, reportMonth, sessionLogs, currentSessionMinutes]
  );

  const getPriorityBadge = (priority) => {
    switch (priority) {
      case 'Urgent': return 'bg-rose-500/10 text-rose-400 border-rose-500/25';
      case 'High': return 'bg-amber-500/10 text-amber-400 border-amber-500/25';
      case 'Medium': return 'bg-sky-500/10 text-sky-400 border-sky-500/25';
      default: return 'bg-zinc-800 text-zinc-400 border-zinc-700';
    }
  };

  const columns = [
    { key: 'todo', label: 'To Do', dot: 'bg-zinc-400', tip: 'Backlog items queued for execution.' },
    { key: 'in-progress', label: 'In Process', dot: 'bg-indigo-400', tip: 'Work currently being executed. Drag cards here to start.' },
    { key: 'review', label: 'Review', dot: 'bg-amber-400', tip: 'Deliverables awaiting QA or stakeholder approval.' },
    { key: 'done', label: 'Complete', dot: 'bg-emerald-400', tip: 'Completed items automatically logged to your Monthly Report.' }
  ];

  // ==========================================
  // LOADING SCREENS
  // ==========================================
  if (!authReady || (sessionUser && !hydrated)) {
    return (
      <div className="min-h-screen bg-[#090A0F] text-zinc-400 flex flex-col items-center justify-center gap-3" role="status" aria-live="polite">
        <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
        <p className="text-xs">{!authReady ? 'Starting Digital5ive Workspace…' : 'Loading your workspace…'}</p>
      </div>
    );
  }


  // ==========================================
  // PRODUCTION LOGIN GATE (IF NOT AUTHENTICATED)
  // ==========================================
  if (!sessionUser) {
    return (
      <div className="min-h-screen bg-[#090A0F] text-zinc-100 flex flex-col justify-between p-6 selection:bg-indigo-500/30">
        {/* Top Minimalist Brand Header */}
        <header className="max-w-6xl w-full mx-auto flex items-center justify-between py-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-sm text-white shadow-lg shadow-indigo-600/25">
              D
            </div>
            <span className="font-semibold text-sm tracking-tight text-white">
              Digital5ive Workspace
            </span>
          </div>
        </header>

        {/* Center Login Card */}
        <main className="my-auto max-w-md w-full mx-auto py-6">
          <div className="rounded-2xl bg-zinc-900/75 border border-zinc-800/90 p-7 sm:p-8 shadow-2xl backdrop-blur-md space-y-5">
            <div className="space-y-1.5 text-center">
              <div className="w-11 h-11 rounded-xl bg-indigo-600/15 border border-indigo-500/30 flex items-center justify-center mx-auto mb-3 text-indigo-400">
                <FolderKanban className="w-5 h-5" />
              </div>
              <h1 className="text-xl font-bold text-white tracking-tight">
                {authMode === 'signin' ? 'Sign in to Digital5ive Workspace' : 'Create Workspace Account'}
              </h1>
              <p className="text-xs text-zinc-400">
                Sign in with your email or Google account to access your workspaces, schedules, and reports.
              </p>
            </div>

            {/* Sign In / Create Account Mode Switcher */}
            <div className="grid grid-cols-2 p-1 rounded-xl bg-zinc-950 border border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signin');
                  setLoginError('');
                  setLoginNotice('');
                }}
                className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                  authMode === 'signin'
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signup');
                  setLoginError('');
                  setLoginNotice('');
                }}
                className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                  authMode === 'signup'
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Create Account</span>
              </button>
            </div>

            {/* Official Google OAuth Button */}
            <button
              type="button"
              disabled={authLoading}
              onClick={handleGoogleOAuthPopup}
              className="w-full py-2.5 px-4 rounded-xl bg-white hover:bg-zinc-100 disabled:opacity-60 text-zinc-900 text-xs font-semibold flex items-center justify-center gap-2.5 shadow-md transition-all"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                />
              </svg>
              <span>Continue with Google</span>
            </button>

            <div className="relative flex py-0.5 items-center">
              <div className="flex-grow border-t border-zinc-800" />
              <span className="flex-shrink mx-3 text-[10px] uppercase tracking-wider text-zinc-500">
                Or Email & Password
              </span>
              <div className="flex-grow border-t border-zinc-800" />
            </div>

            {/* Firebase Email & Password Authentication Form */}
            <form onSubmit={handleEmailPasswordSubmit} className="space-y-3.5">
              {authMode === 'signup' && (
                <div>
                  <label className="text-[11px] font-medium text-zinc-400 flex items-center">
                    Full Name
                    <InfoTooltip text="Your name as displayed on executive monthly reports and attendance logs." />
                  </label>
                  <input
                    type="text"
                    required
                    value={loginName}
                    onChange={(e) => setLoginName(e.target.value)}
                    placeholder="e.g., Alex Morgan"
                    className="mt-1 w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              )}

              <div>
                <label className="text-[11px] font-medium text-zinc-400 flex items-center">
                  Email Address
                  <InfoTooltip text="Enter your registered workspace email address." />
                </label>
                <div className="relative mt-1">
                  <Mail className="w-3.5 h-3.5 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-medium text-zinc-400 flex items-center justify-between">
                  <span className="flex items-center">
                    Password
                    <InfoTooltip text="Enter your account password (minimum 6 characters)." />
                  </span>
                </label>
                <div className="relative mt-1">
                  <Lock className="w-3.5 h-3.5 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full pl-9 pr-9 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                  >
                    {showPassword ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {authMode === 'signin' && (
                <div className="text-right -mt-1.5">
                  <button
                    type="button"
                    onClick={handlePasswordReset}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300"
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              {loginError && (
                <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 leading-relaxed">
                  {loginError}
                </div>
              )}
              {loginNotice && (
                <div role="status" className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 leading-relaxed">
                  {loginNotice}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20 transition-all"
              >
                {authMode === 'signin' ? (
                  <>
                    <LogIn className="w-4 h-4" />
                    <span>{authLoading ? 'Signing in...' : 'Sign In'}</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>{authLoading ? 'Creating Account...' : 'Create Account'}</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </main>

        <footer className="text-center text-[11px] text-zinc-600">
          © {new Date().getFullYear()} Digital5ive Workspace. All rights reserved.
        </footer>
      </div>
    );
  }

  // ==========================================
  // AUTHENTICATED DIGITAL5IVE WORKSPACE SHELL
  // ==========================================
  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden bg-[#090A0F] text-zinc-100 flex flex-col md:flex-row font-sans selection:bg-indigo-500/30">
      {/* Clean Custom Dark Scrollbar Utility */}
      <style>{`
        .d5-scroll::-webkit-scrollbar {
          width: 4px;
          height: 4px;
        }
        .d5-scroll::-webkit-scrollbar-track {
          background: transparent;
        }
        .d5-scroll::-webkit-scrollbar-thumb {
          background: rgba(63, 63, 70, 0.5);
          border-radius: 9999px;
        }
        .d5-scroll::-webkit-scrollbar-thumb:hover {
          background: rgba(99, 102, 241, 0.6);
        }
        .d5-scroll {
          scrollbar-width: thin;
          scrollbar-color: rgba(63, 63, 70, 0.5) transparent;
        }
      `}</style>

      {/* Subtle Toast */}
      {toast && (
        <div className="fixed bottom-16 md:bottom-5 right-5 z-50 flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700 shadow-2xl text-xs text-zinc-100">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* ==========================================
          MINIMALIST SIDEBAR (NO OVERFLOW SCROLLBARS)
      ========================================== */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-zinc-950 border-r border-zinc-800/80 flex flex-col justify-between overflow-x-hidden transition-transform duration-200 md:static md:h-screen md:translate-x-0 shrink-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-4 space-y-5 overflow-y-auto overflow-x-hidden d5-scroll flex-1">
          {/* Brand Header */}
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-xs text-white">
                D
              </div>
              <span className="font-semibold text-sm text-white tracking-tight">
                Digital5ive Workspace
              </span>
            </div>
            <button
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close menu"
              className="md:hidden p-1 text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Connected Profile Pill */}
          <div className="p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800/90 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-full bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-[11px] font-bold text-indigo-300 shrink-0">
                {sessionUser.avatar}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-medium text-white truncate">{sessionUser.name}</p>
                  {sessionUser.role === 'Admin' && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-semibold">
                      Admin
                    </span>
                  )}
                </div>
                <p className="text-[10px] text-zinc-400 truncate">{sessionUser.email}</p>
              </div>
            </div>
            <button
              onClick={handleSignOutWithLog}
              aria-label="Sign out"
              title="Log Out & Record Logout Time"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-800 transition-colors shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* MULTI-WORKSPACE SWITCHER */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 flex items-center">
                Workspaces
                <InfoTooltip text="Create and switch between separate project workspaces under your account." />
              </span>
              <button
                onClick={() => setNewWorkspaceModalOpen(true)}
                className="text-[11px] text-indigo-400 hover:text-indigo-300 flex items-center gap-0.5 font-medium"
              >
                <Plus className="w-3 h-3" /> New
              </button>
            </div>

            <div className="space-y-1 max-h-36 overflow-y-auto overflow-x-hidden d5-scroll pr-0.5">
              {workspaces.map((ws) => {
                const isSelected = ws.id === activeWorkspaceId;
                const wsCount = tasks.filter((t) => (t.workspaceId || 'ws-core') === ws.id).length;
                return (
                  <div
                    key={ws.id}
                    onClick={() => setActiveWorkspaceId(ws.id)}
                    className={`group flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-zinc-800/90 text-white font-medium border border-zinc-700'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${ws.color || 'bg-indigo-500'}`} />
                      <span className="truncate">{ws.name}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-zinc-500">{wsCount}</span>
                      {workspaces.length > 1 && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteWorkspace(ws.id);
                          }}
                          aria-label={`Delete workspace ${ws.name}`}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-zinc-500 hover:text-rose-400 p-0.5"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Primary Navigation */}
          <nav className="space-y-1">
            {[
              {
                id: 'board',
                label: 'Work Board',
                icon: LayoutGrid,
                badge: workspaceTasks.length,
                tip: 'Drag and drop tasks across To Do, In Process, Review, and Complete.'
              },
              {
                id: 'schedule',
                label: 'Schedule',
                icon: Calendar,
                badge:
                  workspaceTasks.filter(
                    (t) => t.scheduledDate === getTodayISO() || t.deadline === getTodayISO()
                  ).length || null,
                tip: 'Calendar timeline of scheduled tasks and deadlines.'
              },
              {
                id: 'report',
                label: 'Monthly Report',
                icon: BarChart3,
                badge: null,
                tip: 'Monthly breakdown of completed work, deadlines met, and login/logout attendance logs.'
              },
              {
                id: 'notes',
                label: 'Workspace Notes',
                icon: FileText,
                badge: null,
                tip: 'Structured documentation scoped to the active workspace.'
              },
              {
                id: 'messages',
                label: 'Messages',
                icon: MessageSquare,
                badge: unreadChats || null,
                tip: 'Chat with teammates one-to-one or in groups, like Teams.'
              },
              ...(isAdmin
                ? [{ id: 'admin', label: 'Admin: Members', icon: Users, badge: null, tip: 'Verified administrators can review every member\'s progress and attendance.' }]
                : [])
            ].map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  aria-current={isActive ? 'page' : undefined}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }
                  }}
                  className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-indigo-600/15 text-indigo-300 border border-indigo-500/30'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                  }`}
                  onClick={() => {
                    setActiveNav(item.id);
                    setMobileMenuOpen(false);
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                    <InfoTooltip text={item.tip} />
                  </span>
                  {item.badge !== null && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-900 text-zinc-400">
                      {item.badge}
                    </span>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        {/* Bottom Login & Logout Timing Panel */}
        <div className="p-4 border-t border-zinc-800/80 space-y-2.5 text-[11px] text-zinc-400 bg-zinc-950">
          <div className="flex items-center justify-between">
            <span className="flex items-center text-zinc-300 font-medium">
              <Clock className="w-3.5 h-3.5 text-emerald-400 mr-1.5" />
              Session Timing
              <InfoTooltip
                position="top"
                text="Records your exact login and logout timestamps for your profile attendance log."
              />
            </span>
            <span
              title={syncState === 'error' ? `Cloud sync error: ${syncError}` : undefined}
              className={`text-[10px] px-1.5 py-0.5 rounded border ${
                syncState === 'error'
                  ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                  : syncState === 'saving'
                  ? 'bg-amber-500/10 text-amber-300 border-amber-500/20'
                  : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
              }`}
            >
              {syncState === 'error' ? 'Not saved' : syncState === 'saving' ? 'Saving…' : 'Synced'}
            </span>
          </div>

          <div className="p-2.5 rounded-xl bg-zinc-900/80 border border-zinc-800/90 space-y-1">
            <div className="flex items-center justify-between">
              <span>Login Time</span>
              <span className="font-mono text-zinc-200">{currentLoginFormatted}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Duration</span>
              <span className="font-mono text-indigo-300">
                {formatMinutes(currentSessionMinutes)}
              </span>
            </div>
            {sessionLogs[0] && (
              <div className="flex items-center justify-between pt-1 border-t border-zinc-800 text-[10px] text-zinc-500">
                <span>Last Logout</span>
                <span className="font-mono">{sessionLogs[0].logoutTime}</span>
              </div>
            )}
          </div>

          <button
            onClick={handleSignOutWithLog}
            className="w-full py-1.5 px-3 rounded-xl bg-zinc-900 hover:bg-rose-500/15 text-zinc-300 hover:text-rose-300 border border-zinc-800 hover:border-rose-500/30 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out & Log Time</span>
          </button>
        </div>
      </aside>

      {/* ==========================================
          MAIN WORKSPACE AREA
      ========================================== */}
      <div className="flex-1 flex flex-col min-w-0 pb-16 md:pb-0 md:h-screen md:overflow-y-auto d5-scroll">
        {/* Minimalist Top Bar */}
        <header className="sticky top-0 z-30 bg-[#090A0F]/90 backdrop-blur-md border-b border-zinc-800/80 px-4 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="md:hidden p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${activeWorkspace.color || 'bg-indigo-500'}`} />
              <span className="text-xs font-medium text-zinc-400">
                {activeWorkspace.name} /
              </span>
              <h1 className="text-sm sm:text-base font-semibold text-white">
                {activeNav === 'board' && 'Work Board'}
                {activeNav === 'schedule' && 'Work Schedule'}
                {activeNav === 'report' && 'Monthly Executive Report'}
                {activeNav === 'notes' && 'Workspace Notes'}
                {activeNav === 'messages' && 'Messages'}
                {activeNav === 'admin' && 'Members Overview'}
              </h1>
              {activeNav === 'board' && (
                <InfoTooltip text="Drag work cards across columns (To Do → In Process → Review → Complete). Deadlines highlight automatically." />
              )}
              {activeNav === 'schedule' && (
                <InfoTooltip text="Select any date on the calendar to view scheduled tasks or deadlines for this workspace." />
              )}
              {activeNav === 'report' && (
                <InfoTooltip text="Aggregates completed tasks, deadline performance, and login/logout session logs for the selected month." />
              )}
            </div>
          </div>

          {/* Right Toolbar */}
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                aria-label="Search work"
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search work..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-indigo-500 w-36 sm:w-48"
              />
            </div>

            {/* Subtle Typo Polish Add-on Button */}
            <button
              onClick={handlePolishWorkspaceText}
              title="Proofread & Fix Typos"
              className="p-1.5 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs flex items-center gap-1 transition-colors"
            >
              <Wand2 className="w-3.5 h-3.5 text-indigo-400" />
              <span className="hidden sm:inline">Proofread</span>
              <InfoTooltip text="Add-on: Scans titles and notes to silently fix any spelling or typing mistakes." />
            </button>

            <button
              onClick={() => openTaskModal(null, 'todo', selectedDate)}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Work</span>
            </button>

            <NotificationBell
              items={bellItems}
              onDismiss={(it) => dismissAlerts([it.key])}
              onClearAll={() => {
                chat.unread.forEach((c) => chat.markSeen(c.id));
                dismissAlerts(taskAlerts.map((a) => a.key));
              }}
            />
          </div>
        </header>

        {syncState === 'error' && (
          <div role="alert" className="mx-4 lg:mx-8 mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-start gap-2.5">
            <CloudOff className="w-4 h-4 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Cloud sync is unavailable ({syncError}), so changes are <strong>not being saved</strong>.
              {syncError === 'permission-denied'
                ? ' Publish firestore.rules in the Firebase Console (see README) and reload.'
                : ' Check your connection and reload.'}
            </p>
          </div>
        )}

        {/* ==========================================
            VIEW 1: DRAG-AND-DROP WORK BOARD (WITH DEADLINE VISIBILITY)
        ========================================== */}
        {activeNav === 'board' && (
          <main className="p-4 lg:p-8 flex-1 space-y-5 overflow-x-hidden">
            {/* Sub-bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-900 border border-zinc-800">
                <button
                  onClick={() => setBoardLayout('kanban')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                    boardLayout === 'kanban'
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Columns className="w-3.5 h-3.5" />
                  Board
                </button>
                <button
                  onClick={() => setBoardLayout('table')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                    boardLayout === 'table'
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Table className="w-3.5 h-3.5" />
                  List
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {['All', 'Urgent', 'High', 'Medium', 'Low'].map((p) => (
                  <button
                    key={p}
                    onClick={() => setFilterPriority(p)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                      filterPriority === p
                        ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30'
                        : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            {boardLayout === 'kanban' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                {columns.map((col) => {
                  const colTasks = filteredTasks.filter((t) => t.status === col.key);
                  const isOver = dragOverColumn === col.key;

                  return (
                    <div
                      key={col.key}
                      onDragOver={(e) => handleDragOver(e, col.key)}
                      onDragLeave={() => setDragOverColumn(null)}
                      onDrop={(e) => handleDrop(e, col.key)}
                      className={`rounded-xl bg-zinc-900/40 border p-3 flex flex-col gap-2.5 min-h-[480px] transition-colors ${
                        isOver
                          ? 'border-indigo-500 bg-indigo-950/20'
                          : 'border-zinc-800/80'
                      }`}
                    >
                      {/* Column Header */}
                      <div className="flex items-center justify-between px-1 py-0.5">
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${col.dot}`} />
                          <h3 className="text-xs font-semibold text-zinc-200 flex items-center">
                            {col.label}
                            <InfoTooltip text={col.tip} />
                          </h3>
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                            {colTasks.length}
                          </span>
                        </div>
                        <button
                          onClick={() => openTaskModal(null, col.key, selectedDate)}
                          aria-label={`Add work item to ${col.label}`}
                          className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Draggable Cards */}
                      <div className="space-y-2.5 flex-1">
                        {colTasks.map((task) => {
                          const isDragging = draggedTaskId === task.id;
                          const doneSub = (task.subtasks || []).filter((s) => s.done).length;
                          const totalSub = (task.subtasks || []).length;
                          const deadlineBadge = getDeadlineBadge(task.deadline, task.status);

                          return (
                            <div
                              key={task.id}
                              draggable
                              onDragStart={(e) => handleDragStart(e, task.id)}
                              onDragEnd={handleDragEnd}
                              className={`group rounded-xl bg-zinc-900 border p-3.5 space-y-2.5 cursor-grab active:cursor-grabbing transition-all ${
                                isDragging
                                  ? 'opacity-40 scale-95 border-indigo-500'
                                  : 'border-zinc-800/90 hover:border-zinc-700'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <GripVertical className="w-3.5 h-3.5 text-zinc-600 group-hover:text-zinc-400" />
                                  <span
                                    className={`text-[10px] font-medium px-2 py-0.5 rounded border ${getPriorityBadge(
                                      task.priority
                                    )}`}
                                  >
                                    {task.priority}
                                  </span>
                                </div>
                                <span className="text-[10px] text-zinc-400 bg-zinc-800/80 px-2 py-0.5 rounded">
                                  {task.tag}
                                </span>
                              </div>

                              <div
                                onClick={() => openTaskModal(task)}
                                className="space-y-1 cursor-pointer"
                              >
                                <h4 className="text-xs sm:text-sm font-medium text-zinc-100 group-hover:text-indigo-300 transition-colors leading-snug">
                                  {task.title}
                                </h4>
                                {task.description && (
                                  <p className="text-[11px] text-zinc-400 line-clamp-2">
                                    {task.description}
                                  </p>
                                )}
                              </div>

                              {/* Prominent Deadline Visibility Pill */}
                              <div className="flex items-center justify-between gap-2 pt-0.5">
                                <span
                                  className={`text-[10px] px-2 py-0.5 rounded border flex items-center gap-1 ${deadlineBadge.classes}`}
                                >
                                  <AlertCircle className="w-3 h-3 shrink-0" />
                                  <span>{deadlineBadge.label}</span>
                                </span>
                                {totalSub > 0 && (
                                  <span className="text-[11px] text-zinc-400 flex items-center gap-1">
                                    <CheckSquare className="w-3 h-3" />
                                    {doneSub}/{totalSub}
                                  </span>
                                )}
                              </div>

                              {/* Card Footer */}
                              <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between gap-2">
                                <span className="text-[10px] text-zinc-500 flex items-center gap-1">
                                  <Calendar className="w-3 h-3" />
                                  Sched: {task.scheduledDate || 'None'}
                                </span>

                                <select
                                  value={task.status}
                                  onChange={(e) => moveTaskToStatus(task.id, e.target.value)}
                                  className="bg-zinc-800 text-zinc-300 text-[11px] rounded px-2 py-1 border border-zinc-700 focus:outline-none"
                                >
                                  <option value="todo">To Do</option>
                                  <option value="in-progress">In Process</option>
                                  <option value="review">Review</option>
                                  <option value="done">Complete</option>
                                </select>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* LIST / TABLE VIEW WITH DEADLINE COLUMN */
              <div className="rounded-xl bg-zinc-900/50 border border-zinc-800 overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 text-[11px] text-zinc-400 bg-zinc-900">
                      <th className="py-3 px-4">Work Item</th>
                      <th className="py-3 px-4">Stage</th>
                      <th className="py-3 px-4">Priority</th>
                      <th className="py-3 px-4">Scheduled</th>
                      <th className="py-3 px-4">Deadline</th>
                      <th className="py-3 px-4 text-right">Edit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {filteredTasks.map((t) => {
                      const dBadge = getDeadlineBadge(t.deadline, t.status);
                      return (
                        <tr key={t.id} className="hover:bg-zinc-800/30">
                          <td className="py-3 px-4 font-medium text-white">{t.title}</td>
                          <td className="py-3 px-4">
                            <select
                              value={t.status}
                              onChange={(e) => moveTaskToStatus(t.id, e.target.value)}
                              className="bg-zinc-800 text-zinc-200 rounded px-2 py-1 text-[11px] border border-zinc-700"
                            >
                              <option value="todo">To Do</option>
                              <option value="in-progress">In Process</option>
                              <option value="review">Review</option>
                              <option value="done">Complete</option>
                            </select>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`px-2 py-0.5 rounded border text-[10px] ${getPriorityBadge(t.priority)}`}>
                              {t.priority}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-zinc-400 font-mono text-[11px]">
                            {t.scheduledDate}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`px-2 py-0.5 rounded border text-[10px] ${dBadge.classes}`}>
                              {dBadge.label}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              onClick={() => openTaskModal(t)}
                              aria-label={`Edit ${t.title}`}
                              className="p-1.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </main>
        )}

        {/* ==========================================
            VIEW 2: WORK SCHEDULE (CALENDAR & DEADLINE AGENDA)
        ========================================== */}
        {activeNav === 'schedule' && (
          <main className="p-4 lg:p-8 flex-1 grid grid-cols-1 lg:grid-cols-3 gap-6 max-w-6xl w-full mx-auto">
            {/* Monthly Calendar Grid */}
            <div className="lg:col-span-2 rounded-2xl bg-zinc-900/50 border border-zinc-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white flex items-center">
                  {calendarMonth.toLocaleString('default', { month: 'long', year: 'numeric' })}
                  <InfoTooltip text="Click any date to inspect scheduled work or deadlines for the current workspace." />
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() =>
                      setCalendarMonth(
                        new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1)
                      )
                    }
                    className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => {
                      const now = new Date();
                      setCalendarMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                      setSelectedDate(getTodayISO());
                    }}
                    className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300"
                  >
                    Today
                  </button>
                  <button
                    onClick={() =>
                      setCalendarMonth(
                        new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1)
                      )
                    }
                    className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-zinc-500 pb-1">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {calendarDays.map((cell, idx) => {
                  if (!cell) {
                    return <div key={`empty-${idx}`} className="h-20 rounded-lg bg-zinc-950/30" />;
                  }
                  const isSelected = cell.iso === selectedDate;
                  const isToday = cell.iso === getTodayISO();

                  return (
                    <div
                      key={cell.iso}
                      onClick={() => setSelectedDate(cell.iso)}
                      className={`h-20 rounded-xl p-2 border text-left cursor-pointer transition-all flex flex-col justify-between ${
                        isSelected
                          ? 'bg-indigo-600/15 border-indigo-500'
                          : 'bg-zinc-900/70 border-zinc-800/80 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-xs font-medium ${
                            isToday
                              ? 'text-indigo-400 font-bold'
                              : isSelected
                              ? 'text-white'
                              : 'text-zinc-400'
                          }`}
                        >
                          {cell.day}
                        </span>
                        {cell.tasks.length > 0 && (
                          <span className="text-[10px] px-1.5 rounded-full bg-zinc-800 text-zinc-300">
                            {cell.tasks.length}
                          </span>
                        )}
                      </div>

                      <div className="space-y-0.5 overflow-hidden">
                        {cell.tasks.slice(0, 2).map((t) => {
                          const isDeadlineDay = t.deadline === cell.iso;
                          return (
                            <div
                              key={t.id}
                              className={`text-[10px] truncate px-1 rounded ${
                                t.status === 'done'
                                  ? 'bg-emerald-500/15 text-emerald-300 line-through'
                                  : isDeadlineDay
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-indigo-500/15 text-indigo-300'
                              }`}
                            >
                              {isDeadlineDay ? `Due: ${t.title}` : t.title}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Selected Day Agenda */}
            <div className="rounded-2xl bg-zinc-900/50 border border-zinc-800 p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                  <div>
                    <p className="text-[11px] text-zinc-400">Schedule & Deadlines</p>
                    <h3 className="text-sm font-semibold text-white font-mono">{selectedDate}</h3>
                  </div>
                  <button
                    onClick={() => openTaskModal(null, 'todo', selectedDate)}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Schedule Work
                  </button>
                </div>

                <div className="space-y-2.5">
                  {workspaceTasks
                    .filter((t) => t.scheduledDate === selectedDate || t.deadline === selectedDate)
                    .map((t) => {
                      const dBadge = getDeadlineBadge(t.deadline, t.status);
                      return (
                        <div
                          key={t.id}
                          onClick={() => openTaskModal(t)}
                          className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-zinc-700 cursor-pointer space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-[10px] px-2 py-0.5 rounded border ${getPriorityBadge(t.priority)}`}>
                              {t.priority}
                            </span>
                            <span className={`text-[10px] px-2 py-0.5 rounded border ${dBadge.classes}`}>
                              {dBadge.label}
                            </span>
                          </div>
                          <p className="text-xs font-medium text-white">{t.title}</p>
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[10px] text-zinc-500">{t.tag}</span>
                            <span className="text-[10px] uppercase tracking-wider text-indigo-400">
                              {t.status.replace('-', ' ')}
                            </span>
                          </div>
                        </div>
                      );
                    })}

                  {workspaceTasks.filter(
                    (t) => t.scheduledDate === selectedDate || t.deadline === selectedDate
                  ).length === 0 && (
                    <div className="py-12 text-center text-xs text-zinc-500">
                      No work items or deadlines on {selectedDate}.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </main>
        )}

        {/* ==========================================
            VIEW 3: MONTHLY REPORT & ATTENDANCE TIMING LOG
        ========================================== */}
        {activeNav === 'report' && (
          <main className="p-4 lg:p-8 max-w-5xl w-full mx-auto flex-1 space-y-6">
            {/* Report Header Controls */}
            <div className="p-5 rounded-2xl bg-zinc-900/60 border border-zinc-800 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-white">
                    Monthly Work & Login Attendance Report
                  </h2>
                  <InfoTooltip text="Tracks every deliverable, deadline status, and login/logout session timestamp for your profile." />
                </div>
                <p className="text-xs text-zinc-400">
                  Account: <span className="text-zinc-200 font-medium">{sessionUser.email}</span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={reportScope}
                  onChange={(e) => setReportScope(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-200"
                >
                  <option value="all">All Workspaces ({workspaces.length})</option>
                  <option value="current">Current: {activeWorkspace.name}</option>
                </select>

                <input
                  type="month"
                  value={reportMonth}
                  onChange={(e) => setReportMonth(e.target.value)}
                  className="px-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                />
                <button
                  onClick={() =>
                    handleGenerateMonthlySummary(
                      monthlyStats.monthTasks,
                      monthlyStats.completed,
                      monthlyStats.totalHours
                    )
                  }
                  disabled={aiLoading}
                  className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-60 text-xs font-medium text-zinc-200 flex items-center gap-1.5 border border-zinc-700"
                >
                  <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                  <span>{aiLoading ? 'Generating...' : 'AI Summary'}</span>
                </button>
                <button
                  onClick={() => handleCopyReport(monthlyStats)}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Report</span>
                </button>
              </div>
            </div>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800">
                <span className="text-[11px] text-zinc-400 flex items-center">
                  Completed Work
                  <InfoTooltip text="Total tasks moved to Complete during this month." />
                </span>
                <p className="text-2xl font-bold text-emerald-400 mt-1">
                  {monthlyStats.completed.length}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800">
                <span className="text-[11px] text-zinc-400 flex items-center">
                  In Process / Overdue
                  <InfoTooltip text="Active tasks vs items past their deadline." />
                </span>
                <p className="text-2xl font-bold text-indigo-400 mt-1">
                  {monthlyStats.inProcess.length}{' '}
                  <span className="text-xs font-normal text-rose-400">
                    ({monthlyStats.overdueCount} overdue)
                  </span>
                </p>
              </div>

              <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800">
                <span className="text-[11px] text-zinc-400 flex items-center">
                  Session Hours Logged
                  <InfoTooltip text="Total hours calculated from your Login and Logout timestamps." />
                </span>
                <p className="text-2xl font-mono font-bold text-white mt-1">
                  {monthlyStats.totalHours}h
                </p>
              </div>

              <div className="p-4 rounded-xl bg-zinc-900/50 border border-zinc-800">
                <span className="text-[11px] text-zinc-400 flex items-center">
                  Completion Rate
                  <InfoTooltip text="Percentage of monthly deliverables completed." />
                </span>
                <p className="text-2xl font-mono font-bold text-white mt-1">
                  {monthlyStats.completionRate}%
                </p>
              </div>
            </div>

            {/* Optional AI Executive Summary Box */}
            {aiReportSummary && (
              <div className="p-4 rounded-xl bg-indigo-950/30 border border-indigo-500/30 text-xs text-zinc-200 leading-relaxed">
                <span className="font-semibold text-indigo-300 block mb-1">
                  Executive Summary ({reportMonth})
                </span>
                {aiReportSummary}
              </div>
            )}

            {/* Detailed Monthly Work Log Table */}
            <div className="rounded-2xl bg-zinc-900/50 border border-zinc-800 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Monthly Deliverable & Deadline Log ({monthlyStats.monthTasks.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 text-[11px] text-zinc-400 bg-zinc-900/90">
                      <th className="py-3 px-4">Deliverable</th>
                      <th className="py-3 px-4">Workspace</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Scheduled</th>
                      <th className="py-3 px-4 text-right">Deadline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {monthlyStats.monthTasks.map((t) => {
                      const wsName =
                        workspaces.find((w) => w.id === t.workspaceId)?.name || 'Core Operations';
                      const dBadge = getDeadlineBadge(t.deadline, t.status);
                      return (
                        <tr key={t.id} className="hover:bg-zinc-800/30">
                          <td className="py-3 px-4 font-medium text-white">{t.title}</td>
                          <td className="py-3 px-4 text-zinc-400">{wsName}</td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-medium uppercase ${
                                t.status === 'done'
                                  ? 'bg-emerald-500/15 text-emerald-300'
                                  : 'bg-zinc-800 text-zinc-300'
                              }`}
                            >
                              {t.status === 'done' ? 'Completed' : t.status.replace('-', ' ')}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-zinc-400">
                            {t.scheduledDate}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <span className={`px-2 py-0.5 rounded border text-[10px] ${dBadge.classes}`}>
                              {dBadge.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                    {monthlyStats.monthTasks.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-zinc-500">
                          No tasks recorded for {reportMonth}.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Login & Logout Attendance History Table */}
            <div className="rounded-2xl bg-zinc-900/50 border border-zinc-800 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center">
                  Login & Logout Session History
                  <InfoTooltip text="Automatically recorded every time you sign in and sign out of your profile." />
                </h3>
                <span className="text-[11px] text-emerald-400 font-mono">
                  Active Now: Logged in at {currentLoginFormatted}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 text-[11px] text-zinc-400 bg-zinc-900/90">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Login Time</th>
                      <th className="py-3 px-4">Logout Time</th>
                      <th className="py-3 px-4 text-right">Session Duration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    <tr className="bg-emerald-500/5">
                      <td className="py-3 px-4 font-mono text-white">{getTodayISO()}</td>
                      <td className="py-3 px-4 font-mono text-emerald-400">{currentLoginFormatted}</td>
                      <td className="py-3 px-4 text-zinc-400 italic">Active Session</td>
                      <td className="py-3 px-4 font-mono text-right text-emerald-300">
                        {formatMinutes(currentSessionMinutes)}
                      </td>
                    </tr>
                    {monthlyStats.monthSessions.map((s) => (
                      <tr key={s.id} className="hover:bg-zinc-800/30">
                        <td className="py-3 px-4 font-mono text-zinc-300">{s.date}</td>
                        <td className="py-3 px-4 font-mono text-zinc-300">{s.loginTime}</td>
                        <td className="py-3 px-4 font-mono text-zinc-300">{s.logoutTime}</td>
                        <td className="py-3 px-4 font-mono text-right text-zinc-200">
                          {formatMinutes(s.durationMinutes)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </main>
        )}

        {/* ==========================================
            VIEW 4: WORKSPACE NOTES (SCOPED TO ACTIVE WORKSPACE)
        ========================================== */}
        {activeNav === 'messages' && sessionUser && (
          <Messages
            db={db} me={sessionUser} chat={chat} tasks={tasks}
            pendingOpen={chatTarget} onPendingHandled={() => setChatTarget(null)}
            onOpenTask={(tk) => { if (tk.workspaceId) setActiveWorkspaceId(tk.workspaceId); setActiveNav('board'); }}
          />
        )}

        {activeNav === 'notes' && (
          <main className="p-4 lg:p-8 max-w-3xl w-full mx-auto flex-1 space-y-4">
            <div className="space-y-2.5">
              {workspaceNotes.map((block) => {
                const check = analyzeTextForTypos(block.content);
                return (
                  <div
                    key={block.id}
                    className="group rounded-xl bg-zinc-900/50 border border-zinc-800/80 hover:border-zinc-700 p-3.5 transition-all"
                  >
                    <div className="flex items-start gap-3">
                      {block.type === 'todo' && (
                        <input
                          type="checkbox"
                          checked={block.checked || false}
                          onChange={(e) => {
                            const val = e.target.checked;
                            setDocBlocks((prev) =>
                              prev.map((b) => (b.id === block.id ? { ...b, checked: val } : b))
                            );
                          }}
                          className="mt-1 w-4 h-4 rounded accent-indigo-500 cursor-pointer"
                        />
                      )}
                      <div className="flex-1">
                        <textarea
                          rows={block.type === 'h1' ? 1 : 2}
                          value={block.content}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDocBlocks((prev) =>
                              prev.map((b) => (b.id === block.id ? { ...b, content: val } : b))
                            );
                          }}
                          className={`w-full bg-transparent resize-none focus:outline-none ${
                            block.type === 'h1'
                              ? 'text-lg font-bold text-white'
                              : block.checked
                              ? 'text-xs text-zinc-500 line-through'
                              : 'text-xs sm:text-sm text-zinc-200 leading-relaxed'
                          }`}
                        />

                        {check.typos.length > 0 && (
                          <div className="mt-1.5 flex items-center gap-2">
                            <button
                              onClick={() =>
                                setDocBlocks((prev) =>
                                  prev.map((b) =>
                                    b.id === block.id
                                      ? { ...b, content: check.correctedText }
                                      : b
                                  )
                                )
                              }
                              className="text-[11px] px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/25 flex items-center gap-1"
                            >
                              <Wand2 className="w-3 h-3" />
                              Fix {check.typos.length} typo(s):{' '}
                              {check.typos.map((t) => `${t.original} → ${t.suggestion}`).join(', ')}
                            </button>
                          </div>
                        )}
                      </div>
                      <button
                        onClick={() =>
                          setDocBlocks((prev) => prev.filter((b) => b.id !== block.id))
                        }
                        className="opacity-0 group-hover:opacity-100 p-1 text-zinc-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                onClick={() =>
                  setDocBlocks((prev) => [
                    ...prev,
                    { id: `n-${Date.now()}`, workspaceId: activeWorkspaceId, type: 'p', content: '' }
                  ])
                }
                className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-300 flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add Note
              </button>
              <button
                onClick={() =>
                  setDocBlocks((prev) => [
                    ...prev,
                    {
                      id: `n-${Date.now()}`,
                      workspaceId: activeWorkspaceId,
                      type: 'todo',
                      content: '',
                      checked: false
                    }
                  ])
                }
                className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-300 flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Add Action Item
              </button>
            </div>
          </main>
        )}

        {/* ==========================================
            VIEW 5: ADMIN - MEMBERS OVERVIEW (verified admin only)
        ========================================== */}
        {activeNav === 'admin' && isAdmin && (
          <main className="p-4 lg:p-8 max-w-5xl w-full mx-auto flex-1 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-indigo-400" /> Members Overview
                </h2>
                <p className="text-xs text-zinc-400">Progress and attendance for every member who has signed in.</p>
              </div>
              <button
                onClick={loadAdminUsers}
                disabled={adminLoading}
                className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-60 border border-zinc-700 text-xs text-zinc-200"
              >
                {adminLoading ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>
            {adminError && (
              <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">{adminError}</div>
            )}
            <div className="rounded-2xl bg-zinc-900/50 border border-zinc-800 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-[11px] text-zinc-400 bg-zinc-900/90">
                    <th className="py-3 px-4">Member</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4 text-right">Work items</th>
                    <th className="py-3 px-4 text-right">Done</th>
                    <th className="py-3 px-4 text-right">Overdue</th>
                    <th className="py-3 px-4 text-right">Hours (this month)</th>
                    <th className="py-3 px-4">Last activity</th>
                    <th className="py-3 px-4"><span className="sr-only">Message</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {adminUsers.map((u) => (
                    <tr key={u.uid} className="hover:bg-zinc-800/30">
                      <td className="py-3 px-4">
                        <p className="font-medium text-white">{u.name}</p>
                        <p className="text-[10px] text-zinc-500">{u.email}</p>
                      </td>
                      <td className="py-3 px-4 text-zinc-300">{u.role}</td>
                      <td className="py-3 px-4 text-right font-mono">{u.total}</td>
                      <td className="py-3 px-4 text-right font-mono text-emerald-400">{u.done}</td>
                      <td className={`py-3 px-4 text-right font-mono ${u.overdue ? 'text-rose-400' : 'text-zinc-400'}`}>{u.overdue}</td>
                      <td className="py-3 px-4 text-right font-mono">{u.hours}h</td>
                      <td className="py-3 px-4 text-zinc-400 font-mono text-[11px]">{u.lastSeen ? u.lastSeen.slice(0, 16).replace('T', ' ') : '—'}</td>
                      <td className="py-3 px-4 text-right">
                        {u.uid !== uid && (
                          <button
                            onClick={() => { setChatTarget(u.uid); setActiveNav('messages'); }}
                            className="px-2.5 py-1 rounded-lg bg-indigo-600/15 hover:bg-indigo-600/30 border border-indigo-500/30 text-[11px] text-indigo-300"
                          >
                            Message
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!adminLoading && adminUsers.length === 0 && !adminError && (
                    <tr><td colSpan={8} className="py-8 text-center text-zinc-500">No members found.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </main>
        )}
      </div>

      {/* ==========================================
          NEW WORKSPACE MODAL
      ========================================== */}
      {newWorkspaceModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateWorkspace}
            className="bg-zinc-900 border border-zinc-800 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-400" />
                <span>Create Workspace</span>
              </h3>
              <button
                type="button"
                onClick={() => setNewWorkspaceModalOpen(false)}
                className="p-1 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[11px] text-zinc-400">Workspace Name</label>
                <input
                  type="text"
                  required
                  autoFocus
                  maxLength={60}
                  value={newWorkspaceName}
                  onChange={(e) => setNewWorkspaceName(e.target.value)}
                  placeholder="e.g., Marketing Launch, Client B..."
                  className="mt-1 w-full px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-[11px] text-zinc-400">Color Tag</label>
                <div className="flex items-center gap-2 mt-1.5">
                  {WORKSPACE_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Color ${c.replace('bg-', '').replace('-500', '')}`}
                      onClick={() => setNewWorkspaceColor(c)}
                      className={`w-6 h-6 rounded-full ${c} flex items-center justify-center ${
                        newWorkspaceColor === c ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-900' : ''
                      }`}
                    >
                      {newWorkspaceColor === c && <Check className="w-3 h-3 text-white" />}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewWorkspaceModalOpen(false)}
                className="px-3 py-1.5 rounded-xl bg-zinc-800 text-xs text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
              >
                Create Workspace
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==========================================
          MOBILE BOTTOM NAVIGATION
      ========================================== */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-zinc-950/95 backdrop-blur-md border-t border-zinc-800 px-3 py-2 flex items-center justify-around">
        {[
          { id: 'board', label: 'Board', icon: LayoutGrid },
          { id: 'schedule', label: 'Schedule', icon: Calendar },
          { id: 'report', label: 'Report', icon: BarChart3 },
          { id: 'notes', label: 'Notes', icon: FileText },
          { id: 'messages', label: 'Chat', icon: MessageSquare }
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setActiveNav(item.id)}
              aria-current={activeNav === item.id ? 'page' : undefined}
              className={`flex flex-col items-center gap-1 px-3 py-1 rounded-lg text-[11px] font-medium ${
                activeNav === item.id ? 'text-indigo-400' : 'text-zinc-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* ==========================================
          WORK ITEM CREATE / EDIT MODAL (WITH WORKSPACE & DEADLINE)
      ========================================== */}
      {taskModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div role="dialog" aria-modal="true" aria-label={editingTask ? 'Edit work item' : 'New work item'} className="bg-zinc-900 border border-zinc-800 rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white flex items-center">
                {editingTask ? 'Edit Work Item' : 'New Work Item'}
                <InfoTooltip text="Configure workspace, schedule date, and deadline. Typos are automatically cleaned on save." />
              </h3>
              <button
                onClick={() => setTaskModalOpen(false)}
                aria-label="Close"
                className="p-1 rounded-lg text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[11px] text-zinc-400">Title</label>
                <input
                  type="text"
                  autoFocus
                  maxLength={200}
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Deliverable title"
                  className="mt-1 w-full px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs sm:text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-[11px] text-zinc-400">Description</label>
                <textarea
                  rows={2}
                  value={draftDesc}
                  onChange={(e) => setDraftDesc(e.target.value)}
                  placeholder="Scope and acceptance criteria..."
                  className="mt-1 w-full px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-indigo-500 resize-none"
                />
              </div>

              {/* Subtle AI Polish & Subtask Generator */}
              <button
                type="button"
                onClick={handleAiPolishDraft}
                disabled={aiLoading}
                className="w-full py-2 px-3 rounded-xl bg-zinc-800/80 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-indigo-300 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Wand2 className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                <span>
                  {aiLoading ? 'Structuring...' : 'AI Refine & Generate Subtasks'}
                </span>
              </button>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="text-[11px] text-zinc-400">Workspace</label>
                  <select
                    value={draftWorkspaceId}
                    onChange={(e) => setDraftWorkspaceId(e.target.value)}
                    className="mt-1 w-full px-2.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white"
                  >
                    {workspaces.map((ws) => (
                      <option key={ws.id} value={ws.id}>
                        {ws.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] text-zinc-400">Stage</label>
                  <select
                    value={draftStatus}
                    onChange={(e) => setDraftStatus(e.target.value)}
                    className="mt-1 w-full px-2.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white"
                  >
                    <option value="todo">To Do</option>
                    <option value="in-progress">In Process</option>
                    <option value="review">Review</option>
                    <option value="done">Complete</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] text-zinc-400">Priority</label>
                  <select
                    value={draftPriority}
                    onChange={(e) => setDraftPriority(e.target.value)}
                    className="mt-1 w-full px-2.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Urgent">Urgent</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] text-zinc-400">Schedule Date</label>
                  <input
                    type="date"
                    value={draftScheduledDate}
                    onChange={(e) => setDraftScheduledDate(e.target.value)}
                    className="mt-1 w-full px-2.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-rose-300 font-medium">Deadline Date</label>
                  <input
                    type="date"
                    min={draftScheduledDate || undefined}
                    value={draftDeadline}
                    onChange={(e) => setDraftDeadline(e.target.value)}
                    className="mt-1 w-full px-2.5 py-2 rounded-xl bg-zinc-950 border border-rose-500/40 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="text-[11px] text-zinc-400">Category Tag</label>
                  <input
                    type="text"
                    value={draftTag}
                    onChange={(e) => setDraftTag(e.target.value)}
                    className="mt-1 w-full px-2.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white"
                  />
                </div>
              </div>

              {/* Subtasks */}
              <div className="space-y-1.5 pt-1">
                <label className="text-[11px] text-zinc-400">Checklist</label>
                <div className="space-y-1 max-h-28 overflow-y-auto d5-scroll">
                  {draftSubtasks.map((st) => (
                    <div
                      key={st.id}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs"
                    >
                      <label className="flex items-center gap-2 cursor-pointer flex-1">
                        <input
                          type="checkbox"
                          checked={st.done}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setDraftSubtasks((prev) =>
                              prev.map((item) =>
                                item.id === st.id ? { ...item, done: checked } : item
                              )
                            );
                          }}
                          className="rounded accent-indigo-500"
                        />
                        <span className={st.done ? 'line-through text-zinc-500' : 'text-zinc-200'}>
                          {st.text}
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftSubtasks((prev) => prev.filter((item) => item.id !== st.id))
                        }
                        className="text-zinc-500 hover:text-rose-400"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newSubtaskText}
                    onChange={(e) => setNewSubtaskText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addDraftSubtask();
                      }
                    }}
                    placeholder="Add step..."
                    className="flex-1 px-3 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={addDraftSubtask}
                    className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-zinc-800 flex items-center justify-between">
              {editingTask ? (
                <button
                  type="button"
                  onClick={() => handleDeleteTask(editingTask.id)}
                  className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTaskModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-xl bg-zinc-800 text-xs text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveTask}
                  className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                >
                  Save Work
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}