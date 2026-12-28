import { DatePipe } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { bootstrapApplication } from '@angular/platform-browser';
import { descriptions, filterUsers, roles } from './access';
import type { Event, Role, Session, User } from './access';

const sessionKey = 'opshub.session';

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

@Component({
  selector: 'ops-admin',
  imports: [FormsModule, DatePipe],
  templateUrl: './admin.html',
})
class Admin implements OnInit, OnDestroy {
  readonly roles = roles;
  readonly descriptions = descriptions;
  readonly user = signal<User | null>(null);
  readonly tab = signal<'users' | 'roles' | 'audit'>('users');
  readonly users = signal<User[]>([]);
  readonly events = signal<Event[]>([]);
  readonly search = signal('');
  readonly role = signal<Role | ''>('');
  readonly filtered = computed(() => filterUsers(this.users(), this.search(), this.role()));
  readonly error = signal('');
  readonly message = signal('');
  readonly busy = signal(false);
  readonly editing = signal<User | null>(null);
  readonly loading = signal(true);
  readonly hasMore = signal(false);
  email = '';
  password = '';
  editName = '';
  editRole: Role = 'member';
  editActive = true;
  private token: string | null = null;
  private refresh?: ReturnType<typeof setInterval>;

  ngOnInit() {
    try {
      const session: Session | null = JSON.parse(sessionStorage.getItem(sessionKey) ?? 'null');
      this.token = session?.token ?? null;
    } catch { this.token = null; }
    if (this.token) {
      void this.verify();
    } else {
      this.loading.set(false);
    }
    this.refresh = setInterval(() => {
      if (this.tab() === 'audit' && this.user()?.role === 'admin' && !this.busy()) void this.loadAudit();
    }, 12_000);
  }

  ngOnDestroy() { clearInterval(this.refresh); }

  async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers);
    if (this.token) headers.set('Authorization', 'Bearer ' + this.token);
    if (options.body) headers.set('Content-Type', 'application/json');
    const response = await fetch(path, { ...options, headers });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new RequestError(response.status, payload.message || (response.status === 403
        ? 'Administrator access is required.' : 'The request could not be completed.'));
    }
    return response.json();
  }

  async verify() {
    try {
      this.user.set(await this.request<User>('/api/auth/me'));
      if (this.user()?.role === 'admin') await this.loadUsers();
    } catch (error) { this.report(error); }
    finally { this.loading.set(false); }
  }

  async signIn() {
    this.error.set('');
    this.busy.set(true);
    try {
      const session = await this.request<Session>('/api/auth/login', {
        method: 'POST', body: JSON.stringify({ email: this.email, password: this.password }),
      });
      this.token = session.token;
      this.password = '';
      sessionStorage.setItem(sessionKey, JSON.stringify(session));
      this.user.set(session.user);
      if (session.user.role === 'admin') await this.loadUsers();
    } catch (error) { this.report(error); }
    finally { this.busy.set(false); }
  }

  signOut() {
    this.token = null;
    this.user.set(null);
    this.users.set([]);
    this.events.set([]);
    this.editing.set(null);
    this.tab.set('users');
    this.error.set('');
    this.message.set('');
    this.search.set('');
    this.role.set('');
    sessionStorage.removeItem(sessionKey);
  }

  report(error: unknown) {
    if (error instanceof RequestError && error.status === 401 && this.token) {
      this.signOut();
      this.error.set('Your session expired. Sign in again.');
      return;
    }
    this.error.set(error instanceof Error ? error.message : 'Administration is temporarily unavailable.');
  }

  async loadUsers(append = false) {
    try {
      const after = append ? this.users().at(-1)?.id : undefined;
      const users = await this.request<User[]>(`/api/auth/users${after ? '?after=' + encodeURIComponent(after) : ''}`);
      this.hasMore.set(users.length === 100);
      this.users.update(current => append ? [...current, ...users] : users);
    } catch (error) { this.report(error); }
  }

  async loadAudit() {
    try { this.events.set(await this.request<Event[]>('/api/work/audit')); }
    catch (error) { this.report(error); }
  }

  select(tab: 'users' | 'roles' | 'audit') {
    this.tab.set(tab);
    this.error.set('');
    this.message.set('');
    this.editing.set(null);
    if (tab === 'audit') void this.loadAudit();
    if (tab === 'users') void this.loadUsers();
  }

  edit(user: User) {
    this.editName = user.displayName;
    this.editRole = user.role;
    this.editActive = user.active;
    this.editing.set(user);
    this.error.set('');
    this.message.set('');
  }

  async save() {
    const current = this.editing();
    if (!current || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const updated = await this.request<User>(`/api/auth/users/${current.id}`, {
        method: 'PATCH', body: JSON.stringify({
          displayName: this.editName, role: this.editRole, active: this.editActive,
        }),
      });
      this.users.update(users => users.map(user => user.id === updated.id ? updated : user));
      this.editing.set(null);
      if (updated.id === this.user()?.id) this.user.set(updated);
      if (!updated.active && updated.id === this.user()?.id) this.signOut();
      else this.message.set(`${updated.displayName} was updated.`);
    } catch (error) { this.report(error); }
    finally { this.busy.set(false); }
  }
}

bootstrapApplication(Admin).catch(error => console.error(error));
