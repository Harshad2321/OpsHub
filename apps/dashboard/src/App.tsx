import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Activity as ActivityIcon, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, CalendarDays,
  Check, ChevronDown, CircleDot, ClipboardList, Clock3, Grid2X2, Layers3, LogOut, Menu, Plus,
  Radio, Search, Settings2, ShieldCheck, Workflow, X,
} from 'lucide-react';
import { io } from 'socket.io-client';
import {
  api, ApiError, dueLabel, initials, loadSession, priorities, sessionKey, stageNames, stages, timestamp,
} from './api';
import type { Activity, Board, Overview, Session, Stage, Task, User } from './api';
import { Dialog } from './Dialog';

type View = 'board' | 'activity' | 'insights';
type Editor = { type: 'task'; task?: Task; stage?: Stage } | { type: 'board'; board?: Board };
const socketOrigin = import.meta.env.VITE_SOCKET_ORIGIN || window.location.origin;

function Brand() {
  return <a href="/app/" className="brand"><img src="/app/mark.svg" alt="" /><span>Ops<span>Hub</span></span></a>;
}

function Entry({ onSession }: { onSession: (session: Session) => void }) {
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      onSession(await api<Session>(`/api/auth/${signup ? 'signup' : 'login'}`, undefined, {
        method: 'POST', body: JSON.stringify(Object.fromEntries(form)),
      }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not sign in.');
    } finally { setBusy(false); }
  }

  return <main className="entry">
    <section className="entry-aside">
      <Brand />
      <div className="entry-intro">
        <div className="entry-icon"><Workflow size={29} /></div>
        <h1>Operations,<br />in sync.</h1>
        <p>Coordinate work across your team, follow changes as they happen, and see what’s getting done.</p>
      </div>
      <div className="entry-footer"><Radio size={16} /> Real-time operations workspace</div>
    </section>
    <section className="entry-content">
      <form onSubmit={submit} className="entry-form">
        <h2>{signup ? 'Join the workspace' : 'Sign in to OpsHub'}</h2>
        <p>{signup ? 'Create a member account to start working with your team.' : 'Enter your workspace credentials to continue.'}</p>
        {signup && <label>Display name<input name="displayName" autoComplete="name" required maxLength={80} /></label>}
        <label>Email address<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} required minLength={signup ? 12 : undefined} maxLength={72} /></label>
        {signup && <label>Invite code <span className="muted">(if required)</span><input name="inviteCode" maxLength={256} /></label>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary entry-submit" disabled={busy}>{busy ? 'Working…' : signup ? 'Create account' : 'Sign in'}<ArrowRight size={17} /></button>
        <p className="entry-toggle">{signup ? 'Already have an account?' : 'New to OpsHub?'}{' '}
          <button className="text-button" type="button" onClick={() => { setSignup(!signup); setError(''); }}>
            {signup ? 'Sign in' : 'Create an account'}
          </button>
        </p>
      </form>
    </section>
  </main>;
}

function ActivityList({ events, compact = false }: { events: Activity[]; compact?: boolean }) {
  return events.length ? <ol className="event-list">
    {events.slice(0, compact ? 6 : undefined).map(event =>
      <li key={event._id}>
        <span className="event-icon"><ActivityIcon size={15} /></span>
        <div><strong>{event.label}</strong><span>{event.action.replace('.', ' ')}{event.actorName ? ` · ${event.actorName}` : ''}</span>
          <time dateTime={event.createdAt}>{timestamp(event.createdAt)}</time>
        </div>
      </li>)}
  </ol> : <p className="empty-copy">Changes to boards and tasks will appear here.</p>;
}

function Summary({ tasks }: { tasks: Task[] }) {
  const values = [
    { label: 'Total tasks', value: tasks.length, icon: ClipboardList, tone: 'violet' },
    { label: 'In progress', value: tasks.filter(task => task.status === 'in_progress').length, icon: CircleDot, tone: 'blue' },
    { label: 'Completed', value: tasks.filter(task => task.status === 'completed').length, icon: Check, tone: 'green' },
    { label: 'Overdue', value: tasks.filter(task => task.status !== 'completed' && task.dueOn && task.dueOn < new Date().toISOString().slice(0, 10)).length, icon: Clock3, tone: 'orange' },
  ];
  return <section className="summary-grid" aria-label="Board summary">{values.map(({ label, value, icon: Icon, tone }) =>
    <div className="summary-card" key={label}><div><p>{label}</p><strong>{value}</strong></div><span className={`metric-icon ${tone}`}><Icon size={19} /></span></div>
  )}</section>;
}

