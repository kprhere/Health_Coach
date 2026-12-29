// ============================================================
// loggers.jsx - block-aware Train logging
// single | dropset use straight-set logging.
// superset | circuit | finisher use round-based logging.
// Exercise history + volume flow through both paths (see helpers.allSetRecords).
// ============================================================
import React, { useState } from 'react';
import {
  Plus, Copy, Trash2, MoreHorizontal, Repeat, Check, RefreshCw, Search, Sparkles, Calculator,
} from 'lucide-react';
import {
  makeSet, makeCell, cellDone, roundDone, getLastSession, getBestPerformance,
  getNextTarget, rxForExercise, e1rm, restartSuggestion, exerciseMeta, exerciseNames,
  duplicateLastSet, recommendedCustomAlternates, setHasPerformanceData,
  isTimedExercise, plateBreakdown, totalFromOneSide, nextSetToFill, loadingKind, machineStartLb, PLATE_OPTIONS, platesOf,
  suggestedReplacements, searchExercises, exerciseLibrary, finishEntry, reopenEntry,
} from './helpers.js';
import { RestTimer } from './components.jsx';
import { ExerciseGuide } from './ExerciseGuide.jsx';

const FORM_OPTS = ['', 'Clean', 'OK', 'Breakdown'];

function PainScale({ value, onChange }) {
  return (
    <div className="scale red">
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <button key={n} className={value === n ? 'on' : ''} onClick={() => onChange(n)}>{n}</button>
      ))}
    </div>
  );
}

