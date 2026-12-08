import './styles.css';

interface DeviceItem {
  id: number;
  name: string;
  zone: string;
  temp: number;
  active: boolean;
}

const items: DeviceItem[] = [
  { id: 1, name: 'Studio Monitor', zone: 'Desk', temp: 36, active: true },
  { id: 2, name: 'Air Purifier', zone: 'Living Room', temp: 24, active: true },
  { id: 3, name: 'Brew Kettle', zone: 'Kitchen', temp: 92, active: false },
  { id: 4, name: 'Thermal Lamp', zone: 'Bedroom', temp: 41, active: true },
];

let selectedId = 1;
let tick = 0;

function formatTemp(t: number): string {
  return t + '°C';
}

function formatState(on: boolean): string {
  return on ? 'ON' : 'OFF';
}

function getSelected(): DeviceItem {
  return items.find((x) => x.id === selectedId) ?? items[0];
}

function render(): void {
  const root = document.getElementById('app');
  if (!root) return;
  const sel = getSelected();

  const rowsHtml = items
    .map((item) => {
      const cls = item.id === selectedId ? 'row selected' : 'row';
      return (
        '<div class="' + cls + '" data-id="' + item.id + '">' +
        '<div><div class="row-title">' + item.name + '</div>' +
        '<div class="row-sub">' + item.zone + '</div></div>' +
        '<span class="pill">' + formatState(item.active) + ' · ' + formatTemp(item.temp) + '</span>' +
        '</div>'
      );
    })
    .join('');

  root.innerHTML =
    '<div class="shell">' +
      '<header class="topbar">' +
        '<div class="brand"><h1>Aster Embedded Panel</h1><span class="badge">Vanilla JS · -O2 Optimized</span></div>' +
      '</header>' +
      '<main class="body">' +
        '<section class="panel">' +
          '<h2>Connected Nodes (' + items.length + ')</h2>' +
          '<div class="list">' + rowsHtml + '</div>' +
          '<div class="controls">' +
            '<button class="btn primary" id="btn-power">Toggle Power</button>' +
            '<button class="btn" id="btn-temp">+1°C</button>' +
          '</div>' +
        '</section>' +
        '<aside class="panel">' +
          '<h2>Selected Detail</h2>' +
          '<div class="card-big">' + sel.name + '</div>' +
          '<div class="card-meta">Zone: ' + sel.zone + ' · Temp: ' + formatTemp(sel.temp) + ' · Updates: ' + tick + '</div>' +
          '<div class="card-meta">Built with @asteros/optimizer (JS -O2 function inlining + CSS minification &amp; MCU diagnostics)</div>' +
        '</aside>' +
      '</main>' +
    '</div>';

  root.querySelectorAll<HTMLElement>('.row').forEach((el) => {
    el.addEventListener('click', () => {
      selectedId = Number(el.dataset.id || 1);
      render();
    });
  });
  root.querySelector('#btn-power')?.addEventListener('click', () => {
    const target = getSelected();
    target.active = !target.active;
    render();
  });
  root.querySelector('#btn-temp')?.addEventListener('click', () => {
    const target = getSelected();
    target.temp += 1;
    tick += 1;
    render();
  });
}

render();
