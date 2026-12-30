// The help shown when "Sync from Connect" gets no answer from the add-on: how to get the
// grade sheet by hand, and where to get the add-on.

const CONNECT_URL = 'https://connect.bracu.ac.bd/student/grade-sheet';
export const FIREFOX_ADDON_URL = 'https://addons.mozilla.org/firefox/addon/grade-tracker-sync-for-bracu/';
// Chrome and Brave have no store page, so they get the steps for loading it by hand
export const ADDON_INSTALL_URL = 'https://github.com/toi2/grade_tracker/blob/main/extension/README.md#install';

// importSheet is called straight from the button's click, so it may open a file picker.
// Closing the dialog puts the focus back on opener.
export const openConnectHelp = ({ window, opener, importSheet }) => {
    const { document } = window;

    const make = (tag, className, text) => {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    };
    const link = (className, text, address) => {
        const element = make('a', className, text);
        element.href = address;
        element.target = '_blank';
        element.rel = 'noopener noreferrer';
        return element;
    };
    const button = (className, text) => {
        const element = make('button', className, text);
        element.type = 'button';
        return element;
    };

    const dialog = make('dialog', 'sheet-dialog help-dialog');
    dialog.setAttribute('aria-labelledby', 'help-title');

    const header = make('div', 'sheet-header');
    const title = make('h2', 'sheet-title', 'Get your grades from Connect');
    title.id = 'help-title';
    header.appendChild(title);

    const steps = make('ol', 'help-steps');
    const first = make('li');
    first.append(link('help-connect', 'Open Connect', CONNECT_URL), ' and sign in.');
    steps.append(first, make('li', '', 'Download your grade sheet PDF.'), make('li', '', 'Come back here and choose the PDF.'));

    const choose = button('help-import btn-primary', 'Import Grade Sheet');
    const action = make('div', 'sheet-buttons help-action');
    action.appendChild(choose);

    const addon = make('div', 'help-addon');
    addon.append(
        make('h3', 'help-heading', 'With the browser add-on'),
        make('p', '', 'The optional add-on for computers saves you the download step. Reload this page after installing it.'),
        link('help-install', 'Install in Firefox', FIREFOX_ADDON_URL),
        link('help-install', 'Set up in Chrome or Brave', ADDON_INSTALL_URL)
    );

    const body = make('div', 'sheet-body');
    body.append(
        make('h3', 'help-heading', 'Without installing anything'), steps, action, addon,
        make('p', 'sheet-note', 'Your grade sheet is read on this device and never uploaded.')
    );

    const close = button('help-close btn-secondary', 'Close');
    const buttons = make('div', 'sheet-buttons');
    buttons.appendChild(close);
    const footer = make('div', 'sheet-footer');
    footer.appendChild(buttons);
    dialog.append(header, body, footer);

    choose.addEventListener('click', () => {
        dialog.close();
        importSheet();
    });
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
        dialog.remove();
        opener.focus();
    });

    document.body.appendChild(dialog);
    dialog.showModal();
    choose.focus();
    return dialog;
};
