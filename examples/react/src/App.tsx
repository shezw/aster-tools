import React, { useMemo, useState } from 'react';

interface DeviceItem {
  id: number;
  name: string;
  zone: string;
  temp: number;
  active: boolean;
}

const INITIAL_ITEMS: DeviceItem[] = [
  { id: 1, name: 'Studio Monitor', zone: 'Desk', temp: 36, active: true },
  { id: 2, name: 'Air Purifier', zone: 'Living Room', temp: 24, active: true },
  { id: 3, name: 'Brew Kettle', zone: 'Kitchen', temp: 92, active: false },
  { id: 4, name: 'Thermal Lamp', zone: 'Bedroom', temp: 41, active: true },
];

export function App() {
  const [tab, setTab] = useState<'devices' | 'telemetry'>('devices');
  const [selectedId, setSelectedId] = useState(1);
  const [tick, setTick] = useState(0);
  const [items, setItems] = useState<DeviceItem[]>(INITIAL_ITEMS);

  const selected = useMemo(
    () => items.find((x) => x.id === selectedId) ?? items[0],
    [items, selectedId]
  );

  function toggleActive() {
    setItems((prev) => prev.map((x) => (x.id === selectedId ? { ...x, active: !x.active } : x)));
  }

  function reverseOrder() {
    setItems((prev) => [...prev].reverse());
  }

  function bumpTemp() {
    setTick((t) => t + 1);
    setItems((prev) => prev.map((x) => (x.id === selectedId ? { ...x, temp: x.temp + 1 } : x)));
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <h1>Aster Embedded Panel</h1>
          <span className="badge">React · SLOT ABI v1</span>
        </div>
        <div className="tabs">
          <button
            className={tab === 'devices' ? 'tab active' : 'tab'}
            onClick={() => setTab('devices')}
          >
            Devices
          </button>
          <button
            className={tab === 'telemetry' ? 'tab active' : 'tab'}
            onClick={() => setTab('telemetry')}
          >
            Telemetry
          </button>
        </div>
      </header>

      <main className="body">
        {tab === 'devices' ? (
          <section className="panel">
            <h2>Connected Nodes ({items.length})</h2>
            <div className="list">
              {items.map((item) => (
                <div
                  key={item.id}
                  className={item.id === selectedId ? 'row selected' : 'row'}
                  onClick={() => setSelectedId(item.id)}
                >
                  <div>
                    <div className="row-title">{item.name}</div>
                    <div className="row-sub">{item.zone}</div>
                  </div>
                  <span className="pill">
                    {item.active ? 'ON' : 'OFF'} · {item.temp}°C
                  </span>
                </div>
              ))}
            </div>
            <div className="controls">
              <button className="btn primary" onClick={toggleActive}>
                Toggle Power
              </button>
              <button className="btn" onClick={bumpTemp}>
                +1°C
              </button>
              <button className="btn" onClick={reverseOrder}>
                Reverse List (C LIS)
              </button>
            </div>
          </section>
        ) : (
          <section className="panel">
            <h2>Live Telemetry</h2>
            <div className="card-big">{selected.temp}°C</div>
            <div className="card-meta">
              Active target: {selected.name} ({selected.zone})
            </div>
            <div className="card-meta">Updates committed via typed batch buffer: {tick}</div>
          </section>
        )}

        <aside className="panel">
          <h2>Selected Detail</h2>
          <div className="card-big">{selected.name}</div>
          <div className="card-meta">
            Zone: {selected.zone} · Power: {selected.active ? 'Online' : 'Standby'}
          </div>
          <div className="card-meta">
            Compiled via @asteros/plugin-react -&gt; .astb SlotBlocks + Zero-VDOM Hooks (0 DOM Wrappers)
          </div>
        </aside>
      </main>
    </div>
  );
}
