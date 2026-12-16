import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Check, ClipboardList, Image as ImageIcon, MessageSquare, Pencil, Plus, Search, Send,
  Trash2, Users, X
} from 'lucide-react';
import {
  collection, doc, setDoc, updateDoc, addDoc, onSnapshot, query, where, orderBy,
  limit, serverTimestamp, getDocs
} from 'firebase/firestore';

const MAX_LEN = 4000;
const ONLINE_MS = 150000; // "active now" if the heartbeat is newer than 2.5 minutes
const TYPING_MS = 4500;

const dmId = (a, b) => [a, b].sort().join('_');
const tsMillis = (t) => (t?.toMillis ? t.toMillis() : typeof t === 'number' ? t : 0);
const seenKey = (uid) => `d5-chat-seen-${uid}`;
const isOnline = (p) => p && Date.now() - (p.lastSeen || 0) < ONLINE_MS;

function loadSeen(uid) {
  try { return JSON.parse(localStorage.getItem(seenKey(uid)) || '{}'); } catch { return {}; }
}
function saveSeen(uid, seen) {
  try { localStorage.setItem(seenKey(uid), JSON.stringify(seen)); } catch { /* ignore */ }
}

function fmtTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

// ---------- Presence + directory (name/email only are shared) ----------
export function usePublishDirectory(db, me) {
  useEffect(() => {
    if (!db || !me?.uid) return undefined;
    const beat = () =>
      setDoc(
        doc(db, 'directory', me.uid),
        { name: me.name, email: me.email, avatar: me.avatar, role: me.role, lastSeen: Date.now(), updatedAt: Date.now() },
        { merge: true }
      ).catch((e) => console.error('Directory publish failed:', e));
    beat();
    const t = setInterval(() => { if (!document.hidden) beat(); }, 60000);
    const vis = () => { if (!document.hidden) beat(); };
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [db, me?.uid, me?.name, me?.email, me?.avatar, me?.role]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Admin only: add members who signed up before chat existed to the directory.
export function useAdminDirectoryBackfill(db, me) {
  useEffect(() => {
    if (!db || me?.role !== 'Admin') return;
    getDocs(collection(db, 'users'))
      .then((snap) => Promise.all(snap.docs.map((d) => {
        const u = d.data();
        if (!u.email) return null;
        const name = u.name || u.email.split('@')[0];
        return setDoc(doc(db, 'directory', d.id), {
          name, email: u.email, role: u.role || 'Member',
          avatar: name.split(' ').filter(Boolean).map((x) => x[0]).join('').toUpperCase().slice(0, 2) || 'D',
          updatedAt: Date.now()
        }, { merge: true });
      })))
      .catch((e) => console.error('Directory backfill failed:', e));
  }, [db, me?.role]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ---------- Shared chat state (used by the sidebar badge, bell and the Messages view) ----------
export function useChat(db, me, isViewing) {
  const [people, setPeople] = useState([]);
  const [convs, setConvs] = useState([]);
  const [seen, setSeen] = useState(() => loadSeen(me?.uid));
  const [activeId, setActiveId] = useState(null);
  const [error, setError] = useState('');
  const viewingRef = useRef(isViewing);
  const activeRef = useRef(activeId);
  const lastNotified = useRef(null); // null until the first snapshot has been processed
  viewingRef.current = isViewing;
  activeRef.current = activeId;
  const uid = me?.uid;

  useEffect(() => { setSeen(loadSeen(uid)); lastNotified.current = null; }, [uid]);

  useEffect(() => {
    if (!db || !uid) return undefined;
    return onSnapshot(
      collection(db, 'directory'),
      (snap) => setPeople(snap.docs.map((d) => ({ uid: d.id, ...d.data() })).filter((p) => p.uid !== uid)),
      (e) => setError(e.code === 'permission-denied' ? 'Messaging rules are not deployed yet.' : e.message)
    );
  }, [db, uid]);

  const nameOf = useCallback(
    (u) => (u === uid ? 'You' : people.find((p) => p.uid === u)?.name || 'Member'),
    [people, uid]
  );
  const titleOf = useCallback((c) => {
    if (!c) return '';
    if (c.isGroup) return c.name || 'Group';
    return nameOf(c.members.find((m) => m !== uid));
  }, [nameOf, uid]);

  const markSeen = useCallback((id) => {
    if (!uid) return;
    const next = { ...loadSeen(uid), [id]: Date.now() };
    saveSeen(uid, next);
    setSeen(next);
  }, [uid]);

  useEffect(() => {
    if (!db || !uid) return undefined;
    return onSnapshot(
      query(collection(db, 'conversations'), where('members', 'array-contains', uid)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => tsMillis(b.updatedAt) - tsMillis(a.updatedAt));
        // Desktop alert for new incoming messages (skipped on first load).
        if (lastNotified.current) {
          list.forEach((c) => {
            const t = tsMillis(c.updatedAt);
            const prev = lastNotified.current[c.id] || 0;
            const looking = viewingRef.current && activeRef.current === c.id && !document.hidden;
            if (t > prev && c.lastFrom && c.lastFrom !== uid && !looking
              && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try { new Notification(c.isGroup ? c.name || 'Group' : 'New message', { body: c.lastText || '', tag: c.id }); } catch { /* ignore */ }
            }
          });
        }
        lastNotified.current = Object.fromEntries(list.map((c) => [c.id, tsMillis(c.updatedAt)]));
        setConvs(list);
      },
      (e) => setError(e.message)
    );
  }, [db, uid]);

  // Viewing a conversation marks it read, including messages that arrive while it is open.
  const active = convs.find((c) => c.id === activeId);
  useEffect(() => {
    if (isViewing && activeId) markSeen(activeId);
  }, [isViewing, activeId, active?.updatedAt, markSeen]);

  const unread = useMemo(
    () => convs
      .filter((c) => c.lastFrom && c.lastFrom !== uid && tsMillis(c.updatedAt) > (seen[c.id] || 0)
        && !(isViewing && c.id === activeId))
      .map((c) => ({ id: c.id, title: titleOf(c), text: c.lastText, at: tsMillis(c.updatedAt), isGroup: !!c.isGroup })),
    [convs, seen, uid, isViewing, activeId, titleOf]
  );

  return { people, convs, seen, activeId, setActiveId, error, setError, nameOf, titleOf, markSeen, unread };
}

// ---------- UI pieces ----------
function Avatar({ name, size = 'w-8 h-8', group, online }) {
  const initials = (name || '?').split(' ').filter(Boolean).map((p) => p[0]).join('').toUpperCase().slice(0, 2);
  return (
    <div className="relative shrink-0">
      <div className={`${size} rounded-full bg-indigo-600/20 border border-indigo-500/30 text-indigo-300 text-[11px] font-semibold flex items-center justify-center`}>
        {group ? <Users className="w-3.5 h-3.5" /> : initials}
      </div>
      {online && <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-zinc-950" title="Active now" />}
    </div>
  );
}

function InviteButton() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked */ }
  };
  return (
    <button onClick={copy} className="w-full py-2 rounded-lg border border-zinc-700 hover:bg-zinc-800 text-xs text-zinc-200">
      {copied ? 'Link copied!' : 'Copy invite link for teammates'}
    </button>
  );
}

// Downscale a photo to a small JPEG data URL so it can live inside the message document.
function compressImage(file, maxSide = 1100) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      let q = 0.75;
      let out = canvas.toDataURL('image/jpeg', q);
      while (out.length > 650000 && q > 0.3) { q -= 0.1; out = canvas.toDataURL('image/jpeg', q); }
      out.length > 690000 ? reject(new Error('Image is too large.')) : resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image.')); };
    img.src = url;
  });
}

