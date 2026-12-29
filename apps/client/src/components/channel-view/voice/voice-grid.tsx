import { getOwnerWindow, isElement } from '@/helpers/owner-window';
import { cn } from '@/lib/utils';
import { Tooltip } from '@sharkord/ui';
import { ChevronDown, Users } from 'lucide-react';
import {
  isValidElement,
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode
} from 'react';
import { useTranslation } from 'react-i18next';

type TVoiceGridProps = {
  children: ReactNode[];
  pinnedCardId?: string;
  className?: string;
  onToggleFocus: (id: string) => void;
};

const OPTIMAL_CELL_ASPECT_RATIO = 1.5;

const VoiceGrid = memo(
  ({ children, pinnedCardId, className, onToggleFocus }: TVoiceGridProps) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const [containerSize, setContainerSize] = useState<{
      width: number;
      height: number;
    } | null>(null);
    const [hideParticipants, setHideParticipants] = useState(false);
    const { t } = useTranslation();

    const handleToggleParticipants = useCallback(() => {
      setHideParticipants((hidden) => !hidden);
    }, []);

    useLayoutEffect(() => {
      const element = containerRef.current;
      if (!element) return;

      const updateSize = () => {
        const rect = element.getBoundingClientRect();
        setContainerSize({ width: rect.width, height: rect.height });
      };

      updateSize();

      const resizeObserver = new (getOwnerWindow(element).ResizeObserver)(
        updateSize
      );
      resizeObserver.observe(element);

      return () => resizeObserver.disconnect();
    }, []);

    const handleTileClick = useCallback(
      (event: MouseEvent<HTMLDivElement>) => {
        const target = event.target;
        if (
          !isElement(target) ||
          !event.currentTarget.contains(target) ||
          target.closest(
            'button, input, select, textarea, a, [role="button"], [role="menuitem"], [role="dialog"], [contenteditable], [data-voice-controls]'
          ) ||
          event.defaultPrevented ||
          event.button !== 0
        )
          return;
        const id = event.currentTarget.dataset.cardId;
        if (id) onToggleFocus(id);
      },
      [onToggleFocus]
    );

    const handleTileKey = useCallback(
      (event: KeyboardEvent<HTMLDivElement>) => {
        if (
          event.target !== event.currentTarget ||
          (event.key !== 'Enter' && event.key !== ' ')
        )
          return;
        event.preventDefault();
        const id = event.currentTarget.dataset.cardId;
        if (id) onToggleFocus(id);
      },
      [onToggleFocus]
    );

    const calculateOptimalGrid = (
      totalCards: number,
      containerWidth: number,
      containerHeight: number
    ) => {
      if (totalCards <= 1 || containerWidth <= 0 || containerHeight <= 0) {
        return { cols: 1 };
      }

      const maxCols = totalCards;

      let bestCols = 1;
      let bestScore = Infinity;

      for (let cols = 1; cols <= maxCols; cols++) {
        const rows = Math.ceil(totalCards / cols);
        const cellWidth = containerWidth / cols;
        const cellHeight = containerHeight / rows;
        const cellAspectRatio = cellWidth / cellHeight;

        const score = Math.abs(cellAspectRatio - OPTIMAL_CELL_ASPECT_RATIO);
        if (score < bestScore) {
          bestScore = score;
          bestCols = cols;
        }
      }

      return { cols: bestCols };
    };

    const gridCols = useMemo(() => {
      const childArray = Array.isArray(children) ? children : [children];
      const totalCards = childArray.length;

      if (!containerSize) {
        return 1;
      }

      const { cols } = calculateOptimalGrid(
        totalCards,
        containerSize.width,
        containerSize.height
      );

      return cols;
    }, [children, containerSize]);

    const pinnedIndex = children.findIndex(
      (card) => isValidElement(card) && card.key === pinnedCardId
    );
    const hasPinnedCard = pinnedIndex !== -1;
    const regularCount = children.length - (hasPinnedCard ? 1 : 0);
    const showParticipants =
      hasPinnedCard && regularCount > 0 && !hideParticipants;

    const rows = Math.max(1, Math.ceil(children.length / gridCols));
    const lastRowCount = children.length % gridCols || gridCols;
    const lastRowOffset =
      lastRowCount < gridCols ? ((gridCols - lastRowCount) / 2) * 100 : 0;
    const lastRowStart = children.length - lastRowCount;

    useLayoutEffect(() => {
      if (containerRef.current) containerRef.current.scrollLeft = 0;
    }, [pinnedCardId, showParticipants]);

    // Keep every keyed card under the same parent and in its original DOM
    // order. Moving between two React subtrees resets the video element and
    // its visibility observer, which can pause the receive consumer.
    return (
      <div
        ref={containerRef}
        className={cn(
          'grid size-full min-h-0 min-w-0 p-3',
          hasPinnedCard ? 'gap-2 overflow-x-auto overflow-y-hidden' : 'gap-3',
          className
        )}
        style={{
          containerType: hasPinnedCard ? 'inline-size' : undefined,
          gridTemplateColumns: hasPinnedCard
            ? showParticipants
              ? `minmax(0, 1fr) repeat(${regularCount}, 10rem) minmax(0, 1fr)`
              : 'minmax(0, 1fr)'
            : `repeat(${gridCols}, minmax(0, 1fr))`,
          gridTemplateRows: hasPinnedCard
            ? showParticipants
              ? 'minmax(0, 1fr) 6rem'
              : 'minmax(0, 1fr)'
            : `repeat(${rows}, minmax(0, 1fr))`
        }}
      >
        {children.map((card, index) => {
          const isPinned = index === pinnedIndex;
          const regularIndex = index < pinnedIndex ? index : index - 1;

          return (
            <div
              key={isValidElement(card) ? card.key : index}
              data-card-id={
                isValidElement(card) ? (card.key ?? undefined) : undefined
              }
              data-focused={isPinned || undefined}
              role="group"
              tabIndex={0}
              onClick={handleTileClick}
              onKeyDown={handleTileKey}
              className={cn(
                'min-h-0 min-w-0 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
                isPinned && 'sticky left-0 z-10',
                hasPinnedCard && !isPinned && !showParticipants && 'hidden'
              )}
              style={
                isPinned
                  ? {
                      gridColumn: '1 / -1',
                      gridRow: 1,
                      // Keep the main tile as wide as the viewport of the
                      // grid, not the horizontally scrollable tile strip.
                      width: '100cqw',
                      justifySelf: 'start'
                    }
                  : hasPinnedCard
                    ? { gridColumn: regularIndex + 2, gridRow: 2 }
                    : lastRowOffset && index >= lastRowStart
                      ? { transform: `translateX(${lastRowOffset}%)` }
                      : undefined
              }
            >
              {card}
              {isPinned && regularCount > 0 && (
                <div className="flex w-full justify-center absolute bottom-0 left-0 right-0 mb-2 pointer-events-none">
                  <Tooltip content={t('toggleParticipants')}>
                    <button
                      className={cn(
                        'inline-flex items-center justify-center rounded px-3 py-2 gap-1',
                        'pointer-events-auto shadow-xl transition-all',
                        'bg-black/70 hover:bg-black/80',
                        'hidden group-hover/voice-stage:inline-flex pointer-coarse:inline-flex'
                      )}
                      onClick={handleToggleParticipants}
                      aria-label={t('toggleParticipants')}
                    >
                      <Users className="size-3" />
                      <ChevronDown
                        className={cn(
                          'size-3 transition-transform duration-300 ease-in-out -mr-0.5',
                          hideParticipants && 'rotate-180'
                        )}
                      />
                    </button>
                  </Tooltip>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }
);

export { VoiceGrid };
