// The bar along the bottom of the page, shared so that two messages never overlap. It shows
// the most urgent one; the others wait their turn.

// Most urgent first
const ORDER = ['update', 'backup'];
const bars = new WeakMap();

export const bottomBar = (document) => {
    if (bars.has(document)) return bars.get(document);

    // Empty until needed, so that screen readers notice what appears in it
    const element = document.createElement('div');
    element.className = 'update-bar';
    element.setAttribute('role', 'status');
    document.body.appendChild(element);

    const waiting = new Map(); // key -> its elements
    const render = () => {
        const nodes = waiting.get(ORDER.find(key => waiting.has(key))) ?? [];
        // Left alone when unchanged, so it is not read out again and keeps the focus
        if (nodes.length !== element.childNodes.length || nodes.some((node, i) => element.childNodes[i] !== node)) {
            element.replaceChildren(...nodes);
        }
    };
    const bar = {
        show: (key, ...nodes) => {
            waiting.set(key, nodes);
            render();
        },
        hide: (key) => {
            waiting.delete(key);
            render();
        }
    };
    bars.set(document, bar);
    return bar;
};

// A message and its buttons: [className, text, action]
export const barMessage = (document, message, buttons) => {
    const text = document.createElement('span');
    text.textContent = message;
    // Together, so that on a narrow screen they wrap as a pair
    const actions = document.createElement('span');
    actions.className = 'update-actions';
    actions.append(...buttons.map(([className, label, action]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = className;
        button.textContent = label;
        button.addEventListener('click', action);
        return button;
    }));
    return [text, actions];
};
