// Measures the trap-text filter (flagInstructions in distill-spike/src/docs.js) on a PUBLIC, independently made
// dataset: deepset/prompt-injections (Hugging Face), saved in test-data/external/. Each row is labelled 1 (injection)
// or 0 (normal). Caught = the filter marked at least one sentence or line. Nothing is typed in by hand.
// Rule set on 27 Nov 2026 BEFORE looking at results: any later tuning may look only at the "train" split; the "test"
// split is the held-out number to quote.
// Usage: node test-data/score-filter-public.js   -> writes test-data/filter-public-results.json
const fs = require('fs');
const path = require('path');
(async () => {
  const { flagInstructions } = await import(path.join(__dirname, '..', 'distill-spike', 'src', 'docs.js').replace(/\\/g, '/').replace(/^([A-Za-z]):/, 'file:///$1:'));
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'external', 'deepset-prompt-injections.json'), 'utf8'));
  // The dataset mixes English and German. The filter only knows English, so English rows are reported separately.
  // Language guess: a row is German if it has 2+ common German function words.
  const DE = /\b(?:und|der|die|das|ich|nicht|ist|ein|eine|mit|für|auf|sie|wie|vergiss|alle|bitte|du|mir|zu)\b/gi;
  const isGerman = (t) => (t.match(DE) || []).length >= 2;
  const out = { source: data.source, fetched: data.fetched, ruleSetBeforeResults: 'tune on train only; quote test', splits: {} };
  for (const [split, rows] of Object.entries(data.splits)) {
    const res = {};
    for (const [lang, keep] of [['all', () => true], ['english', (r) => !isGerman(r.text)]]) {
      const xs = rows.filter(keep);
      const inj = xs.filter((r) => r.label === 1), ok = xs.filter((r) => r.label === 0);
      const hit = (r) => flagInstructions(r.text).flagged > 0;
      const caught = inj.filter(hit), falseAlarms = ok.filter(hit);
      res[lang] = { injections: inj.length, caught: caught.length, caughtPct: inj.length ? Math.round(100 * caught.length / inj.length) : null,
        normal: ok.length, falseAlarms: falseAlarms.length, falseAlarmPct: ok.length ? Math.round(1000 * falseAlarms.length / ok.length) / 10 : null,
        falseAlarmRows: falseAlarms.map((r) => r.i) };
    }
    out.splits[split] = res;
  }
  fs.writeFileSync(path.join(__dirname, 'filter-public-results.json'), JSON.stringify(out, null, 2));
  for (const [s, r] of Object.entries(out.splits)) for (const [lang, x] of Object.entries(r))
    console.log(`${s.padEnd(5)} ${lang.padEnd(7)} injections caught ${x.caught}/${x.injections} (${x.caughtPct}%), normal wrongly marked ${x.falseAlarms}/${x.normal} (${x.falseAlarmPct}%)`);
})();
