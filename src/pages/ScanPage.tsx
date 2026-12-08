import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { addToFolder, db, ensureDefaultFolder } from '../lib/db';
import { identify, type Identification } from '../lib/identify';
import { getWorker, readRegions, REGIONS, type Rect } from '../lib/ocr';
import * as scryfall from '../lib/scryfall';
import type { Card } from '../lib/types';
import { CardImage, CardSearch, FolderSelect, Modal, useToast } from '../components/ui';

const CARD_RATIO = 63 / 88;

/** Where the card should sit in the video frame (in video pixels). */
function guideRect(vw: number, vh: number): Rect {
  const h = Math.min(vh * 0.86, (vw * 0.86) / CARD_RATIO);
  const w = h * CARD_RATIO;
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h };
}

interface Added {
  entryCardId: string;
  folderId: string;
  card: Card;
  foil: boolean;
  qty: number;
}

export default function ScanPage() {
  const [params] = useSearchParams();
  const [folderId, setFolderId] = useState(params.get('folder') ?? '');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [size, setSize] = useState({ w: 1280, h: 720 });
  const [camError, setCamError] = useState('');
  const [status, setStatus] = useState('Loading text recognition…');
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(false);
  const [torch, setTorch] = useState(false);
  const [result, setResult] = useState<Identification | null>(null);
  const [qty, setQty] = useState(1);
  const [foil, setFoil] = useState(false);
  const [session, setSession] = useState<Added[]>([]);
  const [printsOpen, setPrintsOpen] = useState(false);
  const [prints, setPrints] = useState<Card[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const lastAuto = useRef<string>('');
  const toast = useToast();

  useEffect(() => {
    if (!folderId) ensureDefaultFolder().then((f) => setFolderId(f.id));
  }, [folderId]);

  // Camera
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError('Camera not available in this browser. Use "Upload photo" or search by name.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        const v = videoRef.current!;
        v.srcObject = stream;
        v.onloadedmetadata = () => {
          setSize({ w: v.videoWidth, h: v.videoHeight });
          v.play();
        };
      } catch (e) {
        setCamError(`Couldn't open the camera (${(e as Error).message}). Allow camera access, or use "Upload photo".`);
      }
    })();
    getWorker()
      .then(() => setStatus('Line the card up inside the frame and tap Scan.'))
      .catch(() => setStatus('Text recognition failed to load. You can still add cards by name.'));
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const scanSource = useCallback(
    async (source: CanvasImageSource, card: Rect, isAuto = false) => {
      setBusy(true);
      if (!isAuto) setStatus('Reading card…');
      try {
        const text = await readRegions(source, card);
        const id = await identify(text.title, text.collector);
        if (isAuto) {
          if (id.confidence < 0.75 || id.card.id === lastAuto.current) return;
          lastAuto.current = id.card.id;
          await commit(id.card, 1, false);
          setResult(id);
          return;
        }
        setResult(id);
        setQty(1);
        setFoil(false);
        setStatus(id.method === 'set-number' ? 'Matched exact printing from the set code.' : 'Matched by name — check the printing.');
      } catch (e) {
        if (!isAuto) setStatus((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    // commit() only depends on folderId
    [folderId],
  );

  const scanFrame = useCallback(
    (isAuto = false) => {
      const v = videoRef.current;
      if (!v || !v.videoWidth || busy) return;
      const canvas = document.createElement('canvas');
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      canvas.getContext('2d')!.drawImage(v, 0, 0);
      return scanSource(canvas, guideRect(canvas.width, canvas.height), isAuto);
    },
    [busy, scanSource],
  );

  // Continuous scanning
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => scanFrame(true), 1500);
    return () => clearInterval(t);
  }, [auto, scanFrame]);

  const commit = async (card: Card, n: number, isFoil: boolean) => {
    const fid = folderId || (await ensureDefaultFolder()).id;
    await addToFolder(card, fid, n, isFoil);
    setSession((s) => [{ entryCardId: card.id, folderId: fid, card, foil: isFoil, qty: n }, ...s].slice(0, 50));
    toast.show(`Added ${n}× ${card.name}`);
  };

  const undo = async (a: Added, index: number) => {
    const e = await db.entries
      .where('cardId')
      .equals(a.entryCardId)
      .filter((x) => x.folderId === a.folderId && x.foil === a.foil)
      .first();
    if (e) {
      if (e.quantity > a.qty) await db.entries.update(e.id, { quantity: e.quantity - a.qty });
      else await db.entries.delete(e.id);
    }
    setSession((s) => s.filter((_, i) => i !== index));
    if (lastAuto.current === a.card.id) lastAuto.current = '';
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    try {
      await track?.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch {
      toast.show('Flashlight not supported on this device');
    }
  };

  const onPhoto = async (file: File) => {
    const bmp = await createImageBitmap(file);
    // Assume the photo is cropped to the card; if it's much wider, use the centered card area.
    const r = bmp.width / bmp.height;
    const card = Math.abs(r - CARD_RATIO) < 0.12 ? { x: 0, y: 0, w: bmp.width, h: bmp.height } : guideRect(bmp.width, bmp.height);
    await scanSource(bmp, card);
  };

  const g = guideRect(size.w, size.h);
  const region = (r: Rect) => ({ x: g.x + r.x * g.w, y: g.y + r.y * g.h, width: r.w * g.w, height: r.h * g.h });

  return (
    <div className="page scan">
      <div className="row toolbar">
        <label>
          Scan into <FolderSelect value={folderId} onChange={setFolderId} />
        </label>
      </div>

      <div className="camera">
        {camError ? (
          <div className="camera-error">{camError}</div>
        ) : (
          <>
            <video ref={videoRef} playsInline muted />
            <svg viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="xMidYMid slice" className="overlay">
              <defs>
                <mask id="hole">
                  <rect width={size.w} height={size.h} fill="white" />
                  <rect x={g.x} y={g.y} width={g.w} height={g.h} rx={g.w * 0.045} fill="black" />
                </mask>
              </defs>
              <rect width={size.w} height={size.h} fill="rgba(0,0,0,.45)" mask="url(#hole)" />
              <rect x={g.x} y={g.y} width={g.w} height={g.h} rx={g.w * 0.045} className="guide" />
              <rect {...region(REGIONS.title)} className="region" />
              <rect {...region(REGIONS.collector)} className="region" />
            </svg>
          </>
        )}
      </div>

      <p className="muted small center">{busy ? 'Reading…' : status}</p>

      <div className="row center scan-actions">
        <button className="primary big" disabled={busy || Boolean(camError)} onClick={() => scanFrame(false)}>
          {busy ? '…' : 'Scan'}
        </button>
        <label className="row">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} disabled={Boolean(camError)} /> Auto-add
        </label>
        <button className="ghost" onClick={toggleTorch} disabled={Boolean(camError)}>
          {torch ? '🔦 On' : '🔦 Off'}
        </button>
        <label className="button ghost">
          Upload photo
          <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => e.target.files?.[0] && onPhoto(e.target.files[0])} />
        </label>
        <button className="ghost" onClick={() => setSearchOpen(true)}>
          Search by name
        </button>
      </div>
      {auto && <p className="muted small center">Auto-add adds each new card once. For extra copies of the same card, tap "+1 more" below.</p>}

      {result && (
        <div className="scan-result">
          <CardImage card={result.card} size="small" />
          <div className="stack">
            <strong>{result.card.name}</strong>
            <span className="muted small">
              {result.card.set_name} · #{result.card.collector_number} · {Math.round(result.confidence * 100)}% match
            </span>
            {auto ? (
              <div className="row">
                <button onClick={() => commit(result.card, 1, false)}>+1 more</button>
              </div>
            ) : (
              <>
                <div className="row">
                  <button onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
                  <strong>{qty}</strong>
                  <button onClick={() => setQty(qty + 1)}>+</button>
                  <label className="row">
                    <input type="checkbox" checked={foil} onChange={(e) => setFoil(e.target.checked)} /> Foil
                  </label>
                </div>
                <div className="row">
                  <button
                    className="primary"
                    onClick={async () => {
                      await commit(result.card, qty, foil);
                      setResult(null);
                      setStatus('Ready for the next card.');
                    }}
                  >
                    Add to folder
                  </button>
                  <button
                    onClick={async () => {
                      setPrintsOpen(true);
                      setPrints(await scryfall.printings(result.card.oracle_id));
                    }}
                  >
                    Change printing
                  </button>
                  <button className="ghost" onClick={() => setResult(null)}>
                    Discard
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {session.length > 0 && (
        <section>
          <h3>This session ({session.reduce((t, a) => t + a.qty, 0)} cards)</h3>
          <ul className="list">
            {session.map((a, i) => (
              <li key={i} className="row spread">
                <span>
                  {a.qty}× {a.card.name} <span className="muted small">({a.card.set.toUpperCase()})</span>
                  {a.foil && <span className="tag">foil</span>}
                </span>
                <button className="ghost small" onClick={() => undo(a, i)}>
                  Undo
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal open={printsOpen} onClose={() => setPrintsOpen(false)} title="Choose printing">
        {prints.length === 0 ? (
          <p className="muted">Loading printings…</p>
        ) : (
          <div className="grid cards small">
            {prints.map((p) => (
              <button
                key={p.id}
                className="ghost print-option"
                onClick={() => {
                  setResult((r) => (r ? { ...r, card: p } : r));
                  setPrintsOpen(false);
                }}
              >
                <CardImage card={p} size="small" />
                <span className="small">
                  {p.set.toUpperCase()} #{p.collector_number}
                </span>
              </button>
            ))}
          </div>
        )}
      </Modal>

      <Modal open={searchOpen} onClose={() => setSearchOpen(false)} title="Add by name">
        <CardSearch
          autoFocus
          onPick={(c) => {
            setResult({ card: c, method: 'name', confidence: 1, titleText: c.name });
            setQty(1);
            setFoil(false);
            setSearchOpen(false);
          }}
        />
      </Modal>
      {toast.node}
    </div>
  );
}