export default function Messages({ db, me, chat, tasks = [], pendingOpen, onPendingHandled, onOpenTask }) {
  const { people, convs, seen, activeId, setActiveId, error, setError, nameOf, titleOf } = chat;
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [search, setSearch] = useState('');
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupPick, setGroupPick] = useState([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const endRef = useRef(null);
  const fileRef = useRef(null);
  const lastTyping = useRef(0);

  const active = convs.find((c) => c.id === activeId);

  useEffect(() => {
    setMessages([]); setEditingId(null); setDraft(''); setShareOpen(false);
    if (!db || !activeId) return undefined;
    return onSnapshot(
      query(collection(db, 'conversations', activeId, 'messages'), orderBy('createdAt', 'asc'), limit(300)),
      (snap) => setMessages(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (e) => setError(e.message)
    );
  }, [db, activeId, setError]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages.length, activeId]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 2000); return () => clearInterval(t); }, []);

  async function openDm(person) {
    setError('');
    const id = dmId(me.uid, person.uid);
    try {
      if (!convs.some((c) => c.id === id)) {
        await setDoc(doc(db, 'conversations', id), {
          members: [me.uid, person.uid], isGroup: false, createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(), lastText: '', lastFrom: ''
        });
      }
      setActiveId(id);
      setSearch('');
    } catch (e) { setError(e.message); }
  }

  // "Message" buttons elsewhere in the app ask us to open a chat with someone.
  useEffect(() => {
    if (!pendingOpen) return;
    const person = people.find((p) => p.uid === pendingOpen);
    if (person) { openDm(person); onPendingHandled?.(); }
  }, [pendingOpen, people]); // eslint-disable-line react-hooks/exhaustive-deps

  async function createGroup() {
    const name = groupName.trim();
    if (!name || groupPick.length < 1) return;
    setError('');
    try {
      const ref = doc(collection(db, 'conversations'));
      await setDoc(ref, {
        members: [me.uid, ...groupPick], isGroup: true, name, createdBy: me.uid,
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(), lastText: '', lastFrom: ''
      });
      setActiveId(ref.id);
      setGroupOpen(false); setGroupName(''); setGroupPick([]);
    } catch (e) { setError(e.message); }
  }

  async function post(extra, preview) {
    await addDoc(collection(db, 'conversations', activeId, 'messages'), {
      from: me.uid, createdAt: serverTimestamp(), ...extra
    });
    await updateDoc(doc(db, 'conversations', activeId), {
      lastText: preview.slice(0, 120), lastFrom: me.uid, updatedAt: serverTimestamp(), [`typing_${me.uid}`]: 0
    });
  }

  async function send(e) {
    e.preventDefault();
    const text = draft.trim().slice(0, MAX_LEN);
    if (!text || !activeId) return;
    setDraft('');
    try {
      if (editingId) {
        const id = editingId;
        setEditingId(null);
        await updateDoc(doc(db, 'conversations', activeId, 'messages', id), { text, edited: true });
      } else {
        await post({ text }, text);
      }
    } catch (err) { setDraft(text); setError(err.message); }
  }

  async function deleteMessage(m) {
    if (!window.confirm('Delete this message for everyone?')) return;
    try { await updateDoc(doc(db, 'conversations', activeId, 'messages', m.id), { text: 'Message deleted', deleted: true }); }
    catch (err) { setError(err.message); }
  }

  async function sendImage(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeId) return;
    if (!file.type.startsWith('image/')) { setError('Only images can be shared for now.'); return; }
    try {
      const image = await compressImage(file);
      await post({ text: '📷 Photo', image }, '📷 Photo');
    } catch (err) { setError(err.message); }
  }

  async function shareTask(t) {
    setShareOpen(false);
    try {
      await post(
        { text: `Shared a task: ${t.title}`, task: { id: t.id, title: t.title, status: t.status, deadline: t.deadline || '', workspaceId: t.workspaceId || '' } },
        `📋 ${t.title}`
      );
    } catch (err) { setError(err.message); }
  }

  function onDraftChange(v) {
    setDraft(v);
    const t = Date.now();
    if (v && activeId && t - lastTyping.current > 3000) {
      lastTyping.current = t;
      updateDoc(doc(db, 'conversations', activeId), { [`typing_${me.uid}`]: t }).catch(() => {});
    }
  }

  const q = search.trim().toLowerCase();
  const matches = useMemo(
    () => (q ? people.filter((p) => `${p.name} ${p.email}`.toLowerCase().includes(q)) : []),
    [people, q]
  );
  const typers = active
    ? Object.entries(active).filter(([k, v]) => k.startsWith('typing_') && k !== `typing_${me.uid}` && now - v < TYPING_MS)
        .map(([k]) => nameOf(k.slice(7)))
    : [];
  const otherPerson = active && !active.isGroup ? people.find((p) => p.uid === active.members.find((m) => m !== me.uid)) : null;
  const shareable = tasks.filter((t) => t.status !== 'done').slice(0, 40);

  return (
    <main className="flex-1 flex min-h-0 h-[calc(100dvh-8.5rem)] md:h-[calc(100dvh-4rem)]">
      {/* Left: people + conversations */}
      <aside className={`${activeId ? 'hidden md:flex' : 'flex'} w-full md:w-80 shrink-0 flex-col border-r border-zinc-800 bg-zinc-950`}>
        <div className="p-3 space-y-2 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Find a teammate…" aria-label="Find a teammate"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg pl-8 pr-2 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <button onClick={() => setGroupOpen(true)} title="New group" aria-label="New group"
              className="p-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white">
              <Plus className="w-4 h-4" />
            </button>
          </div>
          {error && <p role="alert" className="text-[11px] text-red-400">{error}</p>}
        </div>

        <div className="flex-1 overflow-y-auto">
          {q ? (
            matches.length ? matches.map((p) => (
              <button key={p.uid} onClick={() => openDm(p)}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-zinc-900 text-left">
                <Avatar name={p.name} online={isOnline(p)} />
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-white truncate">{p.name}</span>
                  <span className="block text-[11px] text-zinc-500 truncate">{p.email}</span>
                </span>
              </button>
            )) : <p className="p-4 text-xs text-zinc-500">No one found. Teammates appear here after they sign in once.</p>
          ) : convs.length ? convs.map((c) => {
            const unread = c.lastFrom && c.lastFrom !== me.uid && tsMillis(c.updatedAt) > (seen[c.id] || 0) && c.id !== activeId;
            const other = !c.isGroup && people.find((p) => p.uid === c.members.find((m) => m !== me.uid));
            return (
              <button key={c.id} onClick={() => setActiveId(c.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-zinc-900 ${c.id === activeId ? 'bg-zinc-900' : ''}`}>
                <Avatar name={titleOf(c)} group={c.isGroup} online={isOnline(other)} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className={`text-xs truncate ${unread ? 'font-semibold text-white' : 'font-medium text-zinc-200'}`}>{titleOf(c)}</span>
                    <span className="text-[10px] text-zinc-500 shrink-0">{fmtTime(tsMillis(c.updatedAt))}</span>
                  </span>
                  <span className={`block text-[11px] truncate ${unread ? 'text-zinc-200' : 'text-zinc-500'}`}>
                    {c.lastText ? `${c.lastFrom === me.uid ? 'You: ' : c.isGroup ? nameOf(c.lastFrom) + ': ' : ''}${c.lastText}` : 'No messages yet'}
                  </span>
                </span>
                {unread && <span className="w-2 h-2 rounded-full bg-indigo-500 shrink-0" aria-label="Unread" />}
              </button>
            );
          }) : (
            <div className="p-6 text-center text-xs text-zinc-500 space-y-3">
              <MessageSquare className="w-6 h-6 mx-auto text-zinc-600" />
              <p>{people.length
                ? 'No conversations yet. Search for a teammate above to start chatting, or tap + to make a group.'
                : 'No teammates here yet. People appear after they sign in once. Send them the invite link.'}</p>
              {!people.length && <InviteButton />}
            </div>
          )}
        </div>
      </aside>

      {/* Right: thread */}
      <section className={`${activeId ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 flex-col`}>
        {active ? (
          <>
            <header className="flex items-center gap-3 px-4 py-3 border-b border-zinc-800">
              <button onClick={() => setActiveId(null)} className="md:hidden p-1 text-zinc-400" aria-label="Back to conversations">
                <ArrowLeft className="w-4 h-4" />
              </button>
              <Avatar name={titleOf(active)} group={active.isGroup} online={isOnline(otherPerson)} />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-white truncate">{titleOf(active)}</h2>
                <p className="text-[11px] text-zinc-500 truncate">
                  {active.isGroup
                    ? active.members.map(nameOf).join(', ')
                    : isOnline(otherPerson) ? 'Active now' : otherPerson?.lastSeen ? `Last seen ${fmtTime(otherPerson.lastSeen)}` : 'Offline'}
                </p>
              </div>
            </header>
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
              {messages.length === 0 && <p className="text-xs text-zinc-500 text-center pt-8">Say hello 👋</p>}
              {messages.map((m) => {
                const mine = m.from === me.uid;
                return (
                  <div key={m.id} className={`group flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-xs ${mine ? 'bg-indigo-600 text-white rounded-br-sm' : 'bg-zinc-900 border border-zinc-800 text-zinc-200 rounded-bl-sm'}`}>
                      {active.isGroup && !mine && <p className="text-[10px] font-semibold text-indigo-300 mb-0.5">{nameOf(m.from)}</p>}
                      {m.deleted ? (
                        <p className="italic opacity-70">This message was deleted</p>
                      ) : (
                        <>
                          {m.image && <img src={m.image} alt="Shared photo" className="rounded-lg max-h-60 mb-1" />}
                          {m.task ? (
                            <button onClick={() => onOpenTask?.(m.task)} className="w-full text-left rounded-lg bg-black/25 border border-white/10 p-2 space-y-0.5 hover:bg-black/40">
                              <span className="flex items-center gap-1 text-[10px] opacity-70"><ClipboardList className="w-3 h-3" /> Task · {m.task.status}</span>
                              <span className="block font-semibold">{m.task.title}</span>
                              {m.task.deadline && <span className="block text-[10px] opacity-70">Due {m.task.deadline}</span>}
                            </button>
                          ) : !m.image && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                        </>
                      )}
                      <div className={`flex items-center gap-2 mt-1 text-[10px] ${mine ? 'text-indigo-200' : 'text-zinc-500'}`}>
                        <span>{fmtTime(tsMillis(m.createdAt) || Date.now())}{m.edited && !m.deleted ? ' · edited' : ''}</span>
                        {mine && !m.deleted && (
                          <span className="flex gap-1.5 opacity-60 group-hover:opacity-100 focus-within:opacity-100">
                            {!m.image && !m.task && (
                              <button aria-label="Edit message" title="Edit" onClick={() => { setEditingId(m.id); setDraft(m.text); }}>
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                            <button aria-label="Delete message" title="Delete" onClick={() => deleteMessage(m)}>
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>

            {typers.length > 0 && (
              <p className="px-4 pb-1 text-[11px] text-zinc-400 animate-pulse">{typers.join(', ')} {typers.length > 1 ? 'are' : 'is'} typing…</p>
            )}
            {editingId && (
              <div className="px-4 py-1.5 text-[11px] text-amber-300 bg-amber-500/10 flex items-center justify-between">
                Editing message
                <button onClick={() => { setEditingId(null); setDraft(''); }} aria-label="Cancel edit"><X className="w-3 h-3" /></button>
              </div>
            )}
            <form onSubmit={send} className="p-3 border-t border-zinc-800 flex items-center gap-2 relative">
              {shareOpen && (
                <div className="absolute bottom-full left-3 mb-2 w-72 max-h-60 overflow-y-auto rounded-xl bg-zinc-900 border border-zinc-700 shadow-2xl z-10">
                  <p className="px-3 py-2 text-[11px] text-zinc-400 border-b border-zinc-800">Share a task in this chat</p>
                  {shareable.length ? shareable.map((t) => (
                    <button type="button" key={t.id} onClick={() => shareTask(t)}
                      className="w-full text-left px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-800 truncate">{t.title}</button>
                  )) : <p className="px-3 py-3 text-xs text-zinc-500">No open tasks to share.</p>}
                </div>
              )}
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={sendImage} />
              <button type="button" onClick={() => fileRef.current?.click()} aria-label="Send a photo" title="Send a photo"
                className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900"><ImageIcon className="w-4 h-4" /></button>
              <button type="button" onClick={() => setShareOpen((o) => !o)} aria-label="Share a task" title="Share a task"
                className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900"><ClipboardList className="w-4 h-4" /></button>
              <input
                value={draft} onChange={(e) => onDraftChange(e.target.value)} maxLength={MAX_LEN}
                placeholder="Type a message" aria-label="Message"
                className="flex-1 min-w-0 bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
              />
              <button type="submit" disabled={!draft.trim()} aria-label={editingId ? 'Save edit' : 'Send'}
                className="p-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white">
                {editingId ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs text-zinc-500">Select a conversation</div>
        )}
      </section>

      {/* New group modal */}
      {groupOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-label="New group" className="bg-zinc-900 border border-zinc-800 rounded-2xl max-w-sm w-full p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">New group</h3>
              <button onClick={() => setGroupOpen(false)} aria-label="Close"><X className="w-4 h-4 text-zinc-400" /></button>
            </div>
            <input value={groupName} onChange={(e) => setGroupName(e.target.value)} maxLength={60}
              placeholder="Group name" aria-label="Group name"
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500" />
            <div className="max-h-48 overflow-y-auto space-y-1">
              {people.length === 0 && <p className="text-xs text-zinc-500">No teammates yet. They appear after signing in once.</p>}
              {people.map((p) => (
                <label key={p.uid} className="flex items-center gap-2 text-xs text-zinc-200 px-1 py-1 cursor-pointer">
                  <input type="checkbox" checked={groupPick.includes(p.uid)}
                    onChange={(e) => setGroupPick((g) => (e.target.checked ? [...g, p.uid] : g.filter((x) => x !== p.uid)))} />
                  {p.name} <span className="text-zinc-500">{p.email}</span>
                </label>
              ))}
            </div>
            {people.length === 0 && <InviteButton />}
            <button onClick={createGroup} disabled={!groupName.trim() || !groupPick.length}
              className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-xs font-semibold text-white">
              Create group
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
