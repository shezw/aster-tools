import './styles.css';

interface CardItem {
  id: number;
  title: string;
  desc: string;
  metric: string;
}

const CARDS: CardItem[] = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1,
  title: `Node 0${i + 1}`.replace('010', '10').replace('011', '11').replace('012', '12'),
  desc: '--aster-element: card + --aster-isolation: strict + LRU HW cache pool',
  metric: `${22 + (i % 7) * 3}°C`,
}));

const CARD_STEP = 240; // 224px card + 16px gap
const MAX_OFFSET = (CARDS.length - 4) * CARD_STEP;

let scrollX = 0;
let selectedId = 1;
let ticks = 0;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function mount(): void {
  const root = document.getElementById('app');
  if (!root) return;

  const cardsHtml = CARDS.map(
    (c) =>
      `<div class="rail-card${c.id === selectedId ? ' active' : ''}" data-id="${c.id}">` +
      `<div><div class="card-index">CARD #${c.id}</div>` +
      `<div class="card-title">${c.title}</div>` +
      `<div class="card-desc">${c.desc}</div></div>` +
      `<div class="card-metric">${c.metric}</div>` +
      `</div>`
  ).join('');

  root.innerHTML =
    `<div class="shell">` +
      `<div class="decor-dot decor-a"></div><div class="decor-dot decor-b"></div>` +
      `<header class="topbar">` +
        `<div class="brand"><h1>Aster Policy CSS</h1><span class="tag">--aster-* Contracts</span></div>` +
        `<div class="live-badge" id="live-badge">LIVE · tick 0</div>` +
        `<div class="nav-btns">` +
          `<button class="btn" id="btn-prev">Prev</button>` +
          `<button class="btn" id="btn-next">Next</button>` +
          `<button class="btn primary" id="btn-modal">Info Modal</button>` +
        `</div>` +
      `</header>` +
      `<section class="rail-viewport" id="viewport">` +
        `<div class="rail-track" id="track">${cardsHtml}</div>` +
      `</section>` +
      `<footer class="footer-bar">` +
        `<span>Boundary-isolated footer (--aster-container: boundary)</span>` +
        `<span>Selected: <span class="footer-val" id="sel-val">Node 01</span> · ScrollX: <span class="footer-val" id="pos-val">0px</span></span>` +
      `</footer>` +
      `<div class="modal-backdrop" id="modal">` +
        `<div class="modal-box">` +
          `<h3>Zero-VRAM SolidColorLayer Backdrop</h3>` +
          `<p>Standard fixed rgba(...) modal backdrops auto-split in Aster's Layer Compositor without extra VRAM, while --aster-* accelerates high-FPS card rails and isolated HUD badges.</p>` +
          `<button class="btn primary" id="btn-close">Close</button>` +
        `</div>` +
      `</div>` +
    `</div>`;

  const track = document.getElementById('track') as HTMLElement;
  const liveBadge = document.getElementById('live-badge') as HTMLElement;
  const selVal = document.getElementById('sel-val') as HTMLElement;
  const posVal = document.getElementById('pos-val') as HTMLElement;
  const modal = document.getElementById('modal') as HTMLElement;

  function applyScroll(nextX: number): void {
    scrollX = clamp(Math.round(nextX), 0, MAX_OFFSET);
    /* Pure translateX hits Aster's zero-repaint --aster-xscroll fast path. */
    track.style.transform = `translateX(${-scrollX}px)`;
    posVal.textContent = `${scrollX}px`;
  }

  /* Pointer drag on the --aster-xscroll: strict track */
  let dragging = false;
  let dragStartX = 0;
  let dragOriginScroll = 0;

  track.addEventListener('pointerdown', (ev: PointerEvent) => {
    dragging = true;
    dragStartX = ev.clientX;
    dragOriginScroll = scrollX;
  });
  window.addEventListener('pointermove', (ev: PointerEvent) => {
    if (!dragging) return;
    applyScroll(dragOriginScroll - (ev.clientX - dragStartX));
  });
  window.addEventListener('pointerup', () => {
    dragging = false;
  });

  document.getElementById('btn-prev')?.addEventListener('click', () => applyScroll(scrollX - CARD_STEP));
  document.getElementById('btn-next')?.addEventListener('click', () => applyScroll(scrollX + CARD_STEP));

  track.querySelectorAll<HTMLElement>('.rail-card').forEach((el) => {
    el.addEventListener('click', () => {
      selectedId = Number(el.dataset.id || 1);
      track.querySelectorAll('.rail-card').forEach((c) => {
        c.classList.toggle('active', Number((c as HTMLElement).dataset.id) === selectedId);
      });
      const item = CARDS[selectedId - 1];
      selVal.textContent = item ? item.title : '';
    });
  });

  document.getElementById('btn-modal')?.addEventListener('click', () => {
    modal.classList.add('open');
    const ui = (globalThis as { aster?: { ui?: { toast?: (msg: string) => void } } }).aster?.ui;
    ui?.toast?.('Opened SolidColorLayer modal');
  });
  document.getElementById('btn-close')?.addEventListener('click', () => {
    modal.classList.remove('open');
  });

  /* High-frequency badge update isolated via --aster-layer: force */
  setInterval(() => {
    ticks += 1;
    liveBadge.textContent = `LIVE · tick ${ticks}`;
  }, 500);
}

mount();
