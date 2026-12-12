import { useState } from 'react';
import { Segmented } from '../../ui/controls';
import { Oscillations } from './Oscillations';
import { Plasticity } from './Plasticity';
import { Synchrony } from './Synchrony';

type Tab = 'osc' | 'sync' | 'plast';

export function ActivityModule() {
  const [tab, setTab] = useState<Tab>('osc');
  return (
    <div style={{ height: '100%', display: 'grid', gridTemplateRows: 'auto 1fr', minHeight: 0 }}>
      <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'center' }}>
        <div style={{ width: 620 }}>
          <Segmented<Tab>
            options={[
              { id: 'osc', label: 'Oscillations & EEG bands' },
              { id: 'sync', label: 'Network synchronisation' },
              { id: 'plast', label: 'Plasticity: LTP / LTD' },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
      </div>
      <div style={{ minHeight: 0 }}>
        {tab === 'osc' && <Oscillations />}
        {tab === 'sync' && <Synchrony />}
        {tab === 'plast' && <Plasticity />}
      </div>
    </div>
  );
}
