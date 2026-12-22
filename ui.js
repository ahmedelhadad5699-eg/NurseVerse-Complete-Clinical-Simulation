/**
 * Rendering layer. Knows how to draw; knows nothing about clinical rules.
 * Everything it shows is passed in from app.js, which reads the engine.
 */

import { SAMPLE_RATE } from './ecg.js?v=46';

/** Draw the ECG strip on a canvas at standard 25 mm/s, 10 mm/mV scaling. */
export function drawEcg(canvas, samples, opts = {}) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || 340;
  const cssH = canvas.clientHeight || 130;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, cssW, cssH);

  // Grid: small 1 mm, bold 5 mm. 25 mm/s across the width.
  const mm = cssW / (opts.seconds || 6) / 25;
  ctx.strokeStyle = 'rgba(255,90,90,0.10)';
  ctx.lineWidth = 1;
  for (let x = 0; x < cssW; x += mm) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, cssH);
    ctx.stroke();
  }
  for (let y = 0; y < cssH; y += mm) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(cssW, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,90,90,0.22)';
  for (let x = 0; x < cssW; x += mm * 5) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, cssH);
    ctx.stroke();
  }
  for (let y = 0; y < cssH; y += mm * 5) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(cssW, y);
    ctx.stroke();
  }

  if (!samples || !samples.length) return;

  // Scale: 1 mV = 10 mm.
  const mvToPx = mm * 10;
  const mid = cssH * 0.62;
  ctx.strokeStyle = opts.frozen ? '#7dd3fc' : '#22d3a6';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  const n = samples.length;
  for (let i = 0; i < n; i += 1) {
    const x = (i / (n - 1)) * cssW;
    const y = mid - samples[i] * mvToPx;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  if (opts.frozen) {
    ctx.fillStyle = 'rgba(125,211,252,0.16)';
    ctx.fillRect(0, 0, cssW, 22);
    ctx.fillStyle = '#bae6fd';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText('DISPLAY FROZEN - patient still evolving', 8, 15);
  }
}

export const BODY_SITES = [
  { id: 'chest-r-upper', label: 'R upper', x: 34, y: 26, w: 20, h: 13 },
  { id: 'chest-r-mid', label: 'R mid', x: 34, y: 39, w: 20, h: 13 },
  { id: 'chest-r-lower', label: 'R lower', x: 34, y: 52, w: 20, h: 13 },
  { id: 'chest-l-upper', label: 'L upper', x: 46, y: 26, w: 20, h: 13 },
  { id: 'chest-l-mid', label: 'L mid', x: 46, y: 39, w: 20, h: 13 },
  { id: 'chest-l-lower', label: 'L lower', x: 46, y: 52, w: 20, h: 13 },
  { id: 'heart-aortic', label: 'Aortic', x: 47, y: 27, w: 6, h: 6, heart: true },
  { id: 'heart-pulmonic', label: 'Pulmonic', x: 53, y: 27, w: 6, h: 6, heart: true },
  { id: 'heart-tricuspid', label: 'Tricuspid', x: 47, y: 35, w: 6, h: 6, heart: true },
  { id: 'heart-mitral', label: 'Mitral', x: 55, y: 39, w: 6, h: 6, heart: true },
  { id: 'abdomen', label: 'Abdomen', x: 36, y: 66, w: 28, h: 16 },
  { id: 'legs', label: 'Legs', x: 38, y: 86, w: 24, h: 10 },
  { id: 'head-eyes', label: 'Eyes', x: 45, y: 6, w: 10, h: 8 },
  { id: 'skin', label: 'Skin', x: 24, y: 30, w: 7, h: 24 },
  { id: 'general', label: 'General', x: 68, y: 30, w: 8, h: 24 },
];

 * Rendering layer. Knows how to draw; knows nothing about clinical rules.
 * Everything it shows is passed in from app.js, which reads the engine.
 */

import { SAMPLE_RATE } from './ecg.js?v=46';

/** Draw the ECG strip on a canvas at standard 25 mm/s, 10 mm/mV scaling. */
export function drawEcg(canvas, samples, opts = {}) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || 340;
  const cssH = canvas.clientHeight || 130;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, cssW, cssH);

  // Grid: small 1 mm, bold 5 mm. 25 mm/s across the width.
  const mm = cssW / (opts.seconds || 6) / 25;
  ctx.strokeStyle = 'rgba(255,90,90,0.10)';
  ctx.lineWidth = 1;
  for (let x = 0; x < cssW; x += mm) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, cssH);
    ctx.stroke();
  }
  for (let y = 0; y < cssH; y += mm) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(cssW, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,90,90,0.22)';
  for (let x = 0; x < cssW; x += mm * 5) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, cssH);
    ctx.stroke();
  }
  for (let y = 0; y < cssH; y += mm * 5) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(cssW, y);
    ctx.stroke();
  }

  if (!samples || !samples.length) return;

  // Scale: 1 mV = 10 mm.
  const mvToPx = mm * 10;
  const mid = cssH * 0.62;
  ctx.strokeStyle = opts.frozen ? '#7dd3fc' : '#22d3a6';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  const n = samples.length;
  for (let i = 0; i < n; i += 1) {
    const x = (i / (n - 1)) * cssW;
    const y = mid - samples[i] * mvToPx;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  if (opts.frozen) {
    ctx.fillStyle = 'rgba(125,211,252,0.16)';
    ctx.fillRect(0, 0, cssW, 22);
    ctx.fillStyle = '#bae6fd';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText('DISPLAY FROZEN - patient still evolving', 8, 15);
  }
}

