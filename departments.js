/**
 * Department panel.
 *
 * The department registry in patient.js carries the room, the staffing, the
 * handover and the equipment for all eighteen departments of the master
 * directive. This module draws them on the case-select screen, in place of the
 * plain status list, so a trainee can see what the department is like before
 * starting the case.
 *
 * Department panel.
 *
 * The department registry in patient.js carries the room, the staffing, the
 * handover and the equipment for all eighteen departments of the master
 * directive. This module draws them on the case-select screen, in place of the
 * plain status list, so a trainee can see what the department is like before
 * starting the case.
 *
 * It mounts itself rather than being called from app.js: the app re-renders the
 * select screen on every navigation, so the panel re-attaches when the plain
 * list comes back. Everything here is presentation; the clinical data stays in
 * patient.js.
 */
import { DEPARTMENTS, SCENARIOS } from './patient.js?v=46';

const CSS = `
.dept-panel { display: grid; gap: 0.6rem; }
.dept-card { border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 0.7rem 0.75rem; background: rgba(255,255,255,0.03); }
.dept-card.on { border-color: rgba(90,200,160,0.45); background: rgba(90,200,160,0.06); }
.dept-head { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; }
.dept-head h3 { margin: 0; font-size: 0.95rem; }
.dept-badge { font-size: 0.68rem; letter-spacing: 0.04em; text-transform: uppercase; padding: 0.12rem 0.4rem; border-radius: 999px; background: rgba(255,255,255,0.08); color: var(--muted, #9fb0c0); white-space: nowrap; }
.dept-card.on .dept-badge { background: rgba(90,200,160,0.2); color: #8fe3c4; }
.dept-purpose { margin: 0.25rem 0 0.45rem; font-size: 0.8rem; color: var(--muted, #9fb0c0); }
.dept-room { margin: 0 0 0.45rem; font-size: 0.82rem; line-height: 1.45; }
.dept-line { margin: 0.15rem 0; font-size: 0.78rem; color: var(--muted, #9fb0c0); }
.dept-line b { color: inherit; font-weight: 600; opacity: 0.9; }
.dept-chips { display: flex; flex-wrap: wrap; gap: 0.25rem; margin: 0.4rem 0 0; }
.dept-chip { font-size: 0.7rem; padding: 0.1rem 0.4rem; border-radius: 999px; background: rgba(255,255,255,0.07); }
.dept-go { margin-top: 0.5rem; font-size: 0.78rem; padding: 0.35rem 0.6rem; border-radius: 8px; border: 1px solid rgba(90,200,160,0.5); background: rgba(90,200,160,0.14); color: #bdf0dd; }
.dept-note { margin-top: 0.4rem; font-size: 0.74rem; color: #e0b27a; }
`;

let styleAdded = false;
function addStyle() {
  if (styleAdded || document.getElementById('dept-panel-style')) return;
  const s = document.createElement('style');
  s.id = 'dept-panel-style';
  s.textContent = CSS;
  document.head.appendChild(s);
  styleAdded = true;
}

function chip(text) {
  return `<span class="dept-chip">${text}</span>`;
}

function card(d) {
  const cases = SCENARIOS.filter((s) => s.department === d.id);
  const playable = d.status === 'implemented' && cases.length > 0;
  const start = playable
    ? `<button class="dept-go" data-dept-start="${cases[0].id}">Start ${cases.length > 1 ? 'a case' : 'the case'}: ${cases[0].patient.name}</button>`
    : '';
  const needs = !playable && d.needs ? `<p class="dept-note">${d.needs}</p>` : '';
  return `<article class="dept-card${playable ? ' on' : ''}">
    <div class="dept-head"><h3>${d.name}</h3><span class="dept-badge">${playable ? 'Playable now' : 'Declared'}</span></div>
    <p class="dept-purpose">${d.purpose}</p>
    <p class="dept-room">${d.room}</p>
    <p class="dept-line"><b>Staffing:</b> ${d.staffing.join(', ')}</p>
    <p class="dept-line"><b>Handover:</b> ${d.handover}</p>
    <div class="dept-chips">${d.equipment.map(chip).join('')}</div>
    <div class="dept-chips">${d.workflow.map(chip).join('')}</div>
    ${needs}${start}
  </article>`;
}

function mount() {
  const list = document.querySelector('ul.dept-list');
  if (!list || list.dataset.enhanced === '1') return;
  addStyle();
  const wrap = document.createElement('div');
  wrap.className = 'dept-panel';
  wrap.innerHTML = DEPARTMENTS.map(card).join('');
  list.replaceWith(wrap);
  wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dept-start]');
    if (!btn) return;
    const target = document.querySelector(`.scenario-card[data-id="${btn.dataset.deptStart}"]`);
    if (target) target.click();
  });
  const sub = document.querySelector('.topbar .sub');
  if (sub && /Emergency Department stage/i.test(sub.textContent)) {
    sub.textContent = 'Independent hospital training environment - three playable departments, eighteen declared';
  }
  const note = wrap.previousElementSibling;
  if (note && note.classList.contains('muted')) {
    note.textContent =
      'Eighteen departments from the master directive, each with its own room, staffing, equipment and handover. Three are playable in this build; the rest are declared with what they still need, rather than dressed up as finished.';
  }
}

export function startDepartmentPanel() {
  mount();
  const root = document.getElementById('root') || document.body;
  const obs = new MutationObserver(() => mount());
  obs.observe(root, { childList: true, subtree: true });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startDepartmentPanel);
else startDepartmentPanel();
