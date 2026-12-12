import { Look, useApp } from '../state/appStore';
import { Segmented } from './controls';

/** Glass / Simple rendering switch; one setting shared by every 3D lab. */
export function LookToggle() {
  const look = useApp((s) => s.look);
  const setLook = useApp((s) => s.setLook);
  return (
    <Segmented<Look>
      small
      options={[
        { id: 'glass', label: 'Glass' },
        { id: 'simple', label: 'Simple' },
      ]}
      value={look}
      onChange={setLook}
    />
  );
}
