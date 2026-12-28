// Two columns of courses without gaps: each card starts where its column ends, whatever its
// neighbour does. The cards stay where they are in the page, so tab order, moving and undo
// are untouched; only their place in the grid is set. Without ResizeObserver, and on one
// column, the stylesheet's grid stands as it is.

const WIDE = '(min-width: 768px)'; // where the grid has two columns (Tailwind's "md")

// Where cards of these heights go, in order: each into the column that is free first, the
// left one on a tie
export const layout = (heights, gap) => {
    const ends = [0, 0];
    return heights.map(height => {
        const column = ends[1] < ends[0] - 0.5 ? 1 : 0;
        const top = ends[column];
        ends[column] = top + height + gap;
        return { column, top, height };
    });
};

export const initPacking = (window) => {
    const wide = window.matchMedia?.(WIDE);
    const containers = new Set();

    // Only on change, so that nothing is redrawn for nothing
    const set = (element, property, value) => {
        if (element.style[property] !== value) element.style[property] = value;
    };

    const gapOf = (container) => parseFloat(window.getComputedStyle(container).columnGap) || 8;

    const pack = (container) => {
        if (!window.ResizeObserver) return;
        const cards = [...container.querySelectorAll('.course-card')];
        // Hidden by a search, or in a collapsed semester: no height, and no place
        const shown = wide?.matches ? cards.filter(card => card.getBoundingClientRect().height > 0) : [];
        cards.filter(card => !shown.includes(card)).forEach(card => {
            set(card, 'gridColumn', '');
            set(card, 'gridRow', '');
        });
        container.classList.toggle('packed', shown.length > 0);
        if (!shown.length) {
            set(container, 'gridTemplateRows', '');
            return;
        }
        const slots = layout(shown.map(card => card.getBoundingClientRect().height), gapOf(container));
        // One grid row between each top or bottom of a card and the next, so the cards fit exactly
        const line = (value) => Math.round(value * 64) / 64; // browsers lay out in 1/64 px or finer
        const lines = [...new Set(slots.flatMap(slot => [line(slot.top), line(slot.top + slot.height)]))].sort((a, b) => a - b);
        set(container, 'gridTemplateRows', lines.slice(1).map((end, index) => `${end - lines[index]}px`).join(' '));
        slots.forEach(({ column, top, height }, index) => {
            set(shown[index], 'gridColumn', String(column + 1));
            set(shown[index], 'gridRow', `${lines.indexOf(line(top)) + 1} / ${lines.indexOf(line(top + height)) + 1}`);
        });
    };

    const packAll = () => containers.forEach(container => {
        if (container.isConnected) pack(container);
        else containers.delete(container);
    });

    // Runs before the browser paints, so a card that grows never shows over the one below.
    // Placing a card does not change its size, so this cannot feed itself.
    const observer = window.ResizeObserver && new window.ResizeObserver(entries => {
        new Set(entries.map(entry => entry.target.closest('.courses-container'))).forEach(container => {
            if (container) pack(container);
        });
    });
    wide?.addEventListener?.('change', packAll);

    return {
        watch: (card) => {
            containers.add(card.parentNode);
            observer?.observe(card);
        },
        packAll,
        // Where the dragged card would land if put before "before" (null: at the end)
        landing: (container, dragged, before) => {
            const cards = [...container.querySelectorAll('.course-card')]
                .filter(card => card !== dragged && card.getBoundingClientRect().height > 0);
            const index = before && before !== dragged ? cards.indexOf(before)
                // Before itself: where it is now
                : before ? cards.filter(card => card.compareDocumentPosition(dragged) & 4).length : cards.length;
            cards.splice(index, 0, dragged);
            const gap = gapOf(container);
            const { column, top, height } = layout(cards.map(card => card.getBoundingClientRect().height), gap)[index];
            const width = (container.getBoundingClientRect().width - gap) / 2;
            return { left: column * (width + gap), top, width, height };
        }
    };
};
