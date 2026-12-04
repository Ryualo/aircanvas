import { Copy, Minus, Paintbrush, Plus, RotateCcw, RotateCw, Trash } from 'lucide-react';
import { useApp } from '../state/store';
import { getEngine } from '../runtime';
import { deleteSelected, duplicateSelected, recolorSelected, rotateSelected, scaleSelected } from '../engine/ops';
import { IconButton } from './IconButton';

const STEP = Math.PI / 12;

export function SelectionBar() {
  const selected = useApp((s) => s.selectedId);
  const tool = useApp((s) => s.tool);
  if (!selected || tool !== 'select') return null;
  const e = getEngine();
  if (!e) return null;
  return (
    <div className="selection-bar panel" role="toolbar" aria-label="Selected object">
      <IconButton label="Rotate left" tipSide="top" onClick={() => rotateSelected(e, 'yaw', -STEP)}>
        <RotateCcw size={18} />
      </IconButton>
      <IconButton label="Rotate right (R)" tipSide="top" onClick={() => rotateSelected(e, 'yaw', STEP)}>
        <RotateCw size={18} />
      </IconButton>
      <IconButton label="Tilt (T)" tipSide="top" onClick={() => rotateSelected(e, 'pitch', STEP)}>
        <RotateCw size={18} style={{ transform: 'rotate(90deg)' }} />
      </IconButton>
      <div className="sep v" />
      <IconButton label="Smaller ( [ )" tipSide="top" onClick={() => scaleSelected(1 / 1.12)}>
        <Minus size={18} />
      </IconButton>
      <IconButton label="Larger ( ] )" tipSide="top" onClick={() => scaleSelected(1.12)}>
        <Plus size={18} />
      </IconButton>
      <div className="sep v" />
      <IconButton label="Apply current colour" tipSide="top" onClick={recolorSelected}>
        <Paintbrush size={18} />
      </IconButton>
      <IconButton label="Duplicate (Ctrl+D)" tipSide="top" onClick={() => duplicateSelected(e)}>
        <Copy size={18} />
      </IconButton>
      <IconButton label="Delete (Del)" tipSide="top" className="danger" onClick={deleteSelected}>
        <Trash size={18} />
      </IconButton>
    </div>
  );
}
