<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { embedSnippet, isStatus } from './status';
import type { Status } from './status';

const embedded = new URLSearchParams(location.search).get('embed') === '1';
const status = ref<Status | null>(null);
const unavailable = ref(false);
const copied = ref(false);
const snippet = embedSnippet(location.origin);
const mark = import.meta.env.BASE_URL + 'mark.svg';
let timer: ReturnType<typeof setInterval>;
let current: AbortController | undefined;

async function refresh() {
  current?.abort();
  const controller = new AbortController();
  current = controller;
  try {
    const result = await fetch('/api/work/public/status', {
      credentials: 'omit', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
    });
    if (!result.ok) throw new Error('Status unavailable');
    const payload: unknown = await result.json();
    if (!isStatus(payload)) throw new Error('Unrecognized status');
    if (!controller.signal.aborted) { status.value = payload; unavailable.value = false; }
  } catch {
    if (!controller.signal.aborted) unavailable.value = true;
  }
}

async function copy() {
  try {
    await navigator.clipboard.writeText(snippet);
    copied.value = true;
  } catch {
    document.querySelector('textarea')?.select();
  }
}

onMounted(() => {
  void refresh();
  timer = setInterval(refresh, 15_000);
});
onUnmounted(() => { clearInterval(timer); current?.abort(); });
</script>

<template>
  <main :class="{ embedded }">
    <template v-if="!embedded">
      <a href="/app/" class="back">← Dashboard</a>
      <h1>Team status widget</h1>
      <p>Share today’s completed task count on another site. The count refreshes every 15 seconds and resets at midnight UTC.</p>
    </template>
    <section class="badge" aria-label="OpsHub team status" aria-live="polite">
      <img :src="mark" alt="" width="34" height="34">
      <div>
        <strong v-if="status">{{ status.completedToday }} {{ status.completedToday === 1 ? 'task' : 'tasks' }} completed today</strong>
        <strong v-else>{{ unavailable ? 'Status unavailable' : 'Loading team status…' }}</strong>
        <span><i :class="{ offline: unavailable || !status }"></i>{{ unavailable ? status ? 'Last known count' : 'Waiting for connection' : status ? 'OpsHub · Live status' : 'Connecting' }}</span>
      </div>
    </section>
    <section v-if="!embedded" class="embed-code">
      <h2>Embed on your site</h2>
      <label for="embed">HTML snippet</label>
      <textarea id="embed" rows="3" readonly :value="snippet"></textarea>
      <button @click="copy">{{ copied ? 'Copied' : 'Copy embed code' }}</button>
    </section>
  </main>
</template>

<style>
:root { font: 14px "Inter Variable", Inter, sans-serif; color: #202538; }
* { box-sizing: border-box; }
body { margin: 0; }
body:has(main:not(.embedded)) { background: #f7f8fc; }
main { max-width: 640px; margin: 0 auto; padding: clamp(12px, 5vw, 44px); }
main.embedded { max-width: 340px; padding: 7px; }
.back { color: #4e40aa; font-weight: 680; font-size: 12px; }
h1 { font-size: clamp(25px, 6vw, 36px); letter-spacing: -.055em; margin: 17px 0 6px; }
h2 { font-size: 16px; margin: 0 0 7px; }
p { color: #646f85; line-height: 1.5; margin: 0 0 14px; }
.badge { display: flex; align-items: center; gap: 9px; padding: 9px 10px; background: #191d2d; color: #fff; border-radius: 10px; max-width: 320px; min-height: 60px; }
.badge img { flex: none; }
.badge strong { display: block; font-size: 13px; }
.badge span { display: flex; align-items: center; gap: 5px; color: #c8cee4; font-size: 10px; margin-top: 4px; }
.badge i { background: #71d2a6; width: 6px; height: 6px; border-radius: 50%; }
.badge i.offline { background: #dbae67; }
.embed-code { border: 1px solid #e5e8f1; border-radius: 10px; padding: 12px; margin-top: 15px; background: #fff; }
label { display: block; font-size: 12px; color: #586680; font-weight: 650; margin-bottom: 5px; }
textarea { width: 100%; resize: vertical; background: #f7f8fc; color: #262a3d; padding: 7px; border: 1px solid #e5e8f1; border-radius: 7px; }
button { margin-top: 6px; border: 0; border-radius: 7px; color: #fff; background: #5146ba; padding: 8px 11px; font-weight: 650; cursor: pointer; }
:focus-visible { outline: 2px solid #7b6bdf; outline-offset: 3px; }
</style>
