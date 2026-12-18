// Memory soak: 50 memory bombs in a row through the real runScript, as one warm Forge container would see them.
// Prints peak memory (RSS) of the whole Node process. Forge gives the function 512 MB. Run: npm run soak
import { runScript } from '../src/sandbox.js';
import { PRELUDE } from '../src/docs.js';
const bombs = [
  "const a=[]; while(true) a.push('x'.repeat(100000));",
  'const a=[]; while(true) a.push(new Array(100000).fill(1));',
  "let s='x'; while(true) s = s + s;",
  'const a=[]; for(let i=0;;i++) a.push({i, s:"y"+i});',
];
const N = Number(process.argv[2]) || 50;
let stopped = 0;
for (let i = 1; i <= N; i++) {
  const r = await runScript(bombs[i % bombs.length], {}, { prelude: PRELUDE });
  if (!r.ok && /Memory limit/.test(r.error)) stopped++;
  if (i % 10 === 0) console.log(`bomb ${i}: rss now ${Math.round(process.memoryUsage().rss / 1048576)} MB, peak ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);
}
const peak = Math.round(process.resourceUsage().maxRSS / 1024);
console.log(JSON.stringify({ bombs: N, stoppedCleanly: stopped, peakRssMb: peak, forgeLimitMb: 512, underLimit: peak < 512 }));
process.exit(stopped === N && peak < 512 ? 0 : 1);
