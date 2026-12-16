'use strict';

const { showSystemSettings, showProfile, showUsers, showUserEdit, showApiKey } = (() => {
  const llm = { url: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', hasKey: true };
  let settingsUpdated = '2026-05-14 18:39:53';
  const users = [
    { role: 'ADMIN', created: '2026-04-04 10:11:27', updated: '2026-05-13 12:41:58' },
    { name: 'Anna', email: 'anna@example.invalid', role: 'USER', created: '2026-05-10 14:31:23' },
    { name: 'Leo', email: 'leo@example.invalid', role: 'USER', created: '2026-05-09 16:00:41' },
    { name: 'Nina', email: 'nina@example.invalid', role: 'ADMIN', created: '2026-05-03 15:07:18' },
    { name: 'Alex', email: 'alex@example.invalid', role: 'USER', created: '2026-04-29 17:18:00' },
    { name: 'Sam', email: 'sam@example.invalid', role: 'USER', created: '2026-04-23 09:11:19' }
  ];

  const timestamp = () => new Date().toLocaleString('sv-SE');
  const field = (title, control) => el('label', 'admin-field', el('strong', '', title), control);
  const close = () => dialog.close();
  const cancel = back => button('action', 'Cancel', back, 'Cancel');

  function input(name, value = '', type = 'text', placeholder = '') {
    const control = el('input', '');
    control.name = name;
    control.type = type;
    control.value = value;
    control.placeholder = placeholder;
    if (type === 'password' || type === 'email') control.autocomplete = 'one-time-code';
    return control;
  }

  function check(name, text, checked) {
    const toggle = input(name, '', 'checkbox');
    toggle.checked = checked;
    return { toggle, label: el('label', 'prefs-check', toggle, text) };
  }

  function editor(fields, save, back = close) {
    const submit = el('button', 'action primary', 'Save');
    const error = el('span', 'admin-error');
    const form = el('form', 'prefs-form', fields, div('admin-actions', error, cancel(back), submit));
    form.onsubmit = event => {
      event.preventDefault();
      error.textContent = save() || '';
    };
    return form;
  }

  function requestState() {
    if (previewState === 'loading') return div('admin-row', icon('arrow-clockwise'), 'Loading…');
    if (previewState === 'error') return div('admin-error', 'Operation failed!');
    return null;
  }

  function advancedTools() {
    const feedback = div('prefs-feedback');
    function operation(text, message) {
      return button('action', text, () => {
        feedback.textContent = typeof message === 'function' ? message() : message;
      }, text);
    }
    function backup(name) {
      const file = input(name, '', 'file');
      const restore = operation('Restore Backup', name + ' restored in preview.');
      restore.disabled = true;
      file.onchange = () => { restore.disabled = !file.files.length; };
      return div('admin-field', el('strong', '', name), operation('Create Backup', name + ' backup created in preview.'), file, restore);
    }
    const region = input('region', '', 'text', 'Empty for all or region');
    const clearCache = operation('Clear Cache', () => {
      if (!confirm('Clear discovery cache?')) return '';
      return region.value.trim() ? 'Cache cleared for ' + region.value.trim() + '.' : 'Discovery cache has been cleared.';
    });
    const clean = operation('Clean Discovery Data', () => {
      if (adminConfig.scanning || adminConfig.discoveryRunning) return 'Cannot clean discovery data while a library job is running.';
      if (!confirm('Delete all discovery tasks, jobs, discovered fields, images, and cached data?')) return '';
      return confirm('Delete manual discovery overrides too? Choose Cancel to keep them.')
        ? 'Discovery data and overrides cleared in preview.' : 'Discovery data cleared in preview. Manual overrides kept.';
    });
    return div('prefs-advanced',
      div('prefs-backups', backup('Playlists'), backup('History')),
      div('prefs-tools',
        div('admin-field', el('strong', '', 'Search Index'), operation('Re-Build Index', 'Started re-building the search index.')),
        div('admin-field', el('strong', '', 'Artwork Thumbnails'), operation('Re-Generate Thumbnails', 'Started re-generating artwork thumbnails.')),
        div('admin-field', el('strong', '', 'Discovery Data'), clean),
        div('prefs-cache admin-field', el('strong', '', 'Discovery Cache'), div('admin-row', region, clearCache)),
        div('admin-field', el('strong', '', 'Discovery Evaluation'), operation('Download JSON', 'JSON export simulated in preview.'))),
      feedback);
  }

  function showSystemSettings(advanced = false) {
    const advancedMode = check('advanced', 'Advanced', advanced === true);
    const tools = advancedTools();
    tools.hidden = !advancedMode.toggle.checked;
    advancedMode.toggle.onchange = () => { tools.hidden = !advancedMode.toggle.checked; };

    const folderRows = div('prefs-folders');
    function folder(path) {
      const row = input('folder', path, 'text', 'Enter full folder path');
      row.required = true;
      return row;
    }
    const folders = adminConfig.folders.map(folder);
    function refreshFolders() {
      folderRows.replaceChildren(...folders.map((path, index) => {
        const add = tool('plus-lg', 'Add library folder', () => {
          folders.push(folder(''));
          refreshFolders();
        });
        const remove = tool('dash-lg', 'Remove library folder', () => {
          folders.splice(index, 1);
          refreshFolders();
        });
        add.disabled = folders.length >= 5;
        remove.disabled = folders.length <= 1;
        return div('admin-row', path, add, remove);
      }));
    }
    refreshFolders();

    const discovery = check('discoveryEnabled', 'Discovery Enabled', adminConfig.discovery);
    const url = input('llmUrl', llm.url, 'url', 'e.g. https://api.openai.com/v1');
    const model = input('llmModel', llm.model, 'text', 'Enter model ID');
    const key = input('llmApiKey', llm.hasKey ? 'pony-demo-key' : '', 'password', 'Leave empty if not required');
    const llmFields = el('fieldset', 'prefs-llm', field('LLM URL', url), field('LLM Model', model), field('LLM API Key', key));
    llmFields.disabled = !discovery.toggle.checked;
    discovery.toggle.onchange = () => { llmFields.disabled = !discovery.toggle.checked; };

    const fields = div('prefs-fields', div('prefs-advanced-toggle', el('small', '', 'Updated ' + settingsUpdated), advancedMode.label),
      tools, div('admin-field', el('strong', '', 'Library Folders'), folderRows), discovery.label, llmFields);
    const form = editor(fields, () => {
      if (discovery.toggle.checked) {
        if (!/^https?:\/\/[^/]+\/.+/i.test(url.value)) return 'Enter an HTTP(S) URL with an API path.';
        if (!model.value.trim()) return 'Enter a model ID to enable discovery.';
      }
      const paths = folders.map(control => control.value.trim());
      if (paths.includes('')) return 'Enter a full folder path.';
      const changed = paths.join('\n') !== adminConfig.folders.join('\n');
      adminConfig.folders = paths;
      adminConfig.discovery = discovery.toggle.checked;
      Object.assign(llm, { url: url.value, model: model.value, hasKey: Boolean(key.value) });
      settingsUpdated = timestamp();
      if (changed && confirm('Library folders updated. Do you want to start scan now?')) showScanning(true);
      else close();
      render();
    });
    adminDialog('Settings', requestState() || form, null, 'prefs-system');
  }

  function showApiKey(back = showProfile) {
    const key = el('textarea', 'prefs-key');
    key.readOnly = true;
    key.value = 'pony-demo-open-subsonic-api-key';
    const feedback = el('small', '');
    const buttons = div('admin-actions', feedback, cancel(back));
    if (navigator.clipboard?.writeText) {
      buttons.append(button('action primary', 'Copy', async () => {
        try {
          await navigator.clipboard.writeText(key.value);
          feedback.textContent = 'Copied to clipboard.';
        } catch {
          feedback.textContent = 'Could not copy to clipboard.';
        }
      }, 'Copy'));
    }
    adminDialog('OpenSubsonic API Key', div('prefs-account', key, buttons), back, 'prefs-api');
  }

  function account(index, profile, back) {
    const user = users[index];
    const name = input('name', user?.name);
    const email = input('email', user?.email, 'email');
    const old = input('oldPassword', '', 'password');
    const password = input('password', '', 'password', user ? 'Leave empty to keep old password' : '');
    const repeat = input('repeatPassword', '', 'password');
    name.required = email.required = true;
    old.required = profile;
    password.required = repeat.required = !user;
    password.minLength = 6;
    const fields = div('prefs-fields');
    let role = user?.role ?? 'USER';
    if (user && !profile) fields.append(div('admin-row prefs-dates', el('small', '', 'Created ' + user.created),
      user.updated ? el('small', '', 'Updated ' + user.updated) : null));
    fields.append(field('Name', name), field('Email', email));
    if (profile) fields.append(field('Old password', old));
    else {
      const roles = div('admin-row', el('strong', '', 'Role'));
      for (const text of ['Admin', 'User']) {
        const radio = input('userRole', text.toUpperCase(), 'radio');
        radio.checked = role === radio.value;
        radio.disabled = index === 0;
        radio.onchange = () => { role = radio.value; };
        roles.append(el('label', 'prefs-check', radio, text));
      }
      fields.append(roles);
    }
    fields.append(field(user ? 'New password' : 'Password', password), field(user ? 'Repeat new password' : 'Repeat password', repeat));
    const form = editor(fields, () => {
      if (!name.value.trim()) return 'Enter a name.';
      if (password.value !== repeat.value) return 'Passwords do not match.';
      if (users.some(other => other !== user && other.email.toLowerCase() === email.value.toLowerCase())) return 'This email is already in use.';
      const values = { name: name.value.trim(), email: email.value.trim(), role };
      if (index === 0) Object.assign(adminConfig, { name: values.name, email: values.email });
      if (user) Object.assign(user, values, { updated: timestamp() });
      else users.splice(1, 0, { ...values, created: timestamp() });
      if (profile) close();
      else showUsers();
    }, back);
    const title = profile ? 'My Profile' : user ? 'Edit User' : 'Create User';
    const open = () => adminDialog(title, requestState() || form, profile ? null : back, 'prefs-account-dialog');
    if (profile) fields.prepend(div('prefs-generate', action('key-fill', 'Generate API Key', () => showApiKey(open))));
    open();
  }

  function syncAdmin() {
    users[0].name = adminConfig.name;
    users[0].email = adminConfig.email;
  }

  function showProfile() {
    syncAdmin();
    account(0, true, close);
  }

  function showUserEdit(index = null, page = 0) {
    syncAdmin();
    account(index, false, () => showUsers(page));
  }

  function showUsers(page = 0) {
    syncAdmin();
    const pages = Math.ceil(users.length / 5);
    page = Number.isInteger(page) ? Math.min(page, pages - 1) : 0;
    const headers = ['Created', 'Updated', 'Name', 'Email', 'Role', ''];
    const rows = el('tbody', '');
    const table = el('table', 'admin-table prefs-table', el('thead', '', el('tr', '', ...headers.map(text => el('th', '', text)))), rows);
    const status = requestState();
    for (let offset = 0; offset < 5; offset++) {
      const index = page * 5 + offset;
      const user = users[index];
      if (!user || status) {
        rows.append(el('tr', '', ...headers.map(() => el('td', ''))));
        continue;
      }
      const edit = tool('pencil', 'Edit', () => showUserEdit(index, page));
      const remove = tool('trash', 'Delete', () => {
        if (confirm('Delete this user?')) {
          users.splice(index, 1);
          showUsers(page);
        }
      }, 'prefs-delete');
      remove.disabled = index === 0;
      rows.append(el('tr', '', ...[user.created, user.updated ?? '', user.name, user.email].map(value => el('td', '', value)),
        el('td', '', user.role === 'ADMIN' ? el('strong', '', user.role) : user.role),
        el('td', '', div('prefs-user-actions', edit, remove))));
    }
    const prev = tool('chevron-left', 'Previous', () => showUsers(page - 1));
    const next = tool('chevron-right', 'Next', () => showUsers(page + 1));
    prev.disabled = !!status || page === 0;
    next.disabled = !!status || page === pages - 1;
    const body = div('prefs-users',
      div('admin-toolbar', button('action primary', 'Create User', () => showUserEdit(null, page), 'Create User')),
      table, div('prefs-pages', prev, status || 'Page ' + (page + 1) + ' of ' + pages, next));
    adminDialog('Users', body, null, 'prefs-user-list');
  }

  return { showSystemSettings, showProfile, showUsers, showUserEdit, showApiKey };
})();
