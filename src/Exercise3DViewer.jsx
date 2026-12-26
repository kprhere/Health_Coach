// ============================================================
// Exercise3DViewer.jsx - interactive TalktoFit 3D exercise player
// Lazy-loads Three.js + exercise3dPlayer only when opened (or prewarmed on idle).
// In production, reuses a persistent warm WebGL stage via acquireSharedPlayer
// so opening/switching exercises is near-instant with zero shader recompiles.
// Renders no <ul>/<li> or <a> so ExerciseGuide sheet invariants stay intact.
// ============================================================
import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';

let cachedWebGL = null;

function canRenderWebGL() {
  if (cachedWebGL !== null) return cachedWebGL;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    cachedWebGL = Boolean(gl);
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext();
  } catch {
    cachedWebGL = false;
  }
  return cachedWebGL;
}

const SPEEDS = [0.25, 0.5, 1, 2];

export function Exercise3DViewer({ slug, defaultSex = 'male', loadPlayer }) {
  const supported = Boolean(loadPlayer) || canRenderWebGL();
  const isMocked = Boolean(loadPlayer);
  const canvasRef = useRef(null);
  const hostRef = useRef(null);
  const handleRef = useRef(null);
  const releaseRef = useRef(null);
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
  const [showSpinner, setShowSpinner] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  playingRef.current = playing;
  speedRef.current = speed;

  useEffect(() => {
    if (status !== 'loading') {
      setShowSpinner(false);
      return undefined;
    }
    const id = setTimeout(() => setShowSpinner(true), 120);
    return () => clearTimeout(id);
  }, [status]);

  useEffect(() => {
    if (!supported) return undefined;
    let active = true;

    const onMuscle = (hit) => {
      setMistake(null);
      setWrong(false);
      playerRef.current?.compare(null, false);
      setMuscle((cur) => {
        const next = hit === cur ? 0 : hit;
        playerRef.current?.select(next);
        return next;
      });
    };

    async function load() {
      setStatus('loading');
      try {
        const loader = loadPlayer || (() => import('./exercise3dPlayer.js'));
        const mod = await loader();
        if (!active) return;

        if (!playerRef.current || playerRef.current.disposed) {
          if (playerRef.current?.disposed) {
            handleRef.current = null;
            releaseRef.current = null;
            playerRef.current = null;
          }
          if (!isMocked && mod.acquireSharedPlayer && hostRef.current) {
            const handle = mod.acquireSharedPlayer(hostRef.current, { onMuscle });
            handleRef.current = handle;
            releaseRef.current = mod.releaseSharedPlayer ?? null;
            playerRef.current = handle.player;
          } else if (canvasRef.current) {
            playerRef.current = new mod.ExercisePlayer(canvasRef.current, { onMuscle });
          }
          if (playerRef.current) playerRef.current.speed = speedRef.current;
        }

        const cachedCat = !isMocked && mod.getCachedCatalog ? mod.getCachedCatalog() : null;
        if (cachedCat) catalogRef.current = cachedCat;

        if (isMocked) {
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
          return;
        }

        // Production path: never block scene load on catalog.json.
        setMuscle(0);
        setMistake(null);
        setWrong(false);
        const immediateItem = catalogRef.current?.get(slug) ?? null;
        let sharesArg;
        if (immediateItem) {
          setEntry(immediateItem);
          sharesArg = (immediateItem.muscles || []).map((m) => m.share);
        } else {
          const catPromise = mod.loadCatalog();
          catPromise.then((cat) => {
            if (!active) return;
            catalogRef.current = cat;
            const found = cat.get(slug) ?? null;
            if (found) setEntry(found);
          }).catch(() => {});
          sharesArg = catPromise.then((cat) => (cat.get(slug)?.muscles || []).map((m) => m.share)).catch(() => null);
        }

        const loaded = await playerRef.current.load(slug, sex, sharesArg);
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
  }, [slug, sex, attempt, supported, loadPlayer, isMocked]);

  useEffect(() => () => {
    if (handleRef.current) {
      const handle = handleRef.current;
      const release = releaseRef.current;
      handleRef.current = null;
      releaseRef.current = null;
      playerRef.current = null;
      if (release) {
        release(handle);
        return;
      }
      handle.player?.dispose();
      handle.canvas?.remove();
      return;
    }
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
        {isMocked ? (
          <canvas
            ref={canvasRef}
            className="guide-3d-canvas"
            aria-label="Interactive 3D exercise demonstration. Drag to rotate, pinch or scroll to zoom."
          />
        ) : (
          <div ref={hostRef} className="guide-3d-host" />
        )}
        {status === 'ready' ? <span className="guide-3d-hint">Drag to turn · tap muscle</span> : null}
        {status === 'loading' && showSpinner ? <div className="guide-3d-overlay" role="status">Loading 3D demo…</div> : null}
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
