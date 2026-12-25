import { Openings } from '../src/main/openings.js';
const op = new Openings('resources');
let bad = 0,
  n = 0;
for (const r of op.reps)
  await Promise.all(
    op.lessonsFor(r.id).map(async (l) => {
      n++;
      const x = await fetch(l.check, { signal: AbortSignal.timeout(15000) }).catch((e) => ({ status: e.message }));
      if (x.status !== 200) {
        bad++;
        console.log('BAD', x.status, l.url);
      }
    }),
  );
console.log(`links: ${n - bad} of ${n} work`);
