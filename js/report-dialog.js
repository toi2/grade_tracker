// "Report a problem": a warning first, then a link to GitHub. Nothing about the person or
// their grades is added to the link.

export const ISSUES_URL = 'https://github.com/toi2/grade_tracker/issues/new/choose';

export const openReportDialog = (window) => {
    const { document } = window;
    const make = (tag, className, text) => {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    };

    const dialog = make('dialog', 'sheet-dialog help-dialog report-dialog');
    dialog.setAttribute('aria-labelledby', 'report-title');
    const header = make('div', 'sheet-header');
    const title = make('h2', 'sheet-title', 'Report a problem');
    title.id = 'report-title';
    header.appendChild(title);

    const link = make('a', 'report-link', 'Open a new issue on GitHub');
    link.href = ISSUES_URL;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const body = make('div', 'sheet-body');
    body.append(
        make('p', '', 'Problems and ideas are collected as issues on GitHub. Issues are public, and you need a free GitHub account.'),
        make('p', 'report-warning', 'Do not include your name, student ID, grades or grade sheet.'),
        link
    );

    const close = make('button', 'sheet-cancel btn-secondary', 'Close');
    close.type = 'button';
    close.addEventListener('click', () => dialog.close());
    const footer = make('div', 'sheet-footer sheet-buttons');
    footer.appendChild(close);
    dialog.append(header, body, footer);
    dialog.addEventListener('close', () => dialog.remove());

    document.body.appendChild(dialog);
    dialog.showModal();
    close.focus(); // so that Enter does not leave the page before the warning is read
};