function Insights({ data }: { data: Overview | null }) {
  if (!data) return <div className="panel empty-copy">Workspace metrics are loading…</div>;
  const maximum = Math.max(1, ...data.daily.map(day => day.completed));
  return <section className="insights">
    <div className="summary-grid">
      {[
        ['Completion rate', `${data.completionRate}%`],
        ['Average time to close', data.averageCloseHours === null ? '—' : `${data.averageCloseHours} h`],
        ['Completed this week', data.velocity],
        ['Active users', data.activeUsers],
      ].map(([label, value]) => <div className="summary-card" key={label}><div><p>{label}</p><strong>{value}</strong></div><span className="metric-icon blue"><BarChart3 size={19} /></span></div>)}
    </div>
    <div className="panel chart-panel">
      <h2>Team velocity</h2><p className="muted">Completed tasks over the last seven UTC days</p>
      <div className="chart" role="list" aria-label="Daily completed tasks">{data.daily.map(day =>
        <div key={day.date} role="listitem" className="chart-column">
          <strong>{day.completed}</strong>
          <div className="chart-bar" style={{ height: `${Math.max(2, day.completed / maximum * 140)}px` }} />
          <span>{dueLabel(day.date)}</span>
        </div>
      )}</div>
      <p className="muted">Updated {timestamp(data.asOf)}</p>
    </div>
  </section>;
}

