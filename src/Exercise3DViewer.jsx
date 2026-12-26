// ============================================================
// Exercise3DViewer.jsx - interactive TalktoFit 3D exercise player
// Lazy-loads Three.js + exercise3dPlayer only when opened.
// Renders no <ul>/<li> or <a> so ExerciseGuide sheet invariants stay intact.
// ============================================================
import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';

let cachedWebGL = null;

function canRenderWebGL() {
  if (cachedWebGL !== null) return cachedWebGL;
  try {
    const canvas = document.createElement('canvas');
    cachedWebGL = Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    cachedWebGL = false;
  }
  return cachedWebGL;
}

const SPEEDS = [0.25, 0.5, 1, 2];

export function Exercise3DViewer({ slug, defaultSex = 'male', loadPlayer }) {
  const supported = Boolean(loadPlayer) || canRenderWebGL();
  const canvasRef = useRef(null);
  const playerRef = useRef(null);
  const catalogRef = useRef(null);
  const [sex, setSex] = useState(defaultSex === 'female' ? 'female' : 'male');
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [entry, setEntry] = useState(null);
  const [muscle, setMuscle] = useState(0);
  const [mistake, setMistake] = useState(null);
  const [wrong, setWrong] = useState(false);
  const [status, setStatus] = useState('loading');
  const [attempt, setAttempt] = useState(0);
  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  playingRef.current = playing;
  speedRef.current = speed;

  useEffect(() => {
    if (!supported) return undefined;
    let active = true;

    async function load() {
      setStatus('loading');
      try {
        const loader = loadPlayer || (() => import('./exercise3dPlayer.js'));
        const mod = await loader();
        if (!active) return;

        if (!playerRef.current && canvasRef.current) {
          playerRef.current = new mod.ExercisePlayer(canvasRef.current, {
            onMuscle: (hit) => {
              setMistake(null);
              setWrong(false);
              playerRef.current?.compare(null, false);
              setMuscle((cur) => {
                const next = hit === cur ? 0 : hit;
                playerRef.current?.select(next);
                return next;
              });
            },
          });
          playerRef.current.speed = speedRef.current;
        }

        if (!catalogRef.current) {
          catalogRef.current = await mod.loadCatalog();
          if (!active) return;
        }

        const item = catalogRef.current.get(slug);
        if (!item) {
          setStatus('error');
          return;
        }
        setEntry(item);
        setMuscle(0);
        setMistake(null);
        setWrong(false);

        const shares = (item.muscles || []).map((m) => m.share);
        const loaded = await playerRef.current.load(slug, sex, shares);
        if (!active || loaded === false) return;
        if (playingRef.current) playerRef.current.play();
        else playerRef.current.pause();
        setStatus('ready');
      } catch (error) {
        if (!active || error?.name === 'AbortError') return;
        setStatus('error');
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [slug, sex, attempt, supported, loadPlayer]);

  useEffect(() => () => {
    playerRef.current?.dispose();
    playerRef.current = null;
  }, []);

  useEffect(() => {
    if (!playerRef.current) return;
    if (playing) playerRef.current.play();
    else playerRef.current.pause();
  }, [playing]);

  useEffect(() => {
    if (playerRef.current) playerRef.current.speed = speed;
  }, [speed]);

  if (!supported) return null;

  const togglePlay = () => {
    const next = !playing;
    setPlaying(next);
    if (next) playerRef.current?.play();
    else playerRef.current?.pause();
  };

  const pickMuscle = (index) => {
    const next = !mistake && muscle === index ? 0 : index;
    if (mistake) {
      setMistake(null);
      setWrong(false);
      playerRef.current?.compare(null, false);
    }
    setMuscle(next);
    playerRef.current?.select(next);
  };

  const showForm = (nextMistake, showWrong) => {
    const bad = Boolean(nextMistake) && showWrong;
    setMistake(nextMistake);
    setWrong(bad);
    playerRef.current?.compare(nextMistake, bad);
  };

  return (
    <div className="guide-3d">
      <div className="guide-3d-stage">
        <canvas
          ref={canvasRef}
          className="guide-3d-canvas"
          aria-label="Interactive 3D exercise demonstration. Drag to rotate, pinch or scroll to zoom."
        />
        {status === 'ready' ? <span className="guide-3d-hint">Drag to turn · tap muscle</span> : null}
        {status === 'loading' ? <div className="guide-3d-overlay" role="status">Loading 3D demo…</div> : null}
        {status === 'error' ? (
          <div className="guide-3d-overlay" role="status">
            <span>3D demo needs internet the first time you open this exercise. Written steps below work offline.</span>
            <button type="button" className="btn xs" onClick={() => setAttempt((n) => n + 1)}>
              <RotateCcw size={13} /> Try again
            </button>
          </div>
        ) : null}
      </div>

      <div className="guide-3d-bar">
        <button
          type="button"
          className="btn xs"
          onClick={togglePlay}
          aria-label={playing ? 'Pause 3D demo' : 'Play 3D demo'}
          aria-pressed={playing}
        >
          {playing ? <Pause size={13} /> : <Play size={13} />} {playing ? 'Pause' : 'Play'}
        </button>

        <select
          className="select guide-3d-speed"
          aria-label="Playback speed"
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
        >
          {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>

        <div className="pill-toggle guide-3d-sex" role="group" aria-label="Body model">
          <button
            type="button"
            className={sex === 'male' ? 'active' : ''}
            aria-pressed={sex === 'male'}
            onClick={() => setSex('male')}
          >
            Male
          </button>
          <button
            type="button"
            className={sex === 'female' ? 'active' : ''}
            aria-pressed={sex === 'female'}
            onClick={() => setSex('female')}
          >
            Female
          </button>
        </div>
      </div>

      {entry?.muscles?.length ? (
        <div className="guide-3d-chips" role="group" aria-label="Working muscles">
          {entry.muscles.map((m, i) => {
            const active = !mistake && muscle === i + 1;
            return (
              <button
                key={m.name}
                type="button"
                className={`guide-3d-chip ${active ? 'on' : ''}`}
                aria-pressed={active}
                onClick={() => pickMuscle(i + 1)}
              >
                {m.name}
              </button>
            );
          })}
        </div>
      ) : null}

      {entry?.mistakes?.length ? (
        <div className="guide-3d-forms" role="group" aria-label="Form comparison">
          <div className="guide-3d-label">Common mistakes</div>
          <div className="guide-3d-chips">
            {entry.mistakes.map((m) => {
              const active = mistake?.id === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  className={`guide-3d-chip ${active ? (wrong ? 'bad' : 'good') : ''}`}
                  aria-pressed={active}
                  onClick={() => (active && wrong ? showForm(null, false) : showForm(m, true))}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
          {mistake ? (
            <div className="pill-toggle guide-3d-compare" role="group" aria-label="Compare form">
              <button
                type="button"
                className={wrong ? 'active bad' : ''}
                aria-pressed={wrong}
                onClick={() => showForm(mistake, true)}
              >
                Wrong form
              </button>
              <button
                type="button"
                className={!wrong ? 'active good' : ''}
                aria-pressed={!wrong}
                onClick={() => showForm(mistake, false)}
              >
                Correct form
              </button>
              <button
                type="button"
                onClick={() => showForm(null, false)}
              >
                Whole body
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