// Replace-with picker: a search box instead of a long dropdown. Before typing
// it shows the best swaps for this exercise; typing searches name, main
// muscle, other muscles and equipment ("lat", "hammer row", "triceps").
function ReplaceSelect({ value, onChange, state, targetName }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const suggested = targetName ? suggestedReplacements(targetName, state) : [];
  const results = query.trim() ? searchExercises(query, state, targetName) : [];
  const pick = (name) => { onChange(name); setOpen(false); setQuery(''); };
  const lib = exerciseLibrary(state);
  const sub = (name) => [lib[name] && lib[name].p, lib[name] && lib[name].eq].filter(Boolean).join(' · ');

  if (!open) {
    return (
      <div className="replace-closed">
        <button className="btn xs" onClick={() => setOpen(true)} aria-label="Replacement exercise" aria-expanded="false">
          <Search size={13} /> {value ? `Replaced with ${value}` : 'Replace with...'}
        </button>
        {value ? <button className="btn xs ghost" onClick={() => onChange('')}>Use planned exercise</button> : null}
        {!value && suggested[0] ? (
          <button className="btn xs ghost" onClick={() => onChange(suggested[0])} aria-label={`Machine taken: use ${suggested[0]}`}>Taken? Use {suggested[0]}</button>
        ) : null}
      </div>
    );
  }

  const list = query.trim() ? results : suggested;
  return (
    <div className="replace-picker">
      <div className="replace-search">
        <Search size={15} />
        <input
          aria-label="Search replacement exercise" className="input" autoFocus enterKeyHint="search"
          value={query} onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && list.length) pick(list[0]); if (event.key === 'Escape') setOpen(false); }}
          placeholder="Search: lat, hammer row, triceps, cable"
        />
        <button className="btn xs ghost" onClick={() => { setOpen(false); setQuery(''); }}>Cancel</button>
      </div>
      <div className="replace-label">{query.trim() ? `${results.length} match${results.length === 1 ? '' : 'es'}` : 'Best swaps for this exercise'}</div>
      {list.length ? (
        <ul className="replace-list" role="listbox" aria-label="Replacement options">
          {list.map((name) => (
            <li key={name}>
              <button role="option" aria-selected={value === name} className={value === name ? 'on' : ''} onClick={() => pick(name)}>
                <span>{name}</span>
                <small>{sub(name)}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="hint">{query.trim() ? 'No match. Try a muscle like "back" or equipment like "cable".' : 'Type to search the exercise library.'}</div>
      )}
    </div>
  );
}

// details panel shared by single-set and round-cell
function Detail({ data, patch, onDelete, skipReplace, onSkipToggle, onReplace, state, targetName }) {
  return (
    <div className="cell-detail">
      <div className="field-row cols-3">
        <div className="field" style={{ margin: 0 }}>
          <label>Rest used (s)</label>
          <input aria-label="Rest used (s)" className="input mono" inputMode="numeric" value={data.restSec} onChange={(e) => patch('restSec', e.target.value)} />
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label>Form</label>
          <select aria-label="Form" className="select" value={data.form} onChange={(e) => patch('form', e.target.value)}>
            {FORM_OPTS.map((f) => <option key={f} value={f}>{f || '-'}</option>)}
          </select>
        </div>
        <div className="field" style={{ margin: 0 }}>
          <label>Tempo done</label>
          <input aria-label="Tempo done" className="input mono" value={data.tempo || ''} onChange={(e) => patch('tempo', e.target.value)} placeholder="3-1-1" />
        </div>
      </div>
      <div className="field" style={{ marginTop: 10 }}>
        <label>Pain (0 none, 5 stop)</label>
        <PainScale value={data.pain || 0} onChange={(v) => patch('pain', v)} />
      </div>
      <div className="field" style={{ marginTop: 10, marginBottom: skipReplace ? 10 : 0 }}>
        <label>Notes</label>
        <textarea aria-label="Notes" className="textarea" value={data.notes} onChange={(e) => patch('notes', e.target.value)} placeholder="Felt strong, add weight next time" />
      </div>
      {skipReplace ? (
        <div className="btn-row">
          <button className="btn xs" onClick={onSkipToggle}>{data.skipped ? 'Un-skip' : 'Skip exercise'}</button>
          <ReplaceSelect value={data.replacedWith} onChange={onReplace} state={state} targetName={targetName} />
        </div>
      ) : null}
      {data.skipped ? (
        <div className="field" style={{ marginTop: 10 }}>
          <label>Skip reason</label>
          <input className="input" value={data.skipReason || ''} onChange={(e) => patch('skipReason', e.target.value)} placeholder="Machine taken, shoulder tight..." />
        </div>
      ) : null}
      {onDelete ? <button className="btn xs danger" style={{ marginTop: 10 }} onClick={onDelete}><Trash2 size={13} /> Delete set</button> : null}
    </div>
  );
}

// target chips
function TargetLine({ chips }) {
  return (
    <div className="target-line">
      {chips.map((c, i) => (
        <span key={i} className={`tt ${c.rest ? 'rest' : ''}`}>{c.k} <b>{c.v}</b></span>
      ))}
    </div>
  );
}

// last / best / next-target grid for one exercise
function HistoryGrid({ name, state, rx }) {
  const last = getLastSession(name, state);
  const best = getBestPerformance(name, state);
  const next = getNextTarget(name, state, rx);
  return (
    <div className="hist-block">
      <div className="hb">
        <div className="hb-k">Last workout{last ? ` · ${last.date}` : ''}</div>
        <div className="hb-v">
          {last ? last.sets.map((s, i) => <span key={i}>{s.weight} x {s.reps}{s.rpe != null ? ` @ ${s.rpe}` : ''}{i < last.sets.length - 1 ? ', ' : ''}</span>) : <span className="faint">No history</span>}
        </div>
      </div>
      <div className="hb">
        <div className="hb-k">Personal best</div>
        <div className="hb-v">{best ? <>Max {best.maxWeight} lb · e1RM {Math.round(best.e1rm)} lb<br />{best.maxReps} reps · volume {Math.round(best.bestVolume).toLocaleString()}</> : <span className="faint">-</span>}</div>
      </div>
      <div className="hb target" style={{ gridColumn: '1 / -1' }}>
        <div className="hb-k">Coach target today</div>
        <div className="hb-v">{next.text}<br /><span className="faint" style={{ fontSize: 10.5 }}>{next.note}</span></div>
      </div>
    </div>
  );
}

function ExerciseNote({ name, state, setExerciseNote }) {
  if (!setExerciseNote) return null;
  return (
    <div className="field exercise-note">
      <label>Exercise note · saved for every workout</label>
      <textarea className="textarea" aria-label={`${name} persistent note`} value={(state.exerciseNotes && state.exerciseNotes[name]) || ''} onChange={(event) => setExerciseNote(name, event.target.value)} placeholder="Rack height, machine setting, grip, or a cue to remember next time" />
    </div>
  );
}

// Why the bar cannot be loaded, in words. Without these the panel reported
// every bad input as "0 lb per side cannot be loaded with standard plates".
const PLATE_HINTS = {
  empty: 'Enter the total weight, including the bar.',
  'no-bar': 'Enter the bar weight. A blank field is not a 0 lb bar.',
  invalid: 'Enter the total and the bar as numbers.',
  'below-bar': 'That total is lighter than the bar on its own.',
};

// The heaviest set logged so far, which is the one you are walking to the rack
// to load — not the first row, which is usually a warm-up.
function heaviestLogged(sets = []) {
  const top = sets
    .map((set) => Number(set.weight))
    .filter((weight) => Number.isFinite(weight) && weight > 0)
    .reduce((max, weight) => (weight > max ? weight : max), 0);
  return top ? String(top) : '';
}

// Starting weight for what the plates sit on. Barbell is the standard 45 lb
// Olympic bar; Smith bars are counterbalanced and vary by machine; a
// plate-loaded machine logs plates only, so it starts at 0.
const BASE_DEFAULT = { barbell: '45', smith: '15', machine: '0' };
const BASE_LABEL = { barbell: 'Bar (lb)', smith: 'Smith bar (lb)', machine: 'Machine start (lb)' };
const BASE_HINT = {
  barbell: 'Standard Olympic bar is 45 lb. Change it for an EZ or lighter bar.',
  smith: 'Smith bars weigh less than 45. Check the label on the machine and enter it once; it is remembered.',
  machine: 'Logs plates only (machine start 0) so your numbers stay comparable week to week.',
};
const baseKey = (name) => `hc.plateBase.${name}`;
function readBase(name, kind) {
  const start = kind === 'machine' ? machineStartLb(name) : null;
  try {
    const saved = localStorage.getItem(baseKey(name));
    // A known machine start replaces the old "plates only" 0.
    if (saved !== null && saved !== '' && !(start !== null && Number(saved) === 0)) return saved;
  } catch (e) { /* storage blocked */ }
  return start !== null ? String(start) : BASE_DEFAULT[kind];
}
function saveBase(name, value) {
  try { localStorage.setItem(baseKey(name), value); } catch (e) { /* storage blocked */ }
}
const fmtLb = (n) => String(Math.round(n * 100) / 100);

function PlateCalculator({ name, kind, initialWeight = '', sets = [], onUse, plates, onSetPlates }) {
  const [editPlates, setEditPlates] = useState(false);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState('side');
  const [stack, setStack] = useState([]);
  const [side, setSide] = useState('');
  const [base, setBaseState] = useState(() => readBase(name, kind));
  const [target, setTarget] = useState(initialWeight);
  const setBase = (value) => { setBaseState(value); saveBase(name, value); };

  const sideWeight = stack.length ? stack.reduce((sum, plate) => sum + plate, 0) : side;
  const loaded = totalFromOneSide(sideWeight, base);
  const reverse = plateBreakdown(target, kind === 'machine' ? (base || '0') : base, plates);
  const fillIdx = nextSetToFill(sets);
  const useLabel = fillIdx >= 0 ? `Use for set ${fillIdx + 1}` : 'Add as new set';

  const tap = (plate) => { setSide(''); setStack((cur) => [...cur, plate]); };
  const clear = () => { setStack([]); setSide(''); };
  const toggle = () => {
    if (!open && !target && initialWeight) setTarget(String(initialWeight));
    setOpen((value) => !value);
  };
  const use = () => {
    if (loaded.total === null) return;
    onUse(fmtLb(loaded.total));
    clear();
  };

  return (
    <div className="plate-calculator">
      <button className="btn xs ghost" onClick={toggle} aria-expanded={open}><Calculator size={13} /> Plate loader</button>
      {open ? (
        <div className="plate-panel">
          <div className="plate-tabs" role="tablist">
            <button role="tab" aria-selected={mode === 'side'} className={mode === 'side' ? 'on' : ''} onClick={() => setMode('side')}>One side → total</button>
            <button role="tab" aria-selected={mode === 'total'} className={mode === 'total' ? 'on' : ''} onClick={() => setMode('total')}>Total → plates</button>
          </div>

          {mode === 'side' ? (
            <>
              <div className="plate-label">Tap the plates on ONE side</div>
              <div className="plate-chips" style={{ gridTemplateColumns: `repeat(${Math.min(plates.length, 6)}, minmax(0, 1fr))` }}>
                {plates.map((plate) => (
                  <button key={plate} className="plate-chip" onClick={() => tap(plate)} aria-label={`Add ${plate} lb plate`}>{plate}</button>
                ))}
              </div>
              <div className="field-row cols-2">
                <div className="field">
                  <label htmlFor={`side-${name}`}>One side (lb)</label>
                  <input id={`side-${name}`} aria-label="One side weight" className="input mono" inputMode="decimal"
                    value={stack.length ? fmtLb(sideWeight) : side}
                    onChange={(event) => { setStack([]); setSide(event.target.value); }} placeholder="70" />
                </div>
                <div className="field">
                  <label htmlFor={`base-${name}`}>{BASE_LABEL[kind]}</label>
                  <input id={`base-${name}`} aria-label="Bar weight" className="input mono" inputMode="decimal" value={base} onChange={(event) => setBase(event.target.value)} />
                </div>
              </div>
              {stack.length ? <div className="plate-stack">One side: {stack.join(' + ')} <button className="btn xs ghost" onClick={() => setStack((cur) => cur.slice(0, -1))}>Undo</button> <button className="btn xs ghost" onClick={clear}>Clear</button></div> : null}
              <div className="plate-total">
                {loaded.total === null
                  ? <span className="faint">{loaded.reason === 'invalid' ? 'Enter numbers only.' : 'Tap plates or type one side.'}</span>
                  : <><span className="faint">{fmtLb(Number(sideWeight))} × 2{Number(base) > 0 ? ` + ${fmtLb(Number(base))}` : ''} =</span> <b>{fmtLb(loaded.total)} lb</b></>}
                <button className="btn xs primary" disabled={loaded.total === null} onClick={use}>{useLabel}</button>
              </div>
              <div className="hint">{BASE_HINT[kind]}{kind === 'machine' && machineStartLb(name) !== null ? ` Sticker start ${machineStartLb(name)} lb is counted in the total.` : ''}</div>
            </>
          ) : (
            <>
              <div className="field-row cols-2">
                <div className="field"><label>Target total (lb)</label><input aria-label="Plate calculator target" className="input mono" inputMode="decimal" value={target} onChange={(event) => setTarget(event.target.value)} placeholder="225" /></div>
                <div className="field"><label>{BASE_LABEL[kind]}</label><input aria-label="Bar weight for target" className="input mono" inputMode="decimal" value={base} onChange={(event) => setBase(event.target.value)} /></div>
              </div>
              {reverse.reason
                ? <div className="hint">{PLATE_HINTS[reverse.reason]}</div>
                : <div className={`plate-result ${reverse.exact ? '' : 'warn'}`}><b>Each side:</b> {reverse.plates.length ? reverse.plates.map(({ plate, count }) => `${count} × ${plate}`).join(' + ') : 'no plates'}{reverse.exact ? '' : ` · ${reverse.remainder} lb per side cannot be loaded with standard plates`}</div>}
            </>
          )}
          {onSetPlates ? (
            <div className="plate-inventory">
              <button type="button" className="btn xs ghost" onClick={() => setEditPlates((v) => !v)} aria-expanded={editPlates}>Your plates ({plates.join(', ')})</button>
              {editPlates ? (
                <div className="plate-chips plate-options" role="group" aria-label="Plates this gym has">
                  {PLATE_OPTIONS.map((plate) => {
                    const on = plates.includes(plate);
                    return (
                      <button key={plate} type="button" className={`plate-chip ${on ? 'on' : 'off'}`} aria-pressed={on}
                        onClick={() => onSetPlates(on ? plates.filter((p) => p !== plate) : [...plates, plate])}>{plate}</button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ============================================================
// SINGLE + DROPSET
// ============================================================
export function SingleLogger({ block, entry, plan, state, onMutate, setRestart, setExerciseNote, setSetting }) {
  const [openIdx, setOpenIdx] = useState(-1);
  const ex = block.exercises[0];
  const name = entry.replacedWith || entry.exName || ex.name;
  const meta = exerciseMeta(name, state);
  const rx = { repLow: ex.repLow, repHigh: ex.repHigh, rpe: ex.rpe, sets: ex.sets };
  const isDrop = block.blockType === 'dropset';
  const rs = restartSuggestion(name, state);
  const rw = (state.restartWeights && state.restartWeights[name]) || { old: '', pct: '' };
  const smartAlternates = recommendedCustomAlternates(ex.name, state, 2);
  const timed = isTimedExercise(name, state, `${ex.repLow || ''}-${ex.repHigh || ''}`);
  const plateKind = timed ? null : loadingKind(name, meta.eq || '');
  const useLoaded = (weight) => onMutate((e) => {
    const i = nextSetToFill(e.sets);
    if (i >= 0) {
      e.sets[i].weight = weight;
      delete e.sets[i].missed;
      delete e.sets[i].autoMissed;
    } else {
      e.sets.push({ ...makeSet(), weight });
    }
    if (e.skipped) { e.skipped = false; e.skipReason = ''; }
  });
  const addWarmup = () => {
    setOpenIdx((cur) => (cur >= 0 ? cur + 1 : -1));
    onMutate((e) => { e.sets.unshift({ ...makeSet(), isWarmup: true }); });
  };

  const setField = (i, f, v) => onMutate((e) => {
    const set = e.sets[i];
    set[f] = v;
    // Typing a result into a missed or skipped exercise means it was done after all.
    if (['weight', 'reps', 'seconds'].includes(f) && String(v).trim() !== '') {
      delete set.missed;
      delete set.autoMissed;
      if (e.skipped) { e.skipped = false; e.skipReason = ''; }
    }
  });
  const toggleMissed = (i) => onMutate((e) => {
    const set = e.sets[i];
    if (set.missed) { delete set.missed; delete set.autoMissed; } else { set.missed = true; delete set.autoMissed; }
  });
  const finish = () => onMutate((e) => { if (e.completed) reopenEntry(e); else finishEntry(e); });
  const missedCount = entry.sets.filter((x) => x.missed).length;
  const addSet = (drop) => onMutate((e) => { e.sets.push({ ...makeSet(), isDrop: !!drop }); });
  const delSet = (i) => onMutate((e) => { e.sets.splice(i, 1); });
  const copyLast = () => onMutate((e) => {
    const next = duplicateLastSet(e.sets);
    e.sets = next;
    if (e.skipped && next.some(setHasPerformanceData)) { e.skipped = false; e.skipReason = ''; }
  });
  const toggleSkip = () => onMutate((e) => {
    e.skipped = !e.skipped;
    if (!e.skipped) e.skipReason = '';
  });
  const replace = (nm) => onMutate((e) => {
    e.replacedWith = nm;
    if (nm && e.skipped) { e.skipped = false; e.skipReason = ''; }
  });

  const chips = [
    { k: 'Sets', v: ex.sets },
    { k: timed ? 'Hold' : 'Reps', v: `${ex.repLow}-${ex.repHigh}${timed ? 's' : ''}` },
    { k: 'RPE', v: ex.rpe },
    { k: 'Rest', v: `${ex.restSec}s`, rest: true },
    { k: 'Tempo', v: ex.tempo },
  ];

  return (
    <div>
      <div className="btn-row" style={{ marginBottom: 6, alignItems: 'center' }}>
        <span className="chip">{meta.p || 'Exercise'}</span>
        {entry.replacedWith ? <span className="chip amber">Replaced</span> : null}
        {entry.skipped ? <span className="chip red">Skipped</span> : null}
        <ExerciseGuide key={name} name={name} state={state} />
      </div>
      <TargetLine chips={chips} />
      {isDrop ? <div className="hint">Drop set: hit the top set near failure, then strip the weight and keep going. Add each drop as a row below.</div> : null}
      {meta.cue ? <div className="hint"><b style={{ color: 'var(--muted)' }}>Cue:</b> {meta.cue}. <b style={{ color: 'var(--muted)' }}>Avoid:</b> {meta.err}.</div> : null}
      {meta.eos ? <div className="hint">EOS option: {meta.eos}. Substitute: {meta.sub}.</div> : null}

      {smartAlternates.length ? (
        <div className="smart-swap" role="note">
          <div className="smart-swap-copy">
            <Sparkles size={16} aria-hidden="true" />
            <span><b>Your equipment fits this slot</b><small>Swap without adding extra weekly volume.</small></span>
          </div>
          <div className="smart-swap-actions">
            {smartAlternates.map(({ name: option }) => (
              <button key={option} className="smart-swap-btn" onClick={() => replace(option)} aria-label={`Replace ${ex.name} with ${option}`}>
                {option}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {setRestart ? (
        <div className="restart">
          <div className="restart-lead"><b>Restart load</b> <span className="faint">{rs.hasOld ? `${rs.pct}% of ${rs.old} lb old working weight` : 'enter your old working weight to get a restart target'}</span></div>
          <div className="restart-in">
            <div className="field" style={{ margin: 0 }}><label>Old wt (lb)</label><input className="input mono" inputMode="decimal" value={rw.old ?? ''} placeholder="lb" onChange={(e) => setRestart(name, 'old', e.target.value)} /></div>
            <div className="field" style={{ margin: 0 }}><label>Restart %</label><input className="input mono" inputMode="numeric" value={rw.pct ?? ''} placeholder="70" onChange={(e) => setRestart(name, 'pct', e.target.value)} /></div>
            <div className="restart-out">{rs.hasOld ? <><span className="faint">Suggested</span><b>{rs.suggested} lb</b></> : <span className="faint">Set baseline today</span>}</div>
            {rs.hasOld ? <button type="button" className="btn xs" onClick={() => onMutate((e) => {
              const t = e.sets.find((x) => !x.isWarmup && !x.missed) || e.sets.find((x) => !x.isWarmup);
              if (t) {
                t.weight = String(rs.suggested);
                delete t.missed;
                delete t.autoMissed;
              }
              if (e.skipped) { e.skipped = false; e.skipReason = ''; }
            })}>Use</button> : null}
          </div>
        </div>
      ) : null}

      <ExerciseNote name={name} state={state} setExerciseNote={setExerciseNote} />
      {plateKind ? <PlateCalculator key={name} name={name} kind={plateKind} initialWeight={heaviestLogged(entry.sets)} sets={entry.sets} onUse={useLoaded} plates={platesOf(state)} onSetPlates={setSetting ? (list) => setSetting('plates', list.length ? list : [45]) : null} /> : null}
      {!timed ? <HistoryGrid name={name} state={state} rx={rx} /> : <div className="hint">Timed hold: enter the completed seconds for each set. Weight is optional.</div>}

      {entry.skipped ? (
        <div className="cell-status" style={{ marginBottom: 8 }}>
          <span>Skipped · excluded from history</span>
          <button type="button" className="btn xs" onClick={toggleSkip}>Un-skip</button>
        </div>
      ) : null}

      <div className="set-head">
        <span>#</span><span>Weight</span><span>{timed ? 'Seconds' : 'Reps'}</span><span>RPE</span><span></span>
      </div>
      {entry.sets.map((s, i) => (
        <div key={i}>
          <div className="set-row">
            <span className="set-n">{s.missed ? <span className="tag-missed" title="Missed set">MISS</span> : s.isWarmup ? <span className="tag-drop" style={{ color: 'var(--cyan)', background: 'rgba(52,208,222,0.12)' }}>W</span> : s.isDrop ? <span className="tag-drop">DROP</span> : i + 1}</span>
            <input aria-label={`Set ${i + 1} weight`} inputMode="decimal" value={s.weight} placeholder="lb" onChange={(e) => setField(i, 'weight', e.target.value)} />
            <input aria-label={`Set ${i + 1} ${timed ? 'seconds' : 'reps'}`} inputMode="numeric" value={timed ? (s.seconds || '') : s.reps} placeholder={timed ? 'sec' : 'reps'} onChange={(e) => setField(i, timed ? 'seconds' : 'reps', e.target.value)} />
            <input aria-label={`Set ${i + 1} RPE`} inputMode="decimal" value={s.rpe} placeholder="rpe" onChange={(e) => setField(i, 'rpe', e.target.value)} />
            <button className="set-del" onClick={() => setOpenIdx(openIdx === i ? -1 : i)} aria-label={`Set ${i + 1} details`} aria-expanded={openIdx === i}><MoreHorizontal size={16} /></button>
          </div>
          {s.rpe !== '' && !isNaN(parseFloat(s.rpe)) ? <div className="rir-hint">Auto RIR {Math.max(0, 10 - parseFloat(s.rpe))}{s.isWarmup ? ' · warm-up, excluded from history' : ''}</div> : null}
          {openIdx === i ? (
            <>
              {!s.isWarmup ? <div className="btn-row" style={{ margin: '6px 0' }}><button className={`btn xs ${s.missed ? 'primary' : ''}`} onClick={() => toggleMissed(i)} aria-pressed={!!s.missed}>{s.missed ? 'Missed · tap to undo' : 'Mark set missed'}</button></div> : null}
              <Detail data={s} patch={(f, v) => setField(i, f, v)} onDelete={() => { delSet(i); setOpenIdx(-1); }} />
            </>
          ) : null}
        </div>
      ))}

      <div className="btn-row" style={{ marginTop: 10 }}>
        <button type="button" className="btn xs" onClick={() => addSet(false)}><Plus size={13} /> Set</button>
        <button type="button" className="btn xs ghost" onClick={addWarmup}><Plus size={13} /> Warm-up</button>
        {entry.sets.length ? <button type="button" className="btn xs" onClick={copyLast}><Copy size={13} /> Copy last</button> : null}
        {isDrop ? <button type="button" className="btn xs" onClick={() => addSet(true)}><Plus size={13} /> Drop</button> : null}
        {!entry.skipped ? <button type="button" className="btn xs ghost" onClick={toggleSkip}>Skip</button> : null}
        {!entry.skipped ? <button type="button" className={`btn xs ${entry.completed ? 'primary' : ''}`} onClick={finish} aria-pressed={!!entry.completed}><Check size={13} /> {entry.completed ? 'Finished · reopen' : 'Finish exercise'}</button> : null}
      </div>
      {missedCount ? <div className="hint" style={{ marginTop: 6 }}>{missedCount} missed {missedCount === 1 ? 'set' : 'sets'}. The exercise still counts as done; missed sets stay out of volume and history.</div> : null}
      <div style={{ marginTop: 8 }}>
        <ReplaceSelect value={entry.replacedWith} onChange={replace} state={state} targetName={ex.name} />
        <div className="hint" style={{ marginTop: 6 }}>Replacement changes exercise history, cues and future targets. Existing set rows and entered weights stay unchanged so nothing is overwritten.</div>
      </div>
    </div>
  );
}

// ============================================================
// SUPERSET / CIRCUIT / FINISHER  (round-based)
// ============================================================
export function RoundsLogger({ block, entry, state, onMutate, setExerciseNote }) {
  const [open, setOpen] = useState({}); // `${ri}:${nm}` -> bool
  const kind = block.blockType;

  const cellField = (ri, nm, f, v) => onMutate((e) => {
    const c = e.rounds[ri].byExercise[nm];
    c[f] = v;
    if (['weight', 'reps', 'seconds'].includes(f) && String(v).trim() !== '') {
      if (c.skipped) { c.skipped = false; c.skipReason = ''; }
      delete c.missed;
      delete c.autoMissed;
    }
  });
  const completeRound = (ri) => onMutate((e) => {
    const rd = e.rounds[ri];
    Object.values(rd.byExercise).forEach((c) => { if (!c.skipped) c.done = true; });
    rd.done = true;
  });
  const uncompleteRound = (ri) => onMutate((e) => {
    const rd = e.rounds[ri]; rd.done = false; e.completed = false;
    Object.values(rd.byExercise).forEach((c) => { c.done = false; if (c.autoMissed) { delete c.missed; delete c.autoMissed; } });
  });
  const copyRound = (ri) => onMutate((e) => {
    if (ri <= 0) return;
    const prev = e.rounds[ri - 1].byExercise;
    Object.keys(e.rounds[ri].byExercise).forEach((nm) => {
      const p = prev[nm];
      if (!p || p.skipped || p.missed) return;
      const dst = e.rounds[ri].byExercise[nm];
      const next = { ...dst, weight: p.weight, reps: p.reps, seconds: p.seconds, rpe: p.rpe };
      if (p.replacedWith && !dst.replacedWith) next.replacedWith = p.replacedWith;
      if (setHasPerformanceData(p)) {
        next.skipped = false;
        next.skipReason = '';
        delete next.missed;
        delete next.autoMissed;
      }
      e.rounds[ri].byExercise[nm] = next;
    });
  });
  const addRound = () => onMutate((e) => {
    const prev = e.rounds[e.rounds.length - 1]?.byExercise;
    const by = {};
    e.exNames.forEach((nm) => {
      by[nm] = { ...makeCell(), replacedWith: prev?.[nm]?.replacedWith || '' };
    });
    e.rounds.push({ done: false, byExercise: by });
  });
  const deleteRound = (ri) => {
    setOpen({});
    onMutate((e) => {
      if (e.rounds.length > 1) e.rounds.splice(ri, 1);
    });
  };
  const completeAll = () => onMutate((e) => { if (e.completed) reopenEntry(e); else finishEntry(e); });
  const cellSkip = (ri, nm) => onMutate((e) => {
    const c = e.rounds[ri].byExercise[nm];
    c.skipped = !c.skipped;
    if (c.skipped) {
      delete c.missed;
      delete c.autoMissed;
    } else {
      c.skipReason = '';
    }
  });
  const cellUnmiss = (ri, nm) => onMutate((e) => {
    const c = e.rounds[ri].byExercise[nm];
    delete c.missed;
    delete c.autoMissed;
  });
  const cellReplace = (ri, nm, name) => onMutate((e) => {
    const c = e.rounds[ri].byExercise[nm];
    c.replacedWith = name;
    if (name) {
      c.skipped = false;
      c.skipReason = '';
      delete c.missed;
      delete c.autoMissed;
    }
  });

  const targetReps = (nm) => { const t = block.exercises.find((x) => x.name === nm); return t ? t.targetReps : ''; };
  const targetRpe = (nm) => { const t = block.exercises.find((x) => x.name === nm); return t ? t.targetRpe : ''; };

  const doneRounds = entry.rounds.filter(roundDone).length;

  return (
    <div>
      <div className="btn-row" style={{ marginBottom: 8 }}>
        {block.exercises.map((x) => <span key={x.name} className="chip">{x.name} {x.targetReps}</span>)}
      </div>
      {block.note ? <div className="hint" style={{ marginBottom: 8 }}>{block.note}</div> : null}
      <div className="target-line" style={{ marginBottom: 4 }}>
        <span className="tt">Rounds <b>{doneRounds}/{entry.plannedRounds}</b></span>
        <span className="tt rest">Rest/round <b>{entry.restAfterRoundSec}s</b></span>
      </div>

      {entry.rounds.map((rd, ri) => {
        const rdDone = roundDone(rd);
        return (
          <div key={ri} className={`round-card ${rdDone ? 'done' : ''}`}>
            <div className="round-head">
              <span className="rh-n">Round {ri + 1}<small> / {entry.plannedRounds}</small></span>
              <div className="btn-row">
                {ri > 0 ? <button className="btn xs ghost" onClick={() => copyRound(ri)}><Copy size={12} /> Copy prev</button> : null}
                {entry.rounds.length > 1 ? <button type="button" className="btn xs ghost" onClick={() => deleteRound(ri)} aria-label={`Delete round ${ri + 1}`} title="Delete round"><Trash2 size={12} /></button> : null}
                <button className="btn xs" onClick={() => (rdDone ? uncompleteRound(ri) : completeRound(ri))}>
                  <Check size={12} /> {rdDone ? 'Done' : 'Complete'}
                </button>
              </div>
            </div>

            {entry.exNames.map((nm) => {
              const c = rd.byExercise[nm];
              const shown = c.replacedWith || nm;
              const timed = isTimedExercise(shown, state, targetReps(nm));
              const last = getLastSession(shown, state);
              const key = `${ri}:${nm}`;
              return (
                <div key={nm} className={`cell ${c.skipped ? 'skipped' : c.missed ? 'missed' : ''}`}>
                  <div className="cell-top">
                    <div className="cell-name" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      {cellDone(c) && !c.skipped && !c.missed ? <Check size={13} color="var(--green)" /> : null}
                      {shown}<span className="rep-hint">{targetReps(nm)} @ RPE {targetRpe(nm)}</span>
                      {c.replacedWith ? <span className="tag-drop" style={{ color: 'var(--amber)', background: 'rgba(246,166,35,0.12)' }}>SWAP</span> : null}
                      {c.skipped ? <span className="tag-drop">SKIPPED</span> : c.missed ? <span className="tag-missed">MISS</span> : null}
                    </div>
                    <ExerciseGuide key={shown} name={shown} state={state} />
                  </div>
                  <div className="cell-inputs">
                    <input aria-label={`Round ${ri + 1} ${shown} weight`} inputMode="decimal" value={c.weight} placeholder="lb" onChange={(e) => cellField(ri, nm, 'weight', e.target.value)} />
                    <input aria-label={`Round ${ri + 1} ${shown} ${timed ? 'seconds' : 'reps'}`} inputMode="numeric" value={timed ? (c.seconds || '') : c.reps} placeholder={timed ? 'sec' : 'reps'} onChange={(e) => cellField(ri, nm, timed ? 'seconds' : 'reps', e.target.value)} />
                    <input aria-label={`Round ${ri + 1} ${shown} RPE`} inputMode="decimal" value={c.rpe} placeholder="rpe" onChange={(e) => cellField(ri, nm, 'rpe', e.target.value)} />
                    <button className="cell-more" onClick={() => setOpen((o) => ({ ...o, [key]: !o[key] }))} aria-label={`${shown} details`} aria-expanded={!!open[key]}><MoreHorizontal size={15} /></button>
                  </div>
                  {c.skipped ? (
                    <div className="cell-status">
                      <span>Skipped · excluded from history</span>
                      <button type="button" className="btn xs" onClick={() => cellSkip(ri, nm)}>Un-skip</button>
                    </div>
                  ) : c.missed ? (
                    <div className="cell-status">
                      <span>Missed · enter weight/reps or undo</span>
                      <button type="button" className="btn xs" onClick={() => cellUnmiss(ri, nm)}>Undo missed</button>
                    </div>
                  ) : null}
                  {last ? <div className="hint" style={{ marginTop: 4 }}>Last: {last.sets.map((s) => `${s.weight}x${s.reps}`).join(', ')}</div> : null}
                  {open[key] ? (
                    <><Detail
                      data={c}
                      patch={(f, v) => cellField(ri, nm, f, v)}
                      skipReplace
                      onSkipToggle={() => cellSkip(ri, nm)}
                      onReplace={(name) => cellReplace(ri, nm, name)}
                      state={state}
                      targetName={nm}
                    /><ExerciseNote name={shown} state={state} setExerciseNote={setExerciseNote} /></>
                  ) : null}
                </div>
              );
            })}

            {rdDone ? <RestTimer seconds={entry.restAfterRoundSec} label="Rest" /> : null}
          </div>
        );
      })}

      <div className="btn-row" style={{ marginTop: 8 }}>
        <button className="btn xs" onClick={addRound}><Plus size={13} /> Round</button>
        <button className={`btn xs ${entry.completed ? 'primary' : ''}`} onClick={completeAll} aria-pressed={!!entry.completed}><Check size={13} /> {entry.completed ? `Finished · reopen` : `Complete ${kind}`}</button>
      </div>
    </div>
  );
}

// dispatcher
export function BlockLogger(props) {
  const t = props.block.blockType;
  if (t === 'single' || t === 'dropset') return <SingleLogger {...props} />;
  return <RoundsLogger {...props} />;
}

// ============================================================
// Add unplanned exercise sheet (creates a single block/entry)
// ============================================================
// positions: [{ id: null|blockId, label }] - null means "at the end". Lets the
// user drop a new exercise exactly where it belongs in the session (e.g.
// between block 6 and 7) instead of always appending it after everything.
export function AddExercisePicker({ onPick, state, positions, defaultPosition }) {
  const [q, setQ] = useState('');
  const [afterId, setAfterId] = useState(() => {
    if (!positions || !positions.length) return null;
    return positions.some((p) => p.id === defaultPosition) ? defaultPosition : positions[0].id;
  });
  const custom = state.customExercises || {};
  const matches = exerciseNames(state).filter((n) => n.toLowerCase().includes(q.toLowerCase()));
  const list = [
    ...matches.filter((name) => custom[name]),
    ...matches.filter((name) => !custom[name]),
  ].slice(0, 40);
  return (
    <div>
      {positions && positions.length ? (
        <div className="field">
          <label>Insert position</label>
          <select className="select" value={afterId ?? '__end__'} onChange={(e) => setAfterId(e.target.value === '__end__' ? null : e.target.value)}>
            {positions.map((p) => <option key={p.id ?? '__end__'} value={p.id ?? '__end__'}>{p.label}</option>)}
          </select>
        </div>
      ) : null}
      <div className="field lib-search">
        <label htmlFor="exercise-library-search">Find an exercise</label>
        <input id="exercise-library-search" className="input" placeholder="Name, muscle, or equipment" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </div>
      <div className="library-summary"><span>{list.length} matches</span><span>Custom equipment is marked</span></div>
      <div className="lib-list">
        {list.map((n) => {
          const m = exerciseMeta(n, state);
          return (
            <button key={n} className="lib-item" onClick={() => onPick(n, afterId)}>
              <b>{n}{custom[n] ? <span className="library-badge">Your equipment</span> : null}</b>
              <span>{m.p} · {m.eq} · {m.use}</span>
            </button>
          );
        })}
        {list.length === 0 ? <div className="empty"><p>No match. Try a different word.</p></div> : null}
      </div>
    </div>
  );
}

export function makeUnplannedEntry(name, state, afterBlockId = null) {
  const id = `x#${Date.now()}`;
  const meta = exerciseMeta(name, state);
  const setCount = Math.max(1, Math.min(10, parseInt(meta.defaultSets, 10) || 3));
  const repLow = Math.max(1, parseInt(meta.repLow, 10) || 8);
  const repHigh = Math.max(repLow, parseInt(meta.repHigh, 10) || 12);
  const rpe = Math.max(1, Math.min(10, parseFloat(meta.rpe) || 8));
  const restSec = Math.max(0, parseInt(meta.restSec, 10) || 90);
  const sets = Array.from({ length: setCount }, () => makeSet());
  return {
    id,
    entry: {
      blockType: 'single', name, exName: name, sets, afterBlockId,
      skipped: false, skipReason: '', replacedWith: '', completed: false, unplanned: true,
    },
    // a synthetic "block" so the logger can render a target line
    block: { id, blockType: 'single', name, exercises: [{ name, sets: setCount, repLow, repHigh, rpe, restSec, tempo: meta.tempo || '2-1-1' }] },
  };
}
