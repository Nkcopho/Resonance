// The Vary button for an inspector head: nudges every unlocked slider the
// person can see. Shift-click picks anywhere in each range instead.
import { Button } from '../ui/components';
import { IconUndo, IconVary } from '../ui/icons';
import { useVary } from '../ui/vary';
import { toast } from '../shared/toast';

export function VaryButtons() {
  const api = useVary();
  if (!api) return null;
  const run = (big: boolean) => {
    const n = api.vary(big ? 1 : 0.15);
    if (!n) toast(api.lockCount ? 'Everything you can see is locked' : 'Nothing to vary here', 'info');
  };
  return (
    <span className="vary-btns">
      <Button
        size="sm"
        icon={<IconVary />}
        tip="Nudge unlocked sliders. Shift: bigger"
        tipPos="bottom"
        onClick={(e) => run(e.shiftKey)}
      >
        Vary
      </Button>
      <Button size="sm" variant="text" iconOnly icon={<IconUndo />} tip="Undo the last Vary" tipPos="bottom" disabled={!api.canUnvary} onClick={() => api.unvary()} />
    </span>
  );
}
