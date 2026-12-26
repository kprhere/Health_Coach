// "How to" button plus its sheet: setup, steps, cue and common mistake for one
// exercise. Used by every logger and by the warm-up / cardio rows.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, ExternalLink } from 'lucide-react';
import { Sheet } from './components.jsx';
import { exerciseMeta } from './helpers.js';
import { howToFor, movekitUrl, demo3dFor } from './howTo.js';
import { Exercise3DViewer } from './Exercise3DViewer.jsx';

export function ExerciseGuide({ name, state, loadPlayer }) {
  const [open, setOpen] = useState(false);
  const guide = howToFor(name);
  const meta = exerciseMeta(name, state);
  // Custom machines have no steps, but may have the cue the user typed in.
  if (!guide && !meta.cue) return null;
  const link = movekitUrl(name);
  const slug3d = demo3dFor(name);
  const defaultSex = state?.profile?.gender?.toLowerCase() === 'female' ? 'female' : 'male';
  const warm = () => {
    if (!slug3d || loadPlayer) return;
    void import('./exercise3dPlayer.js')
      .then((m) => m.prefetchExercise3d?.(slug3d, defaultSex))
      .catch(() => {});
  };
  return (
    <>
      <button
        className="btn xs ghost guide-btn"
        onClick={() => setOpen(true)}
        onPointerEnter={warm}
        onTouchStart={warm}
        onFocus={warm}
        aria-label={`How to do ${name}`}
      >
        <BookOpen size={14} /> How to
      </button>
      {/* Portal: cards are not a safe parent for a fixed overlay. React still
          bubbles its clicks to the logger, so stop them here. */}
      {open ? createPortal(
        <div onClick={(e) => e.stopPropagation()}>
          <Sheet title={name} onClose={() => setOpen(false)}>
            <div className="guide">
              {slug3d ? <Exercise3DViewer key={slug3d} slug={slug3d} defaultSex={defaultSex} loadPlayer={loadPlayer} /> : null}
              {meta.p ? <p className="guide-muscles"><b>Works:</b> {meta.p}{meta.s && meta.s !== '-' ? `. Also ${meta.s}` : ''}</p> : null}
              {guide ? (
                <>
                  <h4>Set up</h4>
                  <p>{guide.setup}</p>
                  <h4>Steps</h4>
                  <ol>{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
                </>
              ) : null}
              {meta.cue ? <p><b>Remember:</b> {meta.cue}.</p> : null}
              {meta.err ? <p className="guide-avoid"><b>Avoid:</b> {meta.err}.</p> : null}
              {link ? <a className="btn block" href={link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> 3D demo on MoveKit (online)</a> : null}
            </div>
          </Sheet>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
