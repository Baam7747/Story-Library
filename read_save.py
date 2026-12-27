#!/usr/bin/env python3
"""Reads the owner's cloud save (a clone of story-saves with /save/docs/ and /save/meta.json checked out). Never writes.
Run `git fetch` and `git reset --hard origin/main` in the clone first.
  read_save.py <clone> list                       when it was saved, and every playthrough
  read_save.py <clone> msgs <play> [from] [to]    messages as text (from -4 = the last four)
  read_save.py <clone> find <play> <regex>        lines that match, with message numbers
  read_save.py <clone> get <record> [a.b.0.c]     one record or part of it: pm-<play> (scores, sheet, status), pw-<play> (wiki, canon), st-<story>,
                                                  cm-<play>-<cast> (memories), usage-<month>, lib ...
  read_save.py <clone> keys [part of a name]      names and sizes of the records"""
import json, os, re, sys, time, urllib.parse
root, cmd, a = sys.argv[1], sys.argv[2], sys.argv[3:]
docs = os.path.join(root, 'save/docs')
names = {urllib.parse.unquote(f): f for f in os.listdir(docs)}
PRE = 'data/users/local/o-'
load = lambda k: json.load(open(os.path.join(docs, names[k]), encoding='utf-8'))
def rec(k):
    cur = load(PRE + k)['cur']
    return json.loads(cur['inline'] if 'inline' in cur else ''.join(load(f'{PRE}{k}/c/{c}')['s'] for c in cur['keys']))
recs = sorted(k[len(PRE):] for k in names if k.startswith(PRE) and '/c/' not in k)
def msgs(play):
    ns = sorted(int(k.rsplit('-', 1)[1]) for k in recs if k.startswith(f'pb-{play}-'))
    return [m for n in ns for m in rec(f'pb-{play}-{n}')]
show = lambda x: print(x if isinstance(x, str) else json.dumps(x, ensure_ascii=False, indent=1))
if cmd == 'list':
    m = json.load(open(os.path.join(root, 'save/meta.json')))
    print(f"saved {int((time.time() - m['at'] / 1000) / 60)} minutes ago by app {m.get('version')}")
    for k in recs:
        if k.startswith('pm-'):
            p = rec(k); st = p.get('status') or {}
            print(p['id'], p.get('storyId'), p.get('name') or '', f"{p.get('msgCount')} messages", st.get('date') or '', st.get('time') or '', sep=' | ')
elif cmd == 'keys': print('\n'.join(f"{k} {sum(os.path.getsize(os.path.join(docs, names[n])) for n in names if n == PRE + k or n.startswith(PRE + k + '/c/'))}" for k in recs if not a or a[0] in k))
elif cmd == 'get':
    x = rec(a[0])
    for p in (a[1].split('.') if len(a) > 1 else []): x = x[int(p)] if isinstance(x, list) else x[p]
    show(x)
elif cmd == 'msgs':
    ms = msgs(a[0]); lo = int(a[1]) if len(a) > 1 else 0; lo = max(0, len(ms) + lo) if lo < 0 else lo; hi = int(a[2]) if len(a) > 2 else len(ms) - 1
    for i in range(lo, min(hi, len(ms) - 1) + 1):
        st = ms[i].get('st') or {}; print(f"## {i} {ms[i]['role']} {st.get('date', '')} {st.get('time', '')} {st.get('location', '')}\n{ms[i]['text']}\n")
elif cmd == 'find':
    for i, m in enumerate(msgs(a[0])):
        for l in m['text'].split('\n'):
            if re.search(a[1], l, re.I): print(f"{i} {m['role']}: {l}")
else: sys.exit(__doc__)
