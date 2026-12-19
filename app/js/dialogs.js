'use strict';

/* =========================================================
   Moderne Dialoge (Ersatz für confirm/alert) und Toasts.
   ========================================================= */

const DIALOG_ICONS = {
  danger: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  warning: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  success: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
};

function dialogIcon(type) {
  const wrap = document.createElement('div');
  wrap.className = `modal-icon ${type}`;
  wrap.innerHTML = `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${DIALOG_ICONS[type]}</svg>`;
  return wrap;
}

/**
 * Zeigt einen Bestätigungsdialog. Liefert ein Promise<boolean>.
 * type: 'danger' | 'warning' | 'info' | 'copy'
 */
function confirmDialog({
  title,
  message = '',
  confirmText = 'Löschen',
  cancelText = 'Abbrechen',
  type = 'danger',
} = {}) {
  return choiceDialog({
    title,
    message,
    type,
    cancelText,
    choices: [{ value: true, label: confirmText, style: type === 'danger' ? 'danger-solid' : 'primary' }],
  }).then((value) => value === true);
}

/**
 * Dialog mit mehreren Auswahl-Buttons. Liefert ein Promise mit dem
 * `value` der gewählten Option oder `null` bei Abbruch.
 * choices: [{ value, label, style: 'primary' | 'ghost' | 'danger-solid' }]
 * validate(value): optional, darf async sein; liefert eine Fehlermeldung,
 * dann bleibt der Dialog offen und zeigt sie an.
 */
function choiceDialog({
  title, message = '', type = 'info', cancelText = 'Abbrechen', choices = [], extra = null, validate = null,
} = {}) {
  return new Promise((resolve) => {
    const modal = document.createElement('dialog');
    modal.className = 'modal';
    modal.setAttribute('aria-labelledby', 'modal-title');

    const titleEl = document.createElement('h2');
    titleEl.id = 'modal-title';
    titleEl.textContent = title;

    const msgEl = document.createElement('p');
    msgEl.textContent = message;

    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'ghost';
    cancel.textContent = cancelText;

    const choiceButtons = choices.map((choice) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = choice.style || 'primary';
      btn.textContent = choice.label;
      btn.addEventListener('click', async () => {
        if (validate && choice.value !== null) {
          const all = [cancel, ...choiceButtons];
          all.forEach((b) => { b.disabled = true; });
          errorEl.hidden = true;
          let error;
          try { error = await validate(choice.value); } catch (err) { error = err.message; }
          all.forEach((b) => { b.disabled = false; });
          if (error) {
            errorEl.textContent = error;
            errorEl.hidden = false;
            return;
          }
        }
        finish(choice.value);
      });
      return btn;
    });

    const errorEl = document.createElement('p');
    errorEl.className = 'modal-error';
    errorEl.setAttribute('role', 'alert');
    errorEl.hidden = true;

    const body = document.createElement('div');
    body.className = 'modal-body';
    body.append(titleEl);
    if (message) body.append(msgEl);
    if (extra) body.append(extra);
    body.append(errorEl);

    const content = document.createElement('div');
    content.className = 'modal-content';
    content.append(dialogIcon(type), body);

    const actions = document.createElement('div');
    actions.className = 'modal-actions';
    if (cancelText) actions.append(cancel);
    actions.append(...choiceButtons);

    modal.append(content, actions);
    document.body.append(modal);

    // Nicht auf das 'close'-Ereignis verlassen: über einem anderen Modal
    // feuert Chrome es nicht zuverlässig. Daher direkt auflösen.
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      modal.classList.add('closing');
      setTimeout(() => { if (modal.open) modal.close(); modal.remove(); }, 150);
      resolve(value);
    };
    cancel.addEventListener('click', () => finish(null));
    modal.addEventListener('click', (e) => { if (e.target === modal) finish(null); });
    modal.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    modal.addEventListener('close', () => finish(null));

    modal.showModal();
    (cancelText ? cancel : choiceButtons[choiceButtons.length - 1]).focus();
  });
}

/**
 * Dialog mit Eingabefeld. Liefert ein Promise mit dem eingegebenen Text
 * oder `null` bei Abbruch.
 */
function promptDialog({
  title,
  message = '',
  value = '',
  placeholder = '',
  inputType = 'text',
  confirmText = 'OK',
  type = 'info',
} = {}) {
  const input = document.createElement('input');
  input.type = inputType;
  input.className = 'field';
  input.value = value;
  input.placeholder = placeholder;
  if (inputType === 'number') input.min = '0';

  const result = choiceDialog({
    title,
    message,
    type,
    extra: input,
    choices: [{ value: 'ok', label: confirmText, style: 'primary' }],
  }).then((choice) => (choice === 'ok' ? input.value.trim() : null));

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      input.closest('dialog')?.querySelector('.modal-actions .primary')?.click();
    }
  });
  requestAnimationFrame(() => { input.focus(); input.select(); });
  return result;
}

/** Hinweisdialog mit nur einem Button. */
function alertDialog({ title, message = '', type = 'info', buttonText = 'OK' } = {}) {
  return confirmDialog({ title, message, type, confirmText: buttonText, cancelText: '' });
}

/* ---------- Toasts ---------- */

function toastHost() {
  let host = document.getElementById('toast-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toast-host';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.append(host);
  }
  // Über geöffneten Modal-Dialogen anzeigen (Top-Layer)
  const openModal = [...document.querySelectorAll('dialog[open]:not(.closing)')].pop();
  const target = openModal || document.body;
  if (host.parentElement !== target) target.append(host);
  return host;
}

/**
 * Kurze Meldung unten am Bildschirm.
 * Optional mit Aktion, z. B. { actionText: 'Rückgängig', onAction() {} }.
 */
function toast(message, { type = 'info', actionText, onAction, duration = 5000 } = {}) {
  const host = toastHost();
  const item = document.createElement('div');
  item.className = `toast ${type}`;

  const text = document.createElement('span');
  text.textContent = message;
  item.append(text);

  let timer;
  const dismiss = () => {
    clearTimeout(timer);
    item.classList.add('leaving');
    setTimeout(() => item.remove(), 200);
  };

  if (actionText && onAction) {
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'toast-action';
    action.textContent = actionText;
    action.addEventListener('click', () => { onAction(); dismiss(); });
    item.append(action);
  }

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close';
  close.setAttribute('aria-label', 'Meldung schließen');
  close.textContent = '×';
  close.addEventListener('click', dismiss);
  item.append(close);

  host.append(item);
  timer = setTimeout(dismiss, duration);
  item.addEventListener('mouseenter', () => clearTimeout(timer));
  item.addEventListener('mouseleave', () => { timer = setTimeout(dismiss, 2500); });
}