export const BODY_SITES = [
  { id: 'chest-r-upper', label: 'R upper', x: 34, y: 26, w: 20, h: 13 },
  { id: 'chest-r-mid', label: 'R mid', x: 34, y: 39, w: 20, h: 13 },
  { id: 'chest-r-lower', label: 'R lower', x: 34, y: 52, w: 20, h: 13 },
  { id: 'chest-l-upper', label: 'L upper', x: 46, y: 26, w: 20, h: 13 },
  { id: 'chest-l-mid', label: 'L mid', x: 46, y: 39, w: 20, h: 13 },
  { id: 'chest-l-lower', label: 'L lower', x: 46, y: 52, w: 20, h: 13 },
  { id: 'heart-aortic', label: 'Aortic', x: 47, y: 27, w: 6, h: 6, heart: true },
  { id: 'heart-pulmonic', label: 'Pulmonic', x: 53, y: 27, w: 6, h: 6, heart: true },
  { id: 'heart-tricuspid', label: 'Tricuspid', x: 47, y: 35, w: 6, h: 6, heart: true },
  { id: 'heart-mitral', label: 'Mitral', x: 55, y: 39, w: 6, h: 6, heart: true },
  { id: 'abdomen', label: 'Abdomen', x: 36, y: 66, w: 28, h: 16 },
  { id: 'legs', label: 'Legs', x: 38, y: 86, w: 24, h: 10 },
  { id: 'head-eyes', label: 'Eyes', x: 45, y: 6, w: 10, h: 8 },
  { id: 'skin', label: 'Skin', x: 24, y: 30, w: 7, h: 24 },
  { id: 'general', label: 'General', x: 68, y: 30, w: 8, h: 24 },
];

/** Front torso with tappable examination regions. */
export function bodyMapHtml(activeSiteId, opts = {}) {
  const hotspots = BODY_SITES.map((s) => {
    const active = s.id === activeSiteId ? ' is-active' : '';
    const heart = s.heart ? ' is-heart' : '';
    const label = opts.showLabels && !s.heart ? `<text x="${s.x + s.w / 2}" y="${s.y + s.h / 2 + 2}" class="bm-label" text-anchor="middle">${s.label}</text>` : '';
    return `<g class="bm-hot${active}${heart}" data-site="${s.id}" tabindex="0" role="button" aria-label="${s.label}">
      <rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="2.5"></rect>${label}</g>`;
  }).join('');

  return `<svg viewBox="0 0 100 100" class="bodymap" preserveAspectRatio="xMidYMid meet" aria-label="Patient body map">
    <defs>
      <linearGradient id="skinGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#d9b39a"/><stop offset="100%" stop-color="#c39a80"/>
      </linearGradient>
    </defs>
    <g class="bm-body">
      <ellipse cx="50" cy="10" rx="9" ry="10" fill="url(#skinGrad)"/>
      <path d="M41 20 L59 20 L66 26 L68 56 L62 82 L56 82 L52 58 L48 58 L44 82 L38 82 L32 56 L34 26 Z" fill="url(#skinGrad)"/>
      <rect x="26" y="28" width="8" height="30" rx="4" fill="url(#skinGrad)"/>
      <rect x="66" y="28" width="8" height="30" rx="4" fill="url(#skinGrad)"/>
      <path d="M40 84 h8 v14 h-8 z" fill="url(#skinGrad)"/>
      <path d="M52 84 h8 v14 h-8 z" fill="url(#skinGrad)"/>
      <path d="M50 30 q-8 6 -8 14 q0 10 8 14 q8 -4 8 -14 q0 -8 -8 -14" fill="#b5544f" opacity="0.35"/>
    </g>
    ${hotspots}
  </svg>`;
}

