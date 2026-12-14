'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, Check, FileText, Heading, Image as ImageIcon, Move, Trash2, User, X } from 'lucide-react';
import { loadPdfJsFromCDN } from '../lib/pdfExtractor';

const COLORS = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0891b2'];
const TOOLS = [
  { id: 'article', label: 'Crop article', icon: FileText, color: '#facc15' },
  { id: 'continueArticle', label: 'Continue article', icon: ArrowRight, color: '#facc15' },
  { id: 'headline', label: 'Heading', icon: Heading, color: '#06b6d4' },
  { id: 'byline', label: 'Writer', icon: User, color: '#a855f7' },
  { id: 'body', label: 'Text section', icon: FileText, color: '#22c55e' },
  { id: 'image', label: 'Crop image', icon: ImageIcon, color: '#ec4899' },
  { id: 'photoCredit', label: 'Photo credit', icon: Camera, color: '#f97316' },
];
const toolInfo = id => TOOLS.find(tool => tool.id === id);
const box = ({ x, y, w, h }) => ({ x, y, width: w, height: h });
const contains = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

export default function PdfArticleAnnotator({ file, onExtract, onCancel }) {
  const canvasRef = useRef(null);
  const svgRef = useRef(null);
  const workerRef = useRef(null);
  const startRef = useRef(null);
  const rectRef = useRef(null);
  const dragPopupRef = useRef(null);

  const [pdf, setPdf] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [viewport, setViewport] = useState(null);
  const [textItems, setTextItems] = useState([]);
  const [annotations, setAnnotations] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [activeTool, setActiveTool] = useState('article');
  const [selection, setSelection] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [popup, setPopup] = useState({ x: 24, y: 70 });
  const [showTools, setShowTools] = useState(true);

  const pageCount = pdf?.numPages || 0;
  const locked = loading || Boolean(busy);

  useEffect(() => {
    setPopup({ x: Math.max(8, window.innerWidth - 340), y: 70 });
    return () => { workerRef.current?.then(worker => worker.terminate()).catch(() => {}); };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const pdfjs = await loadPdfJsFromCDN();
        const loaded = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
        if (active) setPdf(loaded);
      } catch (error) {
        if (active) { setMessage(`Could not open this PDF: ${error.message}`); setLoading(false); }
      }
    })();
    return () => { active = false; };
  }, [file]);

  useEffect(() => {
    if (!pdf) return undefined;
    let active = true;
    let task;
    (async () => {
      setLoading(true);
      setTextItems([]);
      try {
        const page = await pdf.getPage(pageNumber);
        const scale = Math.min(2, 1200 / page.getViewport({ scale: 1 }).width);
        const view = page.getViewport({ scale });
        if (!active) return;
        const canvas = canvasRef.current;
        canvas.width = Math.ceil(view.width);
        canvas.height = Math.ceil(view.height);
        setViewport(view);
        task = page.render({ canvasContext: canvas.getContext('2d'), viewport: view });
        await task.promise;
        const content = await page.getTextContent();
        const items = content.items.filter(item => item.str?.trim()).map(item => {
          const height = Math.hypot(item.transform[2], item.transform[3]);
          const [x, baseline] = view.convertToViewportPoint(item.transform[4], item.transform[5]);
          return { text: item.str, x, y: baseline - height * scale, w: item.width * scale, h: height * scale };
        });
        if (active) setTextItems(items);
      } catch (error) {
        if (active) setMessage(`Could not show page ${pageNumber}: ${error.message}`);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; task?.cancel(); };
  }, [pdf, pageNumber]);

  // Exact text from the PDF itself (only words whose middle is inside the box)
  const textWithin = rect => {
    let last = null;
    return textItems.filter(item => {
      const overlap = Math.min(item.x + item.w, rect.x + rect.w) - Math.max(item.x, rect.x);
      const middle = item.y + item.h / 2;
      return middle >= rect.y && middle <= rect.y + rect.h && overlap >= Math.min(item.w, rect.w) * 0.5;
    }).reduce((text, item) => {
      let gap = '';
      if (last) {
        if (Math.abs(item.y - last.y) > last.h * 0.5) gap = '\n';
        else if (item.x - (last.x + last.w) > item.h * 0.15) gap = ' ';
      }
      last = item;
      return text + gap + item.text;
    }, '').trim();
  };

  // Re-renders only the selected area, sharply, for OCR and image crops
  const renderRegion = async (rect, zoom) => {
    const page = await pdf.getPage(pageNumber);
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(rect.w * zoom);
    canvas.height = Math.ceil(rect.h * zoom);
    await page.render({
      canvasContext: canvas.getContext('2d'),
      viewport: page.getViewport({ scale: viewport.scale * zoom, offsetX: -rect.x * zoom, offsetY: -rect.y * zoom }),
    }).promise;
    return canvas;
  };

  // PDF text first; OCR only for scanned pages or text drawn as graphics
  const readText = async rect => {
    const direct = textWithin(rect);
    if (direct) return direct;
    setBusy('Scanning with OCR…');
    try {
      if (!workerRef.current) {
        workerRef.current = import('tesseract.js').then(({ createWorker }) => createWorker('eng'));
      }
      const worker = await workerRef.current;
      const result = await worker.recognize(await renderRegion(rect, 3));
      return result.data.text.trim();
    } catch (error) {
      workerRef.current = null;
      setMessage(`OCR failed: ${error.message || error}`);
      return '';
    }
  };

  const toPixels = region => ({
    x: region.x * viewport.width, y: region.y * viewport.height,
    w: region.w * viewport.width, h: region.h * viewport.height,
  });
  const toRatio = rect => ({
    x: rect.x / viewport.width, y: rect.y / viewport.height,
    w: rect.w / viewport.width, h: rect.h / viewport.height,
  });

  // The article under a point: the selected one wins, otherwise the smallest box
  const articleAt = (x, y) => {
    const hits = annotations.flatMap(article => article.regions
      .filter(part => part.page === pageNumber && contains(toPixels(part.region), x, y))
      .map(part => ({ article, bounds: toPixels(part.region) })));
    return hits.find(hit => hit.article.id === selectedId)
      || hits.sort((a, b) => a.bounds.w * a.bounds.h - b.bounds.w * b.bounds.h)[0];
  };

  const update = (id, change) => setAnnotations(current => current.map(article =>
    article.id === id ? { ...article, ...change(article) } : article));

  const pointFrom = event => {
    const box = svgRef.current.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)) * viewport.width,
      y: Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)) * viewport.height,
    };
  };

  const onPointerDown = event => {
    if (locked || !viewport) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    startRef.current = pointFrom(event);
    rectRef.current = { ...startRef.current, w: 0, h: 0 };
  };

  const onPointerMove = event => {
    const start = startRef.current;
    if (!start) return;
    const point = pointFrom(event);
    rectRef.current = {
      x: Math.min(start.x, point.x), y: Math.min(start.y, point.y),
      w: Math.abs(point.x - start.x), h: Math.abs(point.y - start.y),
    };
    setSelection(rectRef.current);
  };

  const applySelection = async rect => {
    if (activeTool === 'article' || activeTool === 'continueArticle') {
      const continuing = activeTool === 'continueArticle';
      if (continuing && !selectedId) return setMessage('Select the article to continue first.');
      const regionText = await readText(rect);
      const part = { page: pageNumber, region: toRatio(rect), regionText };
      if (continuing) {
        update(selectedId, article => {
          const regions = [...article.regions, part].sort((a, b) => a.page - b.page);
          return { regions, regionText: regions.map(item => item.regionText).filter(Boolean).join('\n') };
        });
      } else {
        const id = `${pageNumber}-${Date.now()}`;
        setAnnotations(current => [...current, {
          id, page: pageNumber, regions: [part], regionText, headline: '', byline: '', body: '',
          marks: [], imageCredit: '', imageCreditConfirmed: false, images: [],
        }]);
        setSelectedId(id);
      }
      if (!regionText) setMessage('Box saved, but no words were read. You can type them in the fields below.');
      return undefined;
    }

    const hit = articleAt(rect.x + rect.w / 2, rect.y + rect.h / 2);
    if (!hit) return setMessage('Highlight inside an article box. Use "Crop article" first if there is none.');
    const { article, bounds } = hit;
    // Trim highlights that spill slightly over the article border
    const x = Math.max(rect.x, bounds.x);
    const y = Math.max(rect.y, bounds.y);
    const clipped = {
      x, y,
      w: Math.min(rect.x + rect.w, bounds.x + bounds.w) - x,
      h: Math.min(rect.y + rect.h, bounds.y + bounds.h) - y,
    };
    setSelectedId(article.id);
    const tool = activeTool;
    const mark = { tool, page: pageNumber, region: toRatio(clipped) };
    const addMark = marks => [...marks.filter(item => tool === 'body' || item.tool !== tool), mark];

    if (tool === 'image') {
      const base64 = (await renderRegion(clipped, 2)).toDataURL('image/jpeg', 0.9);
      update(article.id, current => ({
        images: [{ base64, page: pageNumber }], imageCreditConfirmed: true, marks: addMark(current.marks),
      }));
      return setMessage('Who took this picture? Type the name below, highlight it with "Photo credit", or leave it blank.');
    }

    let text = await readText(clipped);
    if (!text) return setMessage(current => current || 'No words were read there. Try a slightly bigger box or type it below.');
    if (tool !== 'body') text = text.replace(/\s+/g, ' ');
    if (tool === 'byline') text = text.replace(/^(written\s+)?by[\s:]+/i, '');
    if (tool === 'photoCredit') text = text.replace(/^(picture|photo|pic|image|foto)[\s:]+/i, '');
    const field = tool === 'photoCredit' ? 'imageCredit' : tool;
    update(article.id, current => ({
      [field]: tool === 'body' && current.body ? `${current.body}\n${text}` : text,
      marks: addMark(current.marks),
      ...(tool === 'photoCredit' ? { imageCreditConfirmed: true } : {}),
    }));
    return undefined;
  };

  // Turns a thin left-to-right swipe into a box the height of the text it crosses
  const expandSwipe = swipe => {
    const middle = swipe.y + swipe.h / 2;
    const hits = textItems.filter(item => middle >= item.y && middle <= item.y + item.h
      && item.x < swipe.x + swipe.w && item.x + item.w > swipe.x);
    const top = hits.length ? Math.min(...hits.map(item => item.y)) : middle - 12;
    const bottom = hits.length ? Math.max(...hits.map(item => item.y + item.h)) : middle + 12;
    return { x: swipe.x, y: top, w: swipe.w, h: bottom - top };
  };

  const onPointerUp = async () => {
    let rect = rectRef.current;
    startRef.current = null;
    rectRef.current = null;
    if (!rect) return;
    // A click (no drag) selects the article under the pointer
    if (rect.w < 6 && rect.h < 6) {
      setSelection(null);
      const hit = articleAt(rect.x, rect.y);
      if (hit) setSelectedId(hit.article.id);
      return;
    }
    const textTool = ['headline', 'byline', 'body', 'photoCredit'].includes(activeTool);
    if (textTool && rect.w >= 12 && rect.h < 14) rect = expandSwipe(rect);
    if (rect.w < 6 || rect.h < 6) {
      setSelection(null);
      setMessage('That box was too small. Drag a bigger area.');
      return;
    }
    setSelection(rect);
    setMessage('');
    setBusy('Reading selection…');
    try {
      await applySelection(rect);
    } catch (error) {
      setMessage(`Could not read that selection: ${error.message}`);
    } finally {
      setBusy('');
      setSelection(null);
    }
  };

  const handleExtract = async () => {
    const missing = annotations.map((article, i) => (article.headline.trim() ? null : i + 1)).filter(Boolean);
    if (missing.length) return setMessage(`Add a heading for article ${missing.join(', ')}.`);
    setBusy('Extracting articles…');
    setMessage('');
    try {
      await onExtract(annotations);
    } catch (error) {
      setMessage(error.message || 'Article extraction failed.');
    } finally {
      setBusy('');
    }
    return undefined;
  };

  const movePopup = event => {
    const offset = dragPopupRef.current;
    if (!offset) return;
    setPopup({
      x: Math.max(0, Math.min(window.innerWidth - 320, event.clientX - offset.x)),
      y: Math.max(0, Math.min(window.innerHeight - 60, event.clientY - offset.y)),
    });
  };

  const selected = annotations.find(article => article.id === selectedId);
  const field = (label, key, rows) => (
    <label className="block text-xs font-medium">
      {label}
      {React.createElement(rows ? 'textarea' : 'input', {
        rows,
        value: selected[key],
        onChange: event => {
          const value = event.target.value;
          update(selected.id, () => ({ [key]: value, ...(key === 'imageCredit' ? { imageCreditConfirmed: true } : {}) }));
        },
        className: 'mt-1 w-full rounded border px-2 py-1 font-normal',
      })}
    </label>
  );

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/95 text-slate-900">
      <header className="flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
        <h2 className="truncate font-semibold">Mark articles: {file.name}</h2>
        <button type="button" onClick={onCancel} className="rounded p-2 hover:bg-white/10" aria-label="Close annotator"><X className="h-5 w-5" /></button>
      </header>

      <main className="h-[calc(100vh-56px)] overflow-auto px-4 py-5">
        <div className="relative mx-auto max-w-[1000px] bg-white shadow-2xl"
          style={{ aspectRatio: viewport ? `${viewport.width} / ${viewport.height}` : undefined }}>
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
          {viewport && (
            <svg ref={svgRef} viewBox={`0 0 ${viewport.width} ${viewport.height}`}
              className="absolute inset-0 h-full w-full touch-none select-none" style={{ cursor: locked ? 'wait' : 'crosshair' }}
              onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
              onPointerCancel={() => { startRef.current = null; rectRef.current = null; setSelection(null); }}>
              {annotations.map((article, index) => {
                const color = COLORS[index % COLORS.length];
                return (
                  <g key={article.id}>
                    {article.regions.filter(part => part.page === pageNumber).map((part, i) => {
                      const rect = toPixels(part.region);
                      return (
                        <g key={i}>
                          <rect {...box(rect)} fill={`${color}10`} stroke={color} strokeWidth={article.id === selectedId ? 5 : 2} />
                          <text x={rect.x + 6} y={rect.y + 20} fill={color} fontSize="18" fontWeight="bold">Article {index + 1}</text>
                        </g>
                      );
                    })}
                    {article.marks.filter(mark => mark.page === pageNumber).map((mark, i) => (
                      <rect key={i} {...box(toPixels(mark.region))} fill={`${toolInfo(mark.tool).color}40`} stroke={toolInfo(mark.tool).color} strokeWidth="2" />
                    ))}
                  </g>
                );
              })}
              {selection && <rect {...box(selection)} fill="#2563eb40" stroke="#2563eb" strokeWidth="3" />}
            </svg>
          )}
        </div>
      </main>

      {!showTools && (
        <button type="button" onClick={() => setShowTools(true)} className="fixed right-4 top-20 z-[80] rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white">Open PDF tools</button>
      )}
      {showTools && (
        <div className="fixed z-[80] flex w-[320px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
          style={{ left: popup.x, top: popup.y, maxHeight: `calc(100vh - ${popup.y + 8}px)`, minHeight: 60 }}>
          <div className="flex cursor-move touch-none items-center gap-2 bg-blue-700 px-3 py-2 text-sm font-semibold text-white"
            onPointerDown={event => {
              dragPopupRef.current = { x: event.clientX - popup.x, y: event.clientY - popup.y };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={movePopup}
            onPointerUp={() => { dragPopupRef.current = null; }}>
            <Move className="h-4 w-4" /> Page {pageNumber} of {pageCount || '…'}
            <button type="button" onPointerDown={event => event.stopPropagation()} onClick={() => setShowTools(false)} className="ml-auto" aria-label="Hide PDF tools"><X className="h-4 w-4" /></button>
          </div>

          <div className="space-y-3 overflow-y-auto p-3">
            <div className="grid grid-cols-2 gap-2">
              {TOOLS.map(({ id, label, icon: Icon, color }) => (
                <button key={id} type="button"
                  disabled={locked || (id !== 'article' && !annotations.length)}
                  onClick={() => { setActiveTool(id); setMessage(''); }}
                  className={`flex items-center gap-1.5 rounded border-2 px-2 py-2 text-left text-xs disabled:opacity-40 ${activeTool === id ? 'bg-blue-50 font-semibold' : ''}`}
                  style={{ borderColor: activeTool === id ? color : '#e2e8f0' }}>
                  <Icon className="h-4 w-4 flex-shrink-0" style={{ color }} /> {label}
                </button>
              ))}
            </div>

            {(busy || loading || message) && (
              <p role="status" className="rounded bg-amber-50 p-2 text-xs text-amber-900">{busy || (loading ? 'Loading page…' : message)}</p>
            )}
            <p className="text-xs text-slate-600">Crop every article, then pick a tool and drag inside a box. Click a box to select it.</p>

            <div className="flex flex-wrap gap-1">
              {annotations.map((article, index) => (
                <button key={article.id} type="button" disabled={locked}
                  onClick={() => { setSelectedId(article.id); setPageNumber(article.page); }}
                  className={`rounded border-2 px-2 py-1 text-xs ${article.id === selectedId ? 'bg-blue-50 font-semibold' : ''}`}
                  style={{ borderColor: COLORS[index % COLORS.length] }}>
                  Article {index + 1}
                </button>
              ))}
            </div>

            {selected && (
              <div className="space-y-2 rounded border p-2">
                {field('Heading', 'headline')}
                {field('Writer', 'byline')}
                {field('Text section', 'body', 4)}
                {selected.images[0] && (
                  <>
                    <img src={selected.images[0].base64} alt="Cropped article" className="h-20 w-full object-contain" />
                    {field('Photographer (optional)', 'imageCredit')}
                  </>
                )}
                <button type="button" disabled={locked}
                  onClick={() => { setAnnotations(current => current.filter(item => item.id !== selected.id)); setSelectedId(null); setActiveTool('article'); }}
                  className="flex items-center gap-1 text-xs text-red-600"><Trash2 className="h-3 w-3" /> Remove article</button>
              </div>
            )}

            <div className="flex justify-between gap-2 border-t pt-3">
              <button type="button" disabled={locked || pageNumber <= 1} onClick={() => setPageNumber(pageNumber - 1)}
                className="flex items-center gap-1 rounded bg-slate-100 px-2 py-2 text-xs disabled:opacity-40"><ArrowLeft className="h-4 w-4" /> Previous</button>
              {pageNumber < pageCount ? (
                <button type="button" disabled={locked} onClick={() => setPageNumber(pageNumber + 1)}
                  className="flex items-center gap-1 rounded bg-slate-100 px-2 py-2 text-xs disabled:opacity-40">Next page <ArrowRight className="h-4 w-4" /></button>
              ) : (
                <button type="button" disabled={locked || !annotations.length} onClick={handleExtract}
                  className="flex items-center gap-1 rounded bg-green-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><Check className="h-4 w-4" /> Extract articles</button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}