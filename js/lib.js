'use strict';
/* ---------- library: index of story and playthrough cards; story files load on demand ---------- */
const Lib = {
  index: { stories: [], plays: [] },
  async load() { this.index = (await Store.get('idx')) || { stories: [], plays: [] }; return this.index; },
  saveIndex() { return Store.put('idx', this.index); },
  card(id) { return this.index.stories.find((s) => s.id === id); },
  async loadStory(id) { const s = await Store.get('st-' + id); return s ? normalizeStory(s) : null; },
  async saveStory(s) {
    s.updatedAt = Date.now();
    await Store.put('st-' + s.id, s);
    const c = storyCard(s);
    const i = this.index.stories.findIndex((x) => x.id === s.id);
    if (i >= 0) this.index.stories[i] = c; else this.index.stories.unshift(c);
    await this.saveIndex();
  },
  async createStory() {
    const s = newStory();
    await this.saveStory(s);
    return s;
  },
  async duplicateStory(id) {
    const src = await this.loadStory(id);
    if (!src) throw new Error('Story not found.');
    const s = clone(src);
    s.id = uid('s'); s.title = src.title + ' (copy)'; s.rev = 1; s.createdAt = Date.now();
    for (const c of s.cast) { const mem = await Store.get('sm-' + src.id + '-' + c.id).catch(() => null); if (mem) await Store.put('sm-' + s.id + '-' + c.id, mem); }
    await this.saveStory(s);
    return s;
  },
  async deleteStory(id) {
    const s = await this.loadStory(id).catch(() => null);
    for (const p of this.index.plays.filter((x) => x.storyId === id)) await this.deletePlay(p.id);
    for (const c of (s?.cast || [])) await Store.del('sm-' + id + '-' + c.id);
    await Store.del('st-' + id);
    this.index.stories = this.index.stories.filter((x) => x.id !== id);
    await this.saveIndex();
  },
  async deletePlay(id) {
    const meta = await Store.get('pm-' + id).catch(() => null);
    const n = Math.ceil((meta?.msgCount || 0) / BLOCK);
    for (let b = 0; b < n; b++) { await Store.del('pb-' + id + '-' + b); await Store.del('ix-' + id + '-' + b).catch(() => null); }
    const story = meta ? await this.loadStory(meta.storyId).catch(() => null) : null;
    for (const c of (story?.cast || [])) await Store.del(`cm-${id}-${c.id}`);
    for (const k of ['pm-', 'pw-', 'pq-', 'pr-', 'ph-', 'cx-', 'rp-']) await Store.del(k + id);
    this.index.plays = this.index.plays.filter((x) => x.id !== id);
    await this.saveIndex();
  },
  /* import a story file: {kind:'story', story, memories:{charId:[...]}} or a bare story object */
  async importStory(obj, { asCopy = false } = {}) {
    const src = obj && obj.kind === 'story' ? obj.story : obj;
    if (!src || !Array.isArray(src.cast) || typeof src.title !== 'string') throw new Error('That file is not a story file.');
    const s = normalizeStory(clone(src));
    if (asCopy || !s.id) s.id = uid('s');
    const mems = (obj && obj.memories) || {};
    for (const [cid, list] of Object.entries(mems)) if (Array.isArray(list) && list.length) await this.saveMemories(s.id, cid, list);
    await this.saveStory(s);
    return s;
  },
  async exportStory(id) {
    const s = await this.loadStory(id);
    const memories = {};
    for (const c of s.cast) { const m = await this.loadMemories(id, c.id).catch(() => []); if (m.length) memories[c.id] = m; }
    return { kind: 'story', format: FORMAT, exportedAt: new Date().toISOString(), story: s, memories };
  },
  loadMemories(storyId, charId) { return Store.get('sm-' + storyId + '-' + charId).then((m) => m || []); },
  saveMemories(storyId, charId, list) { return Store.put('sm-' + storyId + '-' + charId, list); }
};
