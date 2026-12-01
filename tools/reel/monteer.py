# The edit: which recorded frames go in, and how long each stays. The celebration is sped up and the moment the
# high scores load again (behind the dark dip) is cut out. Writes frames.txt for ffmpeg (see maak.sh).
import json, sys
d = json.load(open('take.json')); m = d['mark']; L = d['list']
f, fe = m['feest'], m['feestEnd']
# (from, to, speed); speed 0 = leave out
rules = [
    (f + 0.45, f + 4.0, 2.4),                    # the mascot pulls himself up: quick
    (f + 4.0, fe - 0.25, 1.6),                   # the flash, the confetti, "Level up!": a bit faster than life
    (m['laadStart'] + 0.05, m['laadEnd'] - 0.1, 0),  # the high scores load again: out
    (m['end'] - 0.15, 1e12, 0),
]
def speed(t):
    for a, b, s in rules:
        if a <= t < b: return s
    return 1.0
out = ['ffconcat version 1.0']; total = 0.0; last = None
for i, (name, t) in enumerate(L):
    if t < m['intro'] - 0.05: continue
    s = speed(t)
    if s == 0: continue
    dur = (L[i + 1][1] - t) if i + 1 < len(L) else 0.04
    nxt = L[i + 1][1] if i + 1 < len(L) else t + 0.04
    if speed(nxt) == 0:  # the next piece is cut out: this frame stays until the cut
        cut = min(a for a, b, sp in rules if sp == 0 and a <= nxt < b)
        dur = max(0.02, cut - t)
    dur = dur / s
    out += [f'file frames/{name}', f'duration {max(dur, 0.001):.4f}']; total += dur; last = name
out.append(f'file frames/{last}')
open('frames.txt', 'w').write('\n'.join(out) + '\n')
print('length %.2f s' % total)
