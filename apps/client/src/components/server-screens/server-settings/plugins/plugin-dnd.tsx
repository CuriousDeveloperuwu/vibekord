import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy
} from '@dnd-kit/sortable';
import { memo, useCallback, type ReactNode } from 'react';

type TPluginDndProps = {
  pluginIds: string[];
  disabled: boolean;
  onMove: (pluginId: string, targetId: string) => void;
  children: ReactNode;
};

const PluginDnd = memo(
  ({ pluginIds, disabled, onMove, children }: TPluginDndProps) => {
    const sensors = useSensors(
      useSensor(PointerSensor),
      useSensor(KeyboardSensor, {
        coordinateGetter: sortableKeyboardCoordinates
      })
    );

    const handleDragEnd = useCallback(
      ({ active, over }: DragEndEvent) => {
        if (!over || over.id === active.id) return;

        onMove(String(active.id), String(over.id));
      },
      [onMove]
    );

    return (
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={pluginIds}
          strategy={verticalListSortingStrategy}
          disabled={disabled}
        >
          <div className="divide-y overflow-hidden rounded-lg border">
            {children}
          </div>
        </SortableContext>
      </DndContext>
    );
  }
);

export { PluginDnd };