/** Vital-sign cards. Values only appear for equipment that is attached. */
export function vitalsHtml(v, monitor) {
  const cell = (label, value, unit, tone = '') =>
    `<div class="vs ${tone}"><span class="vs-l">${label}</span><span class="vs-v">${value}</span><span class="vs-u">${unit}</span></div>`;
  const spo2Tone = v.spo2 < 90 ? 'crit' : v.spo2 < 94 ? 'warn' : '';
  const hrTone = v.hr > 120 || v.hr < 50 ? 'crit' : v.hr > 100 ? 'warn' : '';
  const bpTone = v.sbp < 90 ? 'crit' : v.sbp < 100 ? 'warn' : '';
  const rrTone = v.rr > 28 ? 'crit' : v.rr > 22 ? 'warn' : '';
  return `
    ${monitor.ecg ? cell('HR', v.hr, 'bpm', hrTone) : cell('HR', '--', 'bpm', 'off')}
    ${monitor.spo2 ? cell('SpO2', v.spo2, '%', spo2Tone) : cell('SpO2', '--', '%', 'off')}
    ${monitor.nibp ? cell('BP', `${v.sbp}/${v.dbp}`, 'mmHg', bpTone) : cell('BP', '--', 'mmHg', 'off')}
    ${cell('RR', v.rr, '/min', rrTone)}
    ${cell('Temp', v.temp, 'C', v.temp > 38.2 ? 'warn' : '')}
    ${cell('AVPU', v.avpu, '', v.avpu === 'A' ? '' : 'warn')}
  `;
}

export function toast(host, text, tone = 'info') {
  const node = document.createElement('div');
  node.className = `toast toast-${tone}`;
  node.textContent = text;
  host.appendChild(node);
  setTimeout(() => node.classList.add('toast-out'), 3200);
  setTimeout(() => node.remove(), 3800);
}


/** Twelve-lead grid: 4 columns x 3 rows, 2.5 s each, calibrated at 10 mm/mV. */
export function drawTwelveLead(canvas, leads, opts = {}) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || 360;
  const cssH = canvas.clientHeight || 300;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0b1220';
  ctx.fillRect(0, 0, cssW, cssH);

  const order = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
  const cols = 4;
  const rows = 3;
  const cellW = cssW / cols;
  const cellH = cssH / rows;
  const seconds = opts.seconds || 2.5;
  const mm = cellW / seconds / 25;

  ctx.strokeStyle = 'rgba(255,90,90,0.10)';
  ctx.lineWidth = 1;
  for (let x = 0; x < cssW; x += mm) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, cssH); ctx.stroke(); }
  for (let y = 0; y < cssH; y += mm) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cssW, y); ctx.stroke(); }
  ctx.strokeStyle = 'rgba(255,90,90,0.22)';
  for (let x = 0; x < cssW; x += mm * 5) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, cssH); ctx.stroke(); }
  for (let y = 0; y < cssH; y += mm * 5) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cssW, y); ctx.stroke(); }

  order.forEach((lead, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x0 = col * cellW;
    const y0 = row * cellH;
    const mid = y0 + cellH * 0.62;
    const samples = leads[lead];
    if (!samples) return;
    ctx.strokeStyle = '#22d3a6';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let k = 0; k < samples.length; k += 1) {
      const x = x0 + (k / (samples.length - 1)) * cellW;
      const y = mid - samples[k] * mm * 10;
      if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.fillText(lead, x0 + 6, y0 + 14);
  });
}

/**
 * Draw the ventilator traces: pressure, flow and volume, three lanes, all
 * generated from the current settings by ventWaveforms().
 */
export function drawVentTraces(canvas, waves, vent) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || 340;
  const cssH = canvas.clientHeight || 150;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#070d18';
  ctx.fillRect(0, 0, cssW, cssH);

  const laneH = cssH / 3;
  const labels = ['P', 'F', 'V'];
  ctx.strokeStyle = 'rgba(120,140,170,0.16)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 3; i += 1) {
    ctx.beginPath();
    ctx.moveTo(0, laneH * i);
    ctx.lineTo(cssW, laneH * i);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(148,163,184,0.6)';
  ctx.font = '600 10px system-ui, sans-serif';
  labels.forEach((l, i) => ctx.fillText(l, 4, laneH * i + 12));

  if (!waves || !waves.pressure) {
    ctx.fillStyle = 'rgba(148,163,184,0.7)';
    ctx.font = '500 12px system-ui, sans-serif';
    ctx.fillText('Ventilator on standby', 14, cssH / 2);
    return;
  }

  const drawLane = (arr, lane, min, max, colour) => {
    const y0 = lane * laneH;
    const pad = 6;
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < arr.length; i += 1) {
      const x = (i / (arr.length - 1)) * cssW;
      const norm = (arr[i] - min) / (max - min);
      const y = y0 + laneH - pad - Math.min(1, Math.max(0, norm)) * (laneH - pad * 2);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };
  drawLane(waves.pressure, 0, 0, 45, '#f59e0b');
  drawLane(waves.flow, 1, -1.4, 1.4, '#22d3a6');
  drawLane(waves.volume, 2, 0, 950, '#60a5fa');

  // PEEP and peak pressure read off the trace itself.
  if (vent && waves.peep !== undefined) {
    const yPeep = laneH - 6 - Math.min(1, Math.max(0, waves.peep / 45)) * (laneH - 12);
    ctx.strokeStyle = 'rgba(245,158,11,0.35)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, yPeep);
    ctx.lineTo(cssW, yPeep);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