function Workspace({ session, onExit }: { session: Session; onExit: () => void }) {
  const { token, user } = session;
  const [boards, setBoards] = useState<Board[]>([]);
  const [selected, setSelected] = useState<string | null>(sessionStorage.getItem('opshub.board'));
  const [tasks, setTasks] = useState<Task[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [view, setView] = useState<View>('board');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [archive, setArchive] = useState(false);
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState('');
  const [live, setLive] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [editorError, setEditorError] = useState('');
  const [busy, setBusy] = useState(false);
  const [drop, setDrop] = useState<Stage | null>(null);
  const canManage = user.role === 'admin' || user.role === 'manager';
  const board = boards.find(item => item._id === selected) ?? boards[0];

  const report = useCallback((failure: unknown) => {
    if (failure instanceof ApiError && failure.status === 401) { onExit(); return; }
    setError(failure instanceof Error ? failure.message : 'Workspace could not be loaded.');
  }, [onExit]);

  useEffect(() => {
    let disposed = false;
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const [nextBoards, events] = await Promise.all([
          api<Board[]>('/api/work/boards', token, { signal }),
          api<Activity[]>('/api/work/activity', token, { signal }),
        ]);
        const current = nextBoards.find(item => item._id === selected) ?? nextBoards[0];
        const nextTasks = current ? await api<Task[]>(`/api/work/boards/${current._id}/tasks`, token, { signal }) : [];
        if (disposed || signal.aborted) return;
        setBoards(nextBoards); setActivity(events); setTasks(nextTasks); setLoaded(true); setError('');
        if (view === 'insights') {
          const stats = await api<Overview>('/api/analytics/overview', token, { signal });
          if (!disposed && !signal.aborted) setOverview(stats);
        }
      } catch (failure) { if (!disposed && !signal.aborted) report(failure); }
    };
    const schedule = () => { clearTimeout(timer); timer = setTimeout(refresh, 200); };
    const socket = io(socketOrigin, { auth: { token }, transports: ['websocket'] });
    socket.on('connect', () => { setLive(true); schedule(); });
    socket.on('disconnect', () => setLive(false));
    socket.on('connect_error', () => setLive(false));
    socket.on('workspace:changed', schedule);
    window.addEventListener('opshub:refresh', schedule);
    const poll = setInterval(refresh, 30_000);
    void refresh();
    return () => {
      disposed = true;
      controller?.abort();
      clearInterval(poll);
      clearTimeout(timer);
      window.removeEventListener('opshub:refresh', schedule);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [token, selected, report, view]);

  function chooseBoard(id: string) {
    sessionStorage.setItem('opshub.board', id);
    setSelected(id);
    setView('board');
  }

  function refresh() { window.dispatchEvent(new Event('opshub:refresh')); }

  function open(next: Editor) {
    setEditorError(''); setArchive(false); setEditor(next);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    setBusy(true); setEditorError('');
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (editor.type === 'board') {
        const item = await api<Board>(`/api/work/boards${editor.board ? '/' + editor.board._id : ''}`, token, {
          method: editor.board ? 'PATCH' : 'POST', body: JSON.stringify(fields),
        });
        chooseBoard(item._id);
      } else {
        const path = editor.task ? `/api/work/tasks/${editor.task._id}` : `/api/work/boards/${board?._id}/tasks`;
        await api(path, token, {
          method: editor.task ? 'PATCH' : 'POST', body: JSON.stringify({ ...fields, dueOn: fields.dueOn || null }),
        });
      }
      setEditor(null); refresh();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) onExit();
      else setEditorError(failure instanceof Error ? failure.message : 'Save failed.');
    } finally { setBusy(false); }
  }

  async function remove() {
    if (!editor || busy) return;
    const item = editor.type === 'board' ? editor.board : editor.task;
    if (!item) return;
    setBusy(true); setEditorError('');
    try {
      await api(`/api/work/${editor.type === 'board' ? 'boards' : 'tasks'}/${item._id}`, token, { method: 'DELETE' });
      setEditor(null); refresh();
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) onExit();
      else setEditorError(failure instanceof Error ? failure.message : 'Archive failed.');
    } finally { setBusy(false); }
  }

  async function move(id: string, stage: Stage) {
    if (tasks.find(task => task._id === id)?.status === stage) return;
    try {
      const updated = await api<Task>(`/api/work/tasks/${id}`, token, {
        method: 'PATCH', body: JSON.stringify({ status: stage }),
      });
      setTasks(current => current.map(task => task._id === id ? updated : task));
      refresh();
    } catch (failure) { report(failure); }
  }

  const boardTasks = tasks.filter(task => task.boardId === board?._id);
  const filtered = boardTasks.filter(task => (!priority || task.priority === priority) &&
    `${task.title} ${task.owner} ${task.description}`.toLowerCase().includes(search.trim().toLowerCase()));
  const heading = view === 'board' ? board?.name ?? 'Task boards' : view === 'activity' ? 'Workspace activity' : 'Team insights';

  return <div className="shell">
    {mobile && <button className="nav-overlay" aria-label="Close navigation" onClick={() => setMobile(false)} />}
    <aside className={`sidebar ${mobile ? 'is-open' : ''}`}>
      <Brand />
      <div className="workspace-tag"><span><Layers3 size={17} /></span><div>Operations workspace<small>Team workspace</small></div></div>
      <nav aria-label="Workspace">
        <p>Workspace</p>
        {([
          ['board', Grid2X2, 'Task boards'], ['activity', ActivityIcon, 'Activity'], ['insights', BarChart3, 'Insights'],
        ] as const).map(([id, Icon, label]) =>
          <button key={id} aria-current={view === id ? 'page' : undefined} onClick={() => { setView(id); setMobile(false); }}>
            <Icon size={17} />{label}
          </button>)}
        <p>Tools</p>
        {user.role === 'admin' && <a href="/admin/"><ShieldCheck size={17} />Administration<ArrowUpRight className="nav-arrow" size={14} /></a>}
        <a href="/widget/"><Radio size={17} />Status widget<ArrowUpRight className="nav-arrow" size={14} /></a>
      </nav>
      <div className="profile">
        <span className="avatar">{initials(user.displayName)}</span>
        <div><strong>{user.displayName}</strong><small>{user.role}</small></div>
        <button className="icon-button" onClick={onExit} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button>
      </div>
    </aside>

    <main className="main">
      <header className="topbar">
        <div className="breadcrumbs">
          <button className="icon-button mobile-menu" onClick={() => setMobile(!mobile)} aria-label="Open navigation"><Menu size={21} /></button>
          <span>Workspace</span><span aria-hidden="true">/</span><strong>{view === 'board' ? 'Task boards' : view === 'activity' ? 'Activity' : 'Insights'}</strong>
        </div>
        <div className={`connection ${live ? 'live' : ''}`}><span />{live ? 'Live sync' : 'Reconnecting'}</div>
      </header>

      <div className="content">
        <div className="page-heading">
          <div><h1>{heading}</h1><p>{view === 'board' ? board?.description || 'Prioritize and track your team’s operations work.' :
            view === 'activity' ? 'Recent changes across your team’s boards.' : 'Track completion, cycle time, and team velocity.'}</p></div>
          {view === 'board' && board && <button className="button primary" onClick={() => open({ type: 'task' })}><Plus size={18} />New task</button>}
        </div>
        {error && <p className="error notice" role="alert">{error}</p>}
        {view === 'insights' && <Insights data={overview} />}
        {view === 'activity' && <section className="panel activity-page"><h2>Recent changes</h2><ActivityList events={activity} /></section>}
        {view === 'board' && <>
          <Summary tasks={boardTasks} />
          <div className="work-layout">
            <section className="board-area" aria-label="Task board">
              <div className="board-toolbar">
                <div className="board-picker">
                  <label className="select-wrap"><Layers3 size={16} /><select aria-label="Select board" value={board?._id ?? ''} onChange={event => chooseBoard(event.target.value)}>
                    {!board && <option value="">No boards</option>}
                    {boards.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}
                  </select><ChevronDown size={13} /></label>
                  {canManage && <button className="icon-button bordered" onClick={() => open({ type: 'board' })} aria-label="New board" title="New board"><Plus size={17} /></button>}
                  {canManage && board && <button className="icon-button bordered" onClick={() => open({ type: 'board', board })} aria-label="Edit board" title="Edit board"><Settings2 size={16} /></button>}
                </div>
                {board && <div className="filters">
                  <label className="search"><Search size={16} /><input placeholder="Search tasks" aria-label="Search tasks" value={search} onChange={event => setSearch(event.target.value)} /></label>
                  <label className="select-wrap priority-filter"><select aria-label="Filter by priority" value={priority} onChange={event => setPriority(event.target.value)}>
                    <option value="">All priorities</option>{priorities.map(value => <option key={value} value={value}>{value}</option>)}
                  </select><ChevronDown size={13} /></label>
                </div>}
              </div>
              {board ? <div className="lanes">{stages.map(stage => {
                const cards = filtered.filter(task => task.status === stage);
                return <section key={stage} className={`lane ${drop === stage ? 'drop' : ''}`}
                  onDragOver={event => { event.preventDefault(); setDrop(stage); }}
                  onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDrop(null); }}
                  onDrop={event => { event.preventDefault(); setDrop(null); const id = event.dataTransfer.getData('text/opshub-task'); if (id) void move(id, stage); }}>
                  <div className="lane-title"><span className={`stage-dot ${stage}`} /><h3>{stageNames[stage]}</h3><span className="count">{cards.length}</span></div>
                  <div className="cards">{cards.map(task =>
                    <button className="task-card" key={task._id} draggable
                      onDragStart={event => { event.dataTransfer.setData('text/opshub-task', task._id); event.dataTransfer.effectAllowed = 'move'; }}
                      onDragEnd={() => setDrop(null)} onClick={() => open({ type: 'task', task })}>
                      <span className={`priority ${task.priority}`}><span />{task.priority}</span>
                      <strong>{task.title}</strong>
                      {task.description && <span className="task-description">{task.description}</span>}
                      <span className="task-meta">
                        <span title={task.owner || 'Unassigned'} className="task-owner">{task.owner ? <><span className="mini-avatar">{initials(task.owner)}</span><span>{task.owner}</span></> : 'Unassigned'}</span>
                        {task.dueOn && <span title={task.dueOn}><CalendarDays size={13} />{dueLabel(task.dueOn)}</span>}
                      </span>
                    </button>
                  )}</div>
                  <button className="lane-add" aria-label={`Add task to ${stageNames[stage]}`} onClick={() => open({ type: 'task', stage })}><Plus size={15} /> Add task</button>
                </section>;
              })}</div> : <div className="panel empty-copy">{!loaded ? 'Loading your boards…' : canManage ? 'Create a board to organize your first tasks.' : 'Ask a manager to create a board for your team.'}</div>}
            </section>
            <aside className="panel feed">
              <div className="feed-heading"><span className="metric-icon violet"><ActivityIcon size={17} /></span><div><h2>Live activity</h2><p>Recent workspace changes</p></div></div>
              <ActivityList events={activity} compact />
              {activity.length > 0 && <button onClick={() => setView('activity')} className="feed-link">View all activity <ArrowDownRight size={15} /></button>}
            </aside>
          </div>
        </>}
      </div>
    </main>
    {editor && <Dialog onClose={() => { if (!busy) setEditor(null); }}>
      <div className="dialog-heading"><h2>{editor.type === 'board' ? editor.board ? 'Edit board' : 'New board' : editor.task ? 'Edit task' : 'New task'}</h2>
        <button className="icon-button" aria-label="Close dialog" disabled={busy} onClick={() => setEditor(null)}><X size={21} /></button>
      </div>
      <form onSubmit={save} className="edit-form">
        {editor.type === 'board' ? <>
          <label>Board name<input name="name" required maxLength={70} defaultValue={editor.board?.name} /></label>
          <label>Description<textarea name="description" rows={3} maxLength={300} defaultValue={editor.board?.description} /></label>
        </> : <>
          <label>Task title<input name="title" required maxLength={120} defaultValue={editor.task?.title} /></label>
          <label>Description<textarea name="description" rows={3} maxLength={3000} defaultValue={editor.task?.description} /></label>
          <div className="form-grid">
            <label>Stage<select aria-label="Stage" name="status" defaultValue={editor.task?.status ?? editor.stage ?? 'queued'}>{stages.map(stage => <option key={stage} value={stage}>{stageNames[stage]}</option>)}</select></label>
            <label>Priority<select aria-label="Priority" name="priority" defaultValue={editor.task?.priority ?? 'medium'}>{priorities.map(value => <option value={value} key={value}>{value}</option>)}</select></label>
            <label>Owner<input name="owner" maxLength={80} defaultValue={editor.task?.owner} /></label>
            <label>Due date<input type="date" name="dueOn" defaultValue={editor.task?.dueOn ?? ''} /></label>
          </div>
        </>}
        {editorError && <p className="error" role="alert">{editorError}</p>}
        {archive ? <div className="archive-confirm"><p>Archive this {editor.type}{editor.type === 'board' ? ' and all its tasks' : ''}?</p>
          <button type="button" className="button" onClick={() => setArchive(false)} disabled={busy}>Keep {editor.type}</button>
          <button type="button" className="button danger" onClick={remove} disabled={busy}>Confirm archive</button>
        </div> : <div className="dialog-actions">
          {canManage && (editor.type === 'board' ? editor.board : editor.task) &&
            <button type="button" className="text-button archive" onClick={() => setArchive(true)} disabled={busy}>Archive {editor.type}</button>}
          <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save ' + editor.type}</button>
        </div>}
      </form>
    </Dialog>}
  </div>;
}

export function App() {
  const [session, setSession] = useState(loadSession);
  const token = session?.token;
  const onExit = useCallback(() => {
    sessionStorage.removeItem(sessionKey);
    setSession(null);
  }, []);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void api<User>('/api/auth/me', token, { signal: controller.signal }).then(user => {
      if (!controller.signal.aborted) {
        setSession(current => current ? { ...current, user } : null);
      }
    }).catch(error => { if (error instanceof ApiError && error.status === 401) onExit(); });
    return () => controller.abort();
  }, [token, onExit]);

  function onSession(next: Session) {
    sessionStorage.setItem(sessionKey, JSON.stringify(next));
    setSession(next);
  }
  return session ? <Workspace session={session} onExit={onExit} /> : <Entry onSession={onSession} />;
}
