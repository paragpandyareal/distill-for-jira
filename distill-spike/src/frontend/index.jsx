import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Heading, Text, SectionMessage, Stack, Inline, Lozenge, Tabs, TabList, Tab, TabPanel,
  Select, TextArea, Textfield, Button, CodeBlock, Label, Spinner, Strong, Toggle, Box, Code, Link, DynamicTable, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { addLoop, removeLoop } from './demoloops.js';
import { SAMPLES, fillSample } from '../samples.js';
import { answerBlocks, jqlLink, statusLook, trustTiles, trustSummary, lastFromAi, when, kb, plural, isKey } from './view.js';

const MCP_URL = 'https://mcp.atlassian.com/forge/fb53a48a-0efd-4e41-a3d2-151a40c59ccd';
const FIRST_QUESTION = 'stale';

const tileStyle = xcss({ padding: 'space.150', borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid', borderRadius: 'border.radius' });
const rowStyle = xcss({ padding: 'space.150', backgroundColor: 'elevation.surface.sunken', borderRadius: 'border.radius' });
const hitStyle = xcss({ padding: 'space.150', backgroundColor: 'color.background.selected', borderRadius: 'border.radius' });
const quoteStyle = xcss({ paddingInline: 'space.150', paddingBlock: 'space.100', borderLeftColor: 'color.border.bold', borderLeftWidth: 'border.width.outline', borderLeftStyle: 'solid' });
const emptyStyle = xcss({ padding: 'space.400', backgroundColor: 'elevation.surface.sunken', borderRadius: 'border.radius' });

// One sentence, with the details folded behind "Learn more" (B8).
function Intro({ text, more }) {
  const [open, setOpen] = useState(false);
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text>{text}</Text>
        {more ? <Button appearance="subtle" spacing="compact" onClick={() => setOpen(!open)}>{open ? 'Less' : 'Learn more'}</Button> : null}
      </Inline>
      {open ? <Text>{more}</Text> : null}
    </Stack>
  );
}

function Tile({ label, value, hint }) {
  return (
    <Box xcss={tileStyle}>
      <Stack space="space.025">
        <Text size="small">{label}</Text>
        <Heading as="h3">{value}</Heading>
        {hint ? <Text size="small" color="color.text.subtlest">{hint}</Text> : null}
      </Stack>
    </Box>
  );
}

// B3: trust tiles for one run, then the plain sentences (only numbers the run itself reported).
function TrustBar({ out }) {
  const { tiles, lines, before } = trustTiles(out);
  return (
    <Stack space="space.100">
      <Inline space="space.150" shouldWrap>{tiles.map((t) => <Tile key={t.label} {...t} />)}</Inline>
      {before ? <Text>{before}</Text> : null}
      {lines.map((l, i) => <Text key={i}>{l}</Text>)}
      {out.stats?.receipt ? <Text size="small">Receipt <Code>{out.stats.receipt}</Code> (find it in the Receipts tab)</Text> : null}
    </Stack>
  );
}

const head = (cols) => ({ cells: cols.map((c, i) => ({ key: `c${i}`, content: c })) });

// B1: a readable answer. Work item keys link to the work item; a status gets a lozenge; numbers become cards.
function Answer({ result }) {
  const [raw, setRaw] = useState(false);
  const blocks = answerBlocks(result);
  return (
    <Stack space="space.150">
      {blocks.map((b, i) => {
        if (b.kind === 'stats') return <Inline key={i} space="space.150" shouldWrap>{b.items.map((s) => <Tile key={s.label} label={s.label} value={s.value} />)}</Inline>;
        if (b.kind === 'text') return <Text key={i}>{b.title ? <Strong>{`${b.title}: `}</Strong> : null}{b.text}</Text>;
        if (b.kind === 'list') return (
          <Stack key={i} space="space.050"><Heading as="h5">{b.title}</Heading>{b.items.map((x, k) => <Text key={k}>{x}</Text>)}
            {b.more ? <Text size="small">{`and ${b.more} more (see the raw answer)`}</Text> : null}</Stack>);
        if (b.kind === 'items' || b.kind === 'table') {
          const rows = b.rows.map((r, k) => ({ key: `r${k}`, cells: r.map((cell, c) => ({ key: `c${c}`,
            content: b.kind === 'items' && c === b.keyCol && isKey(cell) ? <Link href={`/browse/${cell}`} openNewTab>{cell}</Link>
              : b.kind === 'items' && c === b.statusCol && cell ? <Lozenge appearance={statusLook(cell)}>{cell}</Lozenge> : cell })) }));
          const n = b.kind === 'items' ? b.keys.length : 0;
          return (
            <Stack key={i} space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Heading as="h5">{b.title}</Heading>
                {n ? <Link href={jqlLink(b.keys)} openNewTab>{n === 1 ? 'Open it in Jira' : n > 50 ? 'Open the first 50 in Jira' : `Open these ${n} in Jira`}</Link> : null}
              </Inline>
              <DynamicTable head={head(b.columns)} rows={rows} rowsPerPage={10} label={b.title} />
              {b.more ? <Text size="small">{`and ${b.more} more rows (see the raw answer)`}</Text> : null}
            </Stack>
          );
        }
        return <Stack key={i} space="space.050">{b.title ? <Heading as="h5">{b.title}</Heading> : null}<CodeBlock language="json" text={JSON.stringify(b.value, null, 2)} /></Stack>;
      })}
      <Inline><Button appearance="subtle" onClick={() => setRaw(!raw)}>{raw ? 'Hide raw answer' : 'Show raw answer'}</Button></Inline>
      {raw ? <CodeBlock language="json" text={JSON.stringify(result, null, 2)} /> : null}
    </Stack>
  );
}

// What a run proposed. Nothing is changed until the person approves it in the Approvals tab.
function ProposalsNote({ p, onProposed }) {
  useEffect(() => { if (p.saved) onProposed?.(); }, []);
  return (
    <SectionMessage appearance={p.saved ? 'discovery' : 'information'} title={p.saved ? `${plural(p.saved, 'change', 'changes')} suggested, waiting for your approval` : p.saved === null ? 'Changes may or may not be waiting' : 'Changes checked, not suggested'}>
      <Stack space="space.050">
        {(p.items || []).map((x) => <Text key={x.id}>{x.summary}</Text>)}
        {(p.checked || []).map((x, i) => <Text key={i}>{x}</Text>)}
        <Text>{p.note}</Text>
        {p.saved ? <Text>Open the Approvals tab to approve or reject.</Text> : null}
      </Stack>
    </SectionMessage>
  );
}

function RunResult({ out, onProposed }) {
  if (!out.ok) return <SectionMessage appearance="warning" title="The question did not finish"><Text>{out.error}</Text></SectionMessage>;
  return (
    <Stack space="space.200">
      {(out.warnings || []).map((w, i) => <SectionMessage key={i} appearance="warning" title="Check the question"><Text>{w}</Text></SectionMessage>)}
      {out.proposals ? <ProposalsNote p={out.proposals} onProposed={onProposed} /> : null}
      <Heading as="h4">Answer</Heading>
      <Answer result={out.result} />
      <Heading as="h4">What stayed private</Heading>
      <TrustBar out={out} />
    </Stack>
  );
}

const defaults = (s) => Object.fromEntries((s?.inputs || []).map((x) => [x.name, String(x.default)]));
const projectOption = (p) => ({ label: `${p.name} (${p.key})`, value: p.key });

function TryIt({ goPractice, onProposed, onRan }) {
  const [projects, setProjects] = useState(null);
  const [start, setStart] = useState(undefined); // undefined: checking; null: no work items anywhere; false: could not check
  const [chooseOwn, setChooseOwn] = useState(false);
  const [project, setProject] = useState(null);
  const [sampleId, setSampleId] = useState(FIRST_QUESTION);
  const [values, setValues] = useState(defaults(SAMPLES.find((s) => s.id === FIRST_QUESTION)));
  const [edited, setEdited] = useState(null); // the person's own version of the script, if they changed it
  const [showScript, setShowScript] = useState(false);
  const [running, setRunning] = useState(false);
  const [out, setOut] = useState(null);
  const [startError, setStartError] = useState(null);
  const autoRan = useRef(false);
  const runSeq = useRef(0); // only the newest run may show its answer (review 1: a late auto-run overwrote a new choice)

  const sample = SAMPLES.find((s) => s.id === sampleId);
  let filled = null, fillError = null;
  try { filled = sample ? fillSample(sample.id, project?.value, values) : null; } catch (e) { fillError = e.message; }
  const code = edited ?? filled ?? '';

  const run = async (c = code, auto = false) => {
    const mine = ++runSeq.current;
    setRunning(true); setOut(null);
    let res;
    try { res = await invoke('run', { code: c, auto }); } catch (e) { res = { ok: false, error: String(e?.message || e) }; }
    if (mine === runSeq.current) { setOut(res); setRunning(false); }
    if (!auto) onRan?.();
  };
  // Any change of choice drops the answer on screen and any answer still on its way.
  const changed = () => { runSeq.current++; setRunning(false); setOut(null); };

  useEffect(() => {
    invoke('projects').then((r) => setProjects(r.ok ? r.projects : [])).catch(() => setProjects([]));
    invoke('start').then((r) => {
      // Review 1: a Jira error is not an empty site; show the normal form with a note instead.
      if (!r?.ok) { setStartError(r?.error || 'Jira did not answer'); setStart(false); return; }
      setStart(r.project);
      // B0: show a real answer on open, on the project the person worked in most recently.
      if (r.project && !autoRan.current) {
        autoRan.current = true;
        setProject(projectOption(r.project));
        run(fillSample(FIRST_QUESTION, r.project.key, defaults(SAMPLES.find((s) => s.id === FIRST_QUESTION))), true);
      }
    }).catch((e) => { setStartError(String(e?.message || e)); setStart(false); });
  }, []);

  const pickSample = (id) => { setSampleId(id); setValues(defaults(SAMPLES.find((s) => s.id === id))); setEdited(null); changed(); };
  const needsProject = !edited && sample?.code.includes('PROJECT') && !project;

  if (start === undefined) return <Inline space="space.100" alignBlock="center"><Spinner size="small" /><Text>Finding your most recent work...</Text></Inline>;

  // B0: an empty site gets one clear next step instead of an empty form.
  if (start === null && !chooseOwn) {
    return (
      <Box xcss={emptyStyle}>
        <Stack space="space.200" alignInline="center">
          <Heading as="h3">Your Jira is quiet</Heading>
          <Text>Add practice work items to see Distill answer a real question.</Text>
          <Button appearance="primary" onClick={goPractice}>Add 60 practice work items</Button>
          <Button appearance="subtle" onClick={() => setChooseOwn(true)}>Or choose your own project</Button>
        </Stack>
      </Box>
    );
  }

  return (
    <Stack space="space.200">
      <Intro text="Ask Jira a question. It runs inside Atlassian, as you, and only the answer, with a short note, comes out."
        more="This is how your AI assistant's questions run: the same engine, the same checks, the same privacy steps. Every question you run leaves a receipt in the Receipts tab (the answer shown when the page opens does not). An empty project gives dull answers: add practice work items in the Practice data tab." />
      {startError ? <SectionMessage appearance="warning" title="Could not find your most recent work"><Text>{`The check did not work just now (${startError}). Choose a project and a question below.`}</Text></SectionMessage> : null}
      <Inline space="space.200" alignBlock="end" shouldWrap>
        <Stack space="space.050">
          <Label labelFor="project">Project</Label>
          {projects === null ? <Spinner size="small" /> : (
            <Select inputId="project" placeholder="Type to find a project" options={projects.map(projectOption)}
              value={project} isDisabled={running} onChange={(p) => { setProject(p); setEdited(null); changed(); }} />
          )}
        </Stack>
        <Stack space="space.050">
          <Label labelFor="sample">Question</Label>
          <Select inputId="sample" options={SAMPLES.map((s) => ({ label: s.title, value: s.id }))}
            value={sample ? { label: sample.title, value: sample.id } : null} isDisabled={running} onChange={(s) => s && pickSample(s.value)} />
        </Stack>
        {(sample?.inputs || []).map((input) => (
          <Stack key={input.name} space="space.050">
            <Label labelFor={input.name}>{input.label}</Label>
            <Textfield id={input.name} width={input.kind === 'number' ? 80 : 200} value={values[input.name] ?? ''} isInvalid={!!fillError && fillError.startsWith(input.label)}
              isDisabled={running} onChange={(e) => { setValues({ ...values, [input.name]: e.target.value }); setEdited(null); changed(); }} />
          </Stack>
        ))}
        <Button appearance="primary" onClick={() => run()} isDisabled={running || !code.trim() || needsProject || (!edited && !!fillError)}>Run</Button>
        {running ? <Spinner size="small" /> : null}
      </Inline>
      {needsProject ? <Text>Choose a project first.</Text> : !edited && fillError && fillError !== 'pick a project' ? <Text>{fillError}</Text> : null}
      <Stack space="space.050">
        <Inline space="space.100" alignBlock="center">
          <Button appearance="subtle" onClick={() => setShowScript(!showScript)}>{showScript ? 'Hide what will run' : 'Show what will run'}</Button>
          {edited !== null ? <Lozenge appearance="moved">your own version</Lozenge> : null}
        </Inline>
        {showScript ? (
          <Stack space="space.050">
            <Text size="small">These are the exact instructions that run. You can change them; changing a field above puts the ready-made ones back.</Text>
            <TextArea id="code" isMonospaced minimumRows={12} resize="vertical" value={code} isDisabled={running} onChange={(e) => { setEdited(e.target.value); changed(); }} />
          </Stack>
        ) : null}
      </Stack>
      {out ? <RunResult out={out} onProposed={onProposed} /> : null}
    </Stack>
  );
}

const SOURCE = { ai: 'AI assistant', agent: 'Rovo agent', page: 'Try it', start: 'Shown on opening', rerun: 'Re-run', recipe: 'Recipe', apply: 'Approved changes' };
const KIND = { comment: 'comment', assign: 'assignee change', transition: 'status change' };
const shapeText = (s) => (!s ? 'an answer' : s.type === 'list' ? `a list of ${s.items} item${s.items === 1 ? '' : 's'}` : s.type === 'object' ? `${s.keys} field${s.keys === 1 ? '' : 's'}` : `a ${s.type}`);
const receiptName = (r) => r.title || ({ ai: 'A question from your AI assistant', agent: 'A question from the Rovo agent', rerun: 'A re-run', start: 'The answer shown on opening', recipe: 'A saved question', page: 'Your own instructions' }[r.source] || 'A question');

// One approval: the changes the person approved and whether each worked. No comment text is kept in it.
function AppliedRow({ r, hit }) {
  const done = (r.applied || []).filter((a) => a.ok).length;
  return (
    <Box xcss={hit ? hitStyle : rowStyle}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text><Strong>Approved changes</Strong></Text>
          <Text>{when(r.at)}</Text>
          {r.ok ? <Lozenge appearance="success">all applied</Lozenge> : <Lozenge appearance="moved">{`${done} of ${(r.applied || []).length} applied`}</Lozenge>}
          {r.via === 'chat' ? <Lozenge>approved in the AI chat</Lozenge> : null}
        </Inline>
        {(r.applied || []).map((a) => <Text key={a.id}>{a.key || '?'}: {KIND[a.kind] || 'change'} {a.ok ? 'applied, as you' : a.unsure ? 'not confirmed (check the work item)' : 'not applied'}</Text>)}
        <Text size="small">Receipt <Code>{r.id}</Code></Text>
      </Stack>
    </Box>
  );
}

function ReceiptRow({ r, hit }) {
  const [showCode, setShowCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [again, setAgain] = useState(null);
  const redo = async () => {
    setBusy(true); setAgain(null);
    try { setAgain(await invoke('rerun', { id: r.id })); } catch (e) { setAgain({ ok: false, error: String(e?.message || e) }); }
    setBusy(false);
  };
  const c = again?.comparedWith;
  return (
    <Box xcss={hit ? hitStyle : rowStyle}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text><Strong>{receiptName(r)}</Strong></Text>
          <Text>{when(r.at)}</Text>
          <Lozenge>{SOURCE[r.source] || r.source}</Lozenge>
          {r.ok ? <Lozenge appearance="success">answered</Lozenge> : <Lozenge appearance="removed">did not finish</Lozenge>}
        </Inline>
        <Text>{r.ok ? `Answer: ${shapeText(r.shape)}, ${plural(r.answerChars ?? 0, 'character', 'characters')}. ${kb(r.stats?.rawBytesKeptInSandbox || 0)} read inside Atlassian, ${plural(r.stats?.personalFieldsRemoved || 0, 'profile field', 'profile fields')} removed.` : `Did not finish: ${r.errorKind || 'error'}.`}</Text>
        {r.proposed ? <Text>This run suggested {plural(r.proposed, 'change', 'changes')} (see Approvals). A re-run checks them again but does not suggest them twice.</Text> : null}
        <Text size="small">Receipt <Code>{r.id}</Code></Text>
        <Inline space="space.100">
          {r.canRerun ? <Button appearance="primary" onClick={redo} isDisabled={busy}>Re-run now</Button> : <Text>These instructions were too big to keep, so they cannot be run again.</Text>}
          {r.code ? <Button onClick={() => setShowCode(!showCode)}>{showCode ? 'Hide what ran' : 'Show what ran'}</Button> : null}
          {busy ? <Spinner size="small" /> : null}
        </Inline>
        {showCode && r.code ? <CodeBlock language="javascript" text={r.code} /> : null}
        {again ? (again.ok && c ? (
          <Stack space="space.100">
            <SectionMessage appearance={c.same ? 'success' : c.before === 'error' ? 'information' : 'warning'}
              title={c.same ? `Same answer as on ${when(c.at)}` : c.before === 'error' ? 'This time it answered' : !c.comparable ? 'Answered, but could not compare' : `Different answer from ${when(c.at)}`}>
              <Text>{c.same ? 'It ran again just now, as you, and gave exactly the same answer.'
                : c.before === 'error' ? `The earlier run on ${when(c.at)} did not finish, so there is nothing to compare with.`
                : !c.comparable ? 'The answer could not be fingerprinted this time, so it was not compared.'
                : 'It ran again just now, as you. The Jira data or what you can see has changed since then, or the question depends on the date or time.'}</Text>
            </SectionMessage>
            <Answer result={again.result} />
          </Stack>
        ) : (
          <SectionMessage appearance="warning" title="The re-run did not finish"><Text>{again.error}</Text></SectionMessage>
        )) : null}
      </Stack>
    </Box>
  );
}

function Receipts({ refreshKey }) {
  const [rows, setRows] = useState(null);
  const [limit, setLimit] = useState(30);
  const [find, setFind] = useState('');
  const load = (n = limit) => { setRows(null); invoke('receipts', { limit: n }).then(setRows).catch(() => setRows([])); };
  // Reloaded each time the tab is opened (review 1: a tab stays mounted after its first visit).
  useEffect(() => load(), [refreshKey]);
  const q = find.trim();
  const shown = rows && q ? rows.filter((r) => r.id.includes(q)) : rows;
  return (
    <Stack space="space.200">
      <Intro text="Every question you run leaves a receipt, so you can check an answer later by running it again, as you."
        more="A receipt keeps the exact instructions, when and where they came from, a fingerprint of the answer and what stayed private. Receipts keep no Jira content, so the answer is shown again only by re-running it as you. Only you can see your receipts. They are deleted after 30 days." />
      <Inline space="space.100" alignBlock="end" shouldWrap>
        <Stack space="space.050">
          <Label labelFor="find">Find a receipt by id</Label>
          <Textfield id="find" width={260} placeholder="Paste the id your AI quoted" value={find} onChange={(e) => setFind(e.target.value)} />
        </Stack>
        <Button onClick={() => load()}>Refresh</Button>
      </Inline>
      {rows === null ? <Spinner /> : rows.length === 0 ? <Text>No receipts yet. Ask a question in Try it, or ask your AI assistant something.</Text>
        : shown.length === 0 ? <Text>{`No receipt with an id containing "${q}" among the ${rows.length} newest.${rows.length === limit && limit < 100 ? ' Press "Load more" to look further back.' : ''}`}</Text>
        : shown.map((r) => (r.source === 'apply' ? <AppliedRow key={r.id} r={r} hit={!!q} /> : <ReceiptRow key={r.id} r={r} hit={!!q} />))}
      {rows && rows.length === limit && limit < 100 ? <Inline><Button onClick={() => { setLimit(100); load(100); }}>Load more</Button></Inline> : null}
    </Stack>
  );
}

// Approvals: what an AI, the Rovo agent or Try it suggested, as a plain before -> after. Approve applies each one as
// you, one by one, and says exactly what worked and what did not. Only you see your own suggestions.
// The last characters of an account id, so two people with the same display name can be told apart (review 1 of A1).
const idTail = (id) => (id ? ` (account ...${String(id).slice(-6)})` : '');
// What the page showed for each work item, sent with Approve: the change is refused if Jira has moved on since.
const seenOf = (rows) => Object.fromEntries(rows.filter((p) => p.now && !p.now.gone && !p.now.unknown).map((p) => [p.id, { status: p.now.status, assigneeId: p.now.assigneeId ?? null }]));

function ProposalRow({ p, busy, act }) {
  const gone = !!p.now?.gone, unknown = !!p.now?.unknown, ready = !gone && !unknown && !p.busy;
  return (
    <Box xcss={rowStyle}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text><Link href={`/browse/${p.key}`} openNewTab>{p.key}</Link>{p.now?.title ? ` ${p.now.title}` : ''}</Text>
          <Lozenge appearance="new">{KIND[p.kind] || p.kind}</Lozenge>
          <Text size="small">suggested {when(p.at)}</Text>
        </Inline>
        {gone ? <Text>This work item was deleted or hidden from you, so it cannot be changed.</Text> : null}
        {unknown ? <Text>Distill could not check this work item just now. Press Refresh before approving.</Text> : null}
        {p.busy ? <Text>This change is being approved or rejected right now (or was a moment ago). Press Refresh in a minute; the Receipts tab shows what happened. If it stays like this, it clears by itself within 24 hours.</Text> : null}
        {p.kind === 'comment' && !gone ? (<Stack space="space.050"><Text>Add this comment, as you:</Text><Box xcss={quoteStyle}><Text>{p.text || ''}</Text></Box></Stack>) : null}
        {p.kind === 'transition' && !gone ? <Inline space="space.100" alignBlock="center"><Text>Status</Text><Lozenge appearance={statusLook(ready ? p.now.status : p.from)}>{ready ? p.now.status : (p.from || '?')}</Lozenge><Text>{'->'}</Text><Lozenge appearance={statusLook(p.to)}>{p.to}</Lozenge></Inline> : null}
        {p.kind === 'assign' && !gone ? <Text>Assignee: <Strong>{ready ? `${p.now.assignee || 'Unassigned'}${idTail(p.now.assigneeId)}` : (p.from || 'Unassigned')}</Strong> {'->'} <Strong>{`${p.to}${idTail(p.toId)}`}</Strong></Text> : null}
        <Inline space="space.100">
          {gone ? <Button onClick={() => act('reject', [p.id], undefined, 0, true)} isDisabled={busy || !!p.busy}>Dismiss</Button> : (
            <>
              <Button appearance="primary" onClick={() => act('approve', [p.id], seenOf([p]))} isDisabled={busy || !ready}>Approve</Button>
              <Button onClick={() => act('reject', [p.id])} isDisabled={busy || !!p.busy}>Reject</Button>
            </>
          )}
        </Inline>
      </Stack>
    </Box>
  );
}

// Off by default. Distill cannot see whether the AI app really asked, so turning it on says so and shows the one
// setting that makes Claude ask every time.
function ChatSwitch() {
  const [s, setS] = useState(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { invoke('chatSetting').then(setS).catch(() => setS({ on: false })); }, []);
  const save = async (on) => {
    setBusy(true); setError(null);
    try { const r = await invoke('setChatSetting', { on }); setS(r); if (r.error || r.on !== on) setError('That could not be saved. Try again.'); }
    catch { setError('That could not be saved. Try again.'); }
    setAsking(false); setBusy(false);
  };
  if (!s) return null;
  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center">
        <Toggle id="chat-approve" isChecked={s.on} isDisabled={busy} onChange={() => (s.on ? save(false) : setAsking(!asking))} />
        <Label labelFor="chat-approve">Also let me approve inside my AI chat</Label>
      </Inline>
      {s.on ? <Text>{`On until ${when(s.until)}. When you tell your AI to apply a suggestion, it can, one change at a time, as you. Each one leaves a receipt.`}</Text> : null}
      {asking && !s.on ? (
        <SectionMessage appearance="warning" title="Make sure your AI asks you every time">
          <Stack space="space.100">
            <Text>With this on, your AI app shows the question, not Distill, and Distill cannot check that it did. Some settings skip the question, and then your AI could apply its own suggestion.</Text>
            <Text><Strong>In Claude:</Strong> open your connectors, choose Distill, then Permissions, and set "Apply one change to Jira" to <Strong>Always ask</Strong>. If your AI app has no setting like this, keep approving here.</Text>
            <Text>It turns itself off after 30 days. You can turn it off any time.</Text>
            <Inline space="space.100">
              <Button appearance="primary" onClick={() => save(true)} isDisabled={busy}>My AI always asks: turn on</Button>
              <Button onClick={() => setAsking(false)} isDisabled={busy}>Cancel</Button>
            </Inline>
          </Stack>
        </SectionMessage>
      ) : null}
      {error ? <SectionMessage appearance="error" title="Not changed"><Text>{error}</Text></SectionMessage> : null}
    </Stack>
  );
}

function Approvals({ onChange, onActed, refreshKey }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const load = () => { setRows(null); invoke('proposals').then((r) => { setRows(r); onChange?.(r.length); }).catch(() => setRows([])); };
  useEffect(load, [refreshKey]);
  const act = async (what, ids, seen, skipped = 0, dismiss = false) => {
    setBusy(true); setDone(null);
    try { setDone({ what, skipped, dismiss, ...(await invoke(what, { ids, seen })) }); }
    catch (e) { setDone({ what, error: `${String(e?.message || e)}. Some changes may have been made: press Refresh and check the Receipts tab.` }); }
    setBusy(false); load(); onActed?.();
  };
  const ready = (rows || []).filter((p) => p.now && !p.now.gone && !p.now.unknown && !p.busy);
  const ids = ready.map((p) => p.id);
  return (
    <Stack space="space.200">
      <Intro text="AI can only suggest changes. Nothing in Jira changes until you approve it, and then it is made as you."
        more="Suggestions come from your AI assistant, the Rovo agent or Try it. Each approved change is made as you, so Jira's own permissions apply, and each approval leaves a receipt. Suggestions expire after 24 hours." />
      <Inline><Button onClick={load}>Refresh</Button></Inline>
      <ChatSwitch />
      {done ? (done.error ? <SectionMessage appearance="error" title="Something went wrong"><Text>{done.error}</Text></SectionMessage>
        : done.what === 'reject' ? <SectionMessage appearance="information" title={`${plural(done.rejected || 0, 'suggestion', 'suggestions')} ${done.dismiss ? 'dismissed' : 'rejected'}`}><Text>Nothing in Jira changed.{done.busy ? ` ${plural(done.busy, 'change was', 'changes were')} being approved at that moment and ${done.busy === 1 ? 'was' : 'were'} left alone.` : ''}{done.failed ? ` ${plural(done.failed, 'change', 'changes')} could not be rejected just now (storage problem); try again.` : ''}</Text></SectionMessage>
        : (
          <SectionMessage appearance={done.applied === done.total ? 'success' : done.applied ? 'warning' : 'error'} title={`${done.applied} of ${done.total} applied`}>
            <Stack space="space.050">
              {done.skipped ? <Text>{`${plural(done.skipped, 'change was', 'changes were')} left out: ${done.skipped === 1 ? 'its work item' : 'their work items'} could not be checked, can no longer be seen, or ${done.skipped === 1 ? 'it was' : 'they were'} already being approved.`}</Text> : null}
              {(done.results || []).map((r) => <Text key={r.id}>{r.ok ? 'Done' : r.unsure ? 'Not sure' : r.waiting ? 'Still waiting' : 'Not applied'}: {r.key ? `${r.key}, ` : ''}{r.message}</Text>)}
              {done.receipt ? <Text>A receipt of this approval is in the Receipts tab.</Text> : null}
            </Stack>
          </SectionMessage>
        )) : null}
      {rows === null ? <Spinner /> : rows.length === 0 ? (
        <Box xcss={emptyStyle}>
          <Stack space="space.100" alignInline="center">
            <Heading as="h4">Nothing waiting for you</Heading>
            <Text>Ask your AI assistant to suggest a change, for example "suggest a reminder on the most overdue work item in CHK", or try the reminder question in Try it.</Text>
          </Stack>
        </Box>
      ) : (
        <Stack space="space.150">
          <Inline space="space.100">
            {ids.length ? <Button appearance="primary" onClick={() => act('approve', ids, seenOf(ready), rows.length - ids.length)} isDisabled={busy}>Approve all ({ids.length})</Button> : null}
            <Button onClick={() => act('reject', rows.map((p) => p.id))} isDisabled={busy}>Reject all ({rows.length})</Button>
            {busy ? <Spinner size="small" /> : null}
          </Inline>
          {rows.map((p) => <ProposalRow key={p.id} p={p} busy={busy} act={act} />)}
        </Stack>
      )}
    </Stack>
  );
}

// Practice data: 60 made-up work items so every question has something to work on, and a way to remove exactly them.
// Everything is done as you. Remove first shows the list; only the work items you saw are deleted.
function batchLine(b) {
  const r = b.results || {};
  return `${plural(b.created, 'practice work item', 'practice work items')} in ${b.project} (added ${when(b.at)}): ${plural(r.comments || 0, 'comment', 'comments')}, ${plural(r.moved || 0, 'work item', 'work items')} moved along, ${plural(r.links || 0, 'link', 'links')}.`;
}
function PracticeData({ onRemoved }) {
  const [state, setState] = useState(null);
  const [projects, setProjects] = useState(null);
  const [project, setProject] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [preview, setPreview] = useState(null);
  const [showList, setShowList] = useState(false);
  const [removed, setRemoved] = useState(null);
  const load = () => { setState(null); invoke('demoState').then(setState).catch((e) => setState({ ok: false, error: String(e?.message || e) })); };
  useEffect(() => { load(); invoke('projects').then((r) => setProjects(r.ok ? r.projects : [])).catch(() => setProjects([])); }, []);

  const add = async () => {
    setBusy(true); setMsg(null); setRemoved(null);
    try {
      // A refusal (no permission, busy, a batch already there) is shown as a message; the picker stays usable. The
      // rest is done in steps (each well inside Forge's time limit); see demoloops.js.
      const s = await addLoop(invoke, !!state?.batch, project?.value, setState);
      if (!s.ok) setMsg(s.error);
    } catch (e) { setMsg(`${String(e?.message || e)}. Press Refresh to see what was added.`); }
    setBusy(false);
  };
  const look = async () => {
    setBusy(true); setMsg(null); setRemoved(null); setShowList(false);
    try { const p = await invoke('demoPreview'); if (p.ok) setPreview(p); else setMsg(p.error); } catch (e) { setMsg(String(e?.message || e)); }
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true); setMsg(null);
    try {
      // Large batches take more than one step (see demoloops.js).
      const { r, total, failed, forgot } = await removeLoop(invoke, preview.tickets.map((t) => t.id));
      // Only suggestions on the work items just removed are cleared (review 1: not every hidden work item).
      const notGone = new Set(failed.map((f) => f.key));
      const cleared = r.ok && !forgot ? await onRemoved?.(preview.tickets.map((t) => t.key).filter((k) => !notGone.has(k))) : null;
      setRemoved(r.ok ? { ...r, deleted: total, failed, left: r.left || 0, forgot, cleared } : null);
      if (!r.ok) setMsg(r.error);
    } catch (e) { setMsg(`${String(e?.message || e)}. Some work items may have been deleted: press Refresh.`); }
    setPreview(null); setBusy(false); load();
  };

  const b = state?.batch;
  const n = preview?.tickets.length || 0;
  return (
    <Stack space="space.200">
      <Intro text="An empty project gives dull answers. Add 60 made-up work items for a pretend checkout team, and remove exactly those later."
        more="Bugs, stories and tasks, some in progress or done, with comments, due dates and links. It is done as you, so you need permission to create and delete work items in the project (project administrators usually have both). Every work item is labelled distill-demo, and Remove deletes only the work items of this batch that you created." />
      <Inline><Button onClick={load} isDisabled={busy}>Refresh</Button></Inline>
      {msg ? <SectionMessage appearance="warning" title="That did not work"><Text>{msg}</Text></SectionMessage> : null}
      {removed ? (
        <SectionMessage appearance={removed.failed.length ? 'warning' : 'success'} title={removed.forgot ? 'Batch forgotten' : `${plural(removed.deleted, 'practice work item', 'practice work items')} removed`}>
          <Stack space="space.050">
            {removed.failed.map((f, i) => <Text key={i}>Not removed: {f.key}, {f.message}</Text>)}
            {removed.left > 0 ? <Text>{plural(removed.left, 'practice work item is', 'practice work items are')} still there. Press "Remove practice work items" again.</Text> : removed.forgot ? null : <Text>All practice work items of this batch that Distill could remove are gone.</Text>}
            {removed.cleared?.ok && removed.cleared.n ? <Text>{`${plural(removed.cleared.n, 'suggestion', 'suggestions')} on them ${removed.cleared.n === 1 ? 'was' : 'were'} cleared from Approvals.`}</Text> : null}
            {removed.cleared && !removed.cleared.ok ? <Text>Suggestions on them could not be cleared just now; dismiss them in the Approvals tab.</Text> : null}
            {removed.kept ? <Text>{`${plural(removed.kept, 'work item of this batch was', 'work items of this batch were')} already deleted, changed or out of your view, and left alone.`}</Text> : null}
          </Stack>
        </SectionMessage>
      ) : null}
      {state === null ? <Spinner /> : !state.ok ? <SectionMessage appearance="warning" title="Could not check"><Text>{state.error}</Text></SectionMessage> : b ? (
        <Stack space="space.150">
          <SectionMessage appearance={b.finished ? 'success' : 'information'} title={b.finished ? 'Practice work items ready' : b.phase === 'creating' ? `Creating practice work items: ${b.rowsDone} of ${b.rows}` : `Adding comments, moves and links: ${b.stepsDone} of ${b.steps}`}>
            <Stack space="space.050">
              <Text>{batchLine(b)}</Text>
              {b.createFailed ? <Text>{plural(b.createFailed, 'work item was', 'work items were')} not created.</Text> : null}
              {b.results?.failed ? <Text>{plural(b.results.failed, 'extra step', 'extra steps')} (a comment, move or link) did not work.</Text> : null}
              {(b.notes || []).map((x, i) => <Text key={i}>{x}</Text>)}
              {b.finished ? <Text>{`Try it: pick ${b.project} and any question.`}</Text> : null}
              {!b.finished && !busy ? <Button onClick={add}>Continue adding</Button> : null}
            </Stack>
          </SectionMessage>
          {preview ? (
            <Stack space="space.100">
              <SectionMessage appearance="warning" title={n ? `Remove ${plural(n, 'practice work item', 'practice work items')}?` : 'Forget this batch?'}>
                <Stack space="space.050">
                  <Text>{n ? 'Only the work items Distill created for you. Your own work items are never touched. This cannot be undone.' : 'Nothing is deleted.'}</Text>
                  {preview.changed ? <Text>{`${plural(preview.changed, 'work item of this batch was', 'work items of this batch were')} changed (label removed, moved, or not yours) and will be kept.`}</Text> : null}
                  {preview.missing ? <Text>{`${plural(preview.missing, 'work item of this batch was', 'work items of this batch were')} not found (already deleted, or you can no longer see them).`}</Text> : null}
                  {preview.old ? <Text>{`This batch was made by an older Distill that did not record its work items, so it can only be forgotten here. Find them in Jira with the label ${preview.label} and delete them there.`}</Text> : null}
                  {preview.skipped === null ? <Text>Other work items carrying this batch's label were not counted this time (Jira was slow). They are never deleted.</Text> : null}
                  {preview.skipped ? <Text>{`${plural(preview.skipped, 'other work item carries', 'other work items carry')} this batch's label but Distill did not record creating ${preview.skipped === 1 ? 'it' : 'them'}, so ${preview.skipped === 1 ? 'it' : 'they'} will be kept.`}</Text> : null}
                </Stack>
              </SectionMessage>
              {n ? <Inline><Button appearance="subtle" onClick={() => setShowList(!showList)}>{showList ? 'Hide the list' : `Show the ${n} work items`}</Button></Inline> : null}
              {showList ? preview.tickets.map((t) => <Text key={t.id}><Strong>{t.key}</Strong> {t.summary} ({t.status})</Text>) : null}
              <Inline space="space.100">
                <Button appearance="warning" onClick={remove} isDisabled={busy}>{n ? `Remove ${plural(n, 'practice work item', 'practice work items')}` : 'Forget this batch'}</Button>
                <Button onClick={() => setPreview(null)} isDisabled={busy}>Cancel</Button>
                {busy ? <Spinner size="small" /> : null}
              </Inline>
            </Stack>
          ) : (
            <Inline space="space.100">
              <Button onClick={look} isDisabled={busy}>Remove practice work items</Button>
              {busy ? <Spinner size="small" /> : null}
            </Inline>
          )}
        </Stack>
      ) : (
        <Inline space="space.200" alignBlock="end" shouldWrap>
          <Stack space="space.050">
            <Label labelFor="demo-project">Project</Label>
            {projects === null ? <Spinner size="small" /> : (
              <Select inputId="demo-project" placeholder="Type to find a project" options={projects.map(projectOption)} value={project} onChange={setProject} />
            )}
          </Stack>
          <Button appearance="primary" onClick={add} isDisabled={busy || !project}>Add 60 practice work items</Button>
          {busy ? <Spinner size="small" /> : null}
        </Inline>
      )}
    </Stack>
  );
}

// B9: connecting your own AI as a checklist. Step 4 turns green only from a real receipt of a question your AI asked.
const CLIENTS = [
  { label: 'Claude on claude.ai', how: 'Open your connector settings and choose Add custom connector (on Team and Enterprise plans an owner does this). Paste the address, press Add, then sign in with your Atlassian account and accept for this site.' },
  { label: 'Claude Code', how: 'In a terminal, run the line below, then type /mcp, choose distill and press Authenticate.', code: `claude mcp add --transport http distill ${MCP_URL}` },
  { label: 'Cursor and other MCP tools', how: 'Add a remote (HTTP) MCP server with the address above and sign in when asked. (We tested Claude and Claude Code; other tools follow the same standard.)', code: `{ "mcpServers": { "distill": { "url": "${MCP_URL}" } } }` },
];
const stepStyle = xcss({ padding: 'space.150', borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid', borderRadius: 'border.radius' });
function Step({ n, done, title, children }) {
  return (
    <Box xcss={stepStyle}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={done ? 'success' : 'default'} isBold={!!done}>{done ? 'done' : `step ${n}`}</Lozenge>
          <Heading as="h5">{title}</Heading>
        </Inline>
        {children}
      </Stack>
    </Box>
  );
}
function Connect({ refreshKey }) {
  const [state, setState] = useState({ loading: true });
  const [ai, setAi] = useState(undefined);
  useEffect(() => {
    invoke('whoami').then((r) => setState({ loading: false, ...r })).catch((e) => setState({ loading: false, ok: false, error: String(e) }));
    invoke('receipts', { limit: 100 }).then((r) => setAi(lastFromAi(r))).catch(() => setAi(null));
  }, [refreshKey]);
  return (
    <Stack space="space.200">
      <Intro text="Plug Distill into your own AI assistant, so its Jira questions run here, as you."
        more="Distill is an MCP server (the standard way AI tools plug into other software). Your AI sends short instructions; they run inside Atlassian as you, and only the answer, with a short note, comes back. If your site has Rovo (Atlassian's own AI), you can also open Rovo chat, switch agent and pick Distill." />
      <Step n={1} done={!!ai} title="A site admin turns Distill on for AI tools">
        <Text>In <Link href="https://admin.atlassian.com" openNewTab>Atlassian Administration</Link>: Apps, then Sites, your site, Connected apps, Distill. Turn on its tools for AI clients. It takes a minute; on your own developer site you are the admin.</Text>
      </Step>
      <Step n={2} done={state.ok} title="Open this page once">
        {state.loading ? <Text>Checking...</Text> : state.ok
          ? <Text>Done. Distill reads Jira as <Lozenge appearance="success">{state.displayName}</Lozenge>, so your AI only sees what you can see.</Text>
          : <Text>{`${state.error ? `${state.error}. ` : ''}Distill could not read Jira as you yet. Reload this page and select "Allow access" if Jira asks.`}</Text>}
      </Step>
      <Step n={3} done={!!ai} title="Add the Distill address to your AI tool">
        <CodeBlock language="text" text={MCP_URL} />
        {CLIENTS.map((c) => (
          <Stack key={c.label} space="space.050">
            <Text><Strong>{c.label}:</Strong> {c.how}</Text>
            {c.code ? <CodeBlock language="text" text={c.code} /> : null}
          </Stack>
        ))}
      </Step>
      <Step n={4} done={!!ai} title="Ask your AI a Jira question">
        {ai === undefined ? <Text>Checking...</Text> : ai
          ? <Text>{`Your AI has connected: its last question ran ${when(ai.at)}. Find it in the Receipts tab.`}</Text>
          : <Text>For example: "Using Distill, which work in progress is overdue in my project?" This step turns green after your AI's first question (seen in your receipts of the last 30 days).</Text>}
      </Step>
    </Stack>
  );
}

// B4: the person's own record over the last 30 days, from their receipts. Shown once there is at least one run.
function TrustStrip({ refreshKey }) {
  const [sum, setSum] = useState(null);
  const seq = useRef(0); // only the newest read may show (review 3: two reads could finish out of order)
  useEffect(() => {
    const mine = ++seq.current;
    invoke('receipts', { limit: 100 }).then((r) => { if (mine === seq.current) setSum(trustSummary(r, 100)); }).catch(() => {});
  }, [refreshKey]);
  if (!sum || !sum.runs) return null;
  const parts = [
    plural(sum.runs, 'question', 'questions') + (sum.fromAi ? ` (${sum.fromAi} from AI)` : ''),
    `${kb(sum.readInside)} read inside Atlassian`,
    plural(sum.profileFieldsRemoved, 'profile field', 'profile fields') + ' removed',
    ...(sum.emailsHidden ? [plural(sum.emailsHidden, 'email address', 'email addresses') + ' hidden'] : []),
    plural(sum.changesApplied, 'change', 'changes') + ' you approved',
  ];
  return <Text size="small"><Strong>{sum.capped ? 'Your most recent activity: ' : 'Your last 30 days: '}</Strong>{parts.join(' · ')}</Text>;
}

const App = () => {
  const [tab, setTab] = useState(0);
  const [pending, setPending] = useState(0);
  // Review 2: each tab reloads only when it is opened (opens[i] counts its openings); the strip refreshes on its own
  // key, bumped by tab changes and by anything the person does (a run, an approval).
  const [opens, setOpens] = useState([0, 0, 0, 0, 0]);
  const [stripKey, setStripKey] = useState(0);
  const activity = () => setStripKey((k) => k + 1);
  const countPending = () => invoke('proposals').then((r) => setPending(Array.isArray(r) ? r.length : 0)).catch(() => {});
  useEffect(() => { countPending(); }, []);
  // After practice data is removed, suggestions on exactly those work items (now gone) can never be approved: clear
  // them (UX review 7). Review 1: only the removed keys, and the result is reported, not swallowed.
  const clearGone = async (keys) => {
    let res = null;
    try {
      const k = new Set(keys || []);
      const rows = await invoke('proposals');
      const ids = (rows || []).filter((p) => k.has(p.key) && p.now?.gone && !p.busy).map((p) => p.id);
      res = { ok: true, n: 0 };
      if (ids.length) { const r = await invoke('reject', { ids }); res = { ok: !r?.failed, n: r?.rejected || 0 }; }
    } catch { res = { ok: false, n: 0 }; }
    countPending();
    return res;
  };
  return (
    <Stack space="space.200">
      <Text>Let AI answer big Jira questions safely. Questions run inside Atlassian as you, profile fields are removed before they run, email addresses in work item text are hidden on the way out, and only the answer, with a short note, comes out.</Text>
      <TrustStrip refreshKey={stripKey} />
      <Tabs id="distill-tabs" selected={tab} onChange={(i) => { setTab(i); setOpens((o) => o.map((n, k) => (k === i ? n + 1 : n))); activity(); }}>
        <TabList>
          <Tab>Try it</Tab>
          <Tab>{pending ? `Approvals (${pending})` : 'Approvals'}</Tab>
          <Tab>Receipts</Tab>
          <Tab>Connect your AI</Tab>
          <Tab>Practice data</Tab>
        </TabList>
        <TabPanel><TryIt goPractice={() => { setTab(4); setOpens((o) => o.map((n, k) => (k === 4 ? n + 1 : n))); }} onProposed={countPending} onRan={activity} /></TabPanel>
        <TabPanel><Approvals onChange={setPending} onActed={activity} refreshKey={opens[1]} /></TabPanel>
        <TabPanel><Receipts refreshKey={opens[2]} /></TabPanel>
        <TabPanel><Connect refreshKey={opens[3]} /></TabPanel>
        <TabPanel><PracticeData onRemoved={clearGone} /></TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
