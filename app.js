(function () {
  'use strict';

  var STORAGE_KEY = 'cnt-assessment-identity';
  var CONTACT = 'rahmat@cnt.id';
  var GENERIC_ERROR = 'Something went wrong. Check your connection and try again. If it keeps happening, email ' + CONTACT + '.';

  var config = window.ASSESSMENT_CONFIG || {};
  var client = null;
  var identity = null;

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /* ---------- backend ---------- */

  function getClient() {
    if (client) return client;
    var configured = /^https:\/\//.test(config.SUPABASE_URL || '') &&
      config.SUPABASE_ANON_KEY && config.SUPABASE_ANON_KEY.indexOf('REPLACE_') !== 0;
    if (!configured || !window.supabase) return null;
    client = window.supabase.createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    return client;
  }

  function rpc(name, params) {
    var backend = getClient();
    if (!backend) return Promise.reject(new Error('Backend is not available'));
    return backend.rpc(name, params).then(function (result) {
      if (result.error) throw result.error;
      if (!result.data) throw new Error('Empty response');
      return result.data;
    });
  }

  /* ---------- UI helpers ---------- */

  function showScreen(name) {
    ['start', 'assessment', 'done'].forEach(function (screen) {
      $('screen-' + screen).hidden = screen !== name;
    });
    var reached = true;
    document.querySelectorAll('.steps li').forEach(function (item) {
      var current = item.getAttribute('data-step') === name;
      if (current) {
        item.setAttribute('aria-current', 'step');
        reached = false;
      } else {
        item.removeAttribute('aria-current');
      }
      item.classList.toggle('complete', reached && !current);
    });
    window.scrollTo(0, 0);
  }

  function focusHeading(id) { $(id).focus({ preventScroll: true }); }

  function setFieldError(inputId, message) {
    var input = $(inputId);
    var error = $(inputId + '-error');
    error.textContent = message || '';
    error.hidden = !message;
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  function setAlert(id, message) {
    var box = $(id);
    box.textContent = message || '';
    box.hidden = !message;
  }

  function setBusy(form, busy, label) {
    var button = form.querySelector('button[type="submit"]');
    if (busy) {
      button.dataset.label = button.textContent;
      button.textContent = label;
    } else if (button.dataset.label) {
      button.textContent = button.dataset.label;
    }
    button.disabled = busy;
  }

  function errorMessage(code) {
    if (code === 'not_found') {
      return 'We could not find an assessment matching that name or email and role. Check the spelling, your email and your role, or email ' + CONTACT + '.';
    }
    return GENERIC_ERROR;
  }

  function isEmail(value) {
    return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  }

  function isWebUrl(value) {
    // Require an explicit scheme so relative or malformed links are never used.
    if (!/^https?:\/\/[^\s]+$/i.test(value || '')) return false;
    try {
      var protocol = new URL(value).protocol;
      return protocol === 'http:' || protocol === 'https:';
    } catch (e) {
      return false;
    }
  }

  function setLink(anchor, url, text) {
    if (isWebUrl(url)) anchor.href = url;
    else anchor.removeAttribute('href');
    if (text !== undefined) anchor.textContent = text;
  }

  /* ---------- markdown ---------- */

  var ALLOWED_TAGS = ['A', 'BLOCKQUOTE', 'BR', 'CODE', 'DEL', 'EM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR',
    'LI', 'OL', 'P', 'PRE', 'STRONG', 'TABLE', 'TBODY', 'TD', 'TH', 'THEAD', 'TR', 'UL'];
  var DROPPED_TAGS = ['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'TEMPLATE', 'NOSCRIPT'];

  // Copies only allowlisted elements into the page. No attributes survive except safe link targets.
  function copySafe(source, target) {
    source.childNodes.forEach(function (child) {
      if (child.nodeType === Node.TEXT_NODE) {
        target.appendChild(document.createTextNode(child.textContent));
        return;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      var tag = child.tagName.toUpperCase();
      if (DROPPED_TAGS.indexOf(tag) !== -1) return;
      if (ALLOWED_TAGS.indexOf(tag) === -1) {
        copySafe(child, target);
        return;
      }
      var node = document.createElement(tag);
      if (tag === 'A' && isWebUrl(child.getAttribute('href'))) {
        node.href = child.getAttribute('href');
        node.target = '_blank';
        node.rel = 'noopener noreferrer';
      }
      copySafe(child, node);
      target.appendChild(node);
    });
  }

  function renderMarkdown(container, markdown) {
    var text = String(markdown || '');
    try {
      var parsed = new DOMParser().parseFromString(window.marked.parse(text), 'text/html');
      copySafe(parsed.body, container);
    } catch (e) {
      container.textContent = text;
      container.classList.add('plain');
    }
  }

  /* ---------- screens ---------- */

  function formatMinutes(minutes) {
    var total = Number(minutes);
    if (!total || total < 0) return '';
    var hours = Math.floor(total / 60);
    var rest = total % 60;
    var parts = [];
    if (hours) parts.push(hours + (hours === 1 ? ' hour' : ' hours'));
    if (rest) parts.push(rest + ' minutes');
    return parts.join(' ');
  }

  function taskCard(task, index) {
    var card = el('article', 'card task');
    card.appendChild(el('p', 'task-meta', ['Task ' + (index + 1), formatMinutes(task.minutes)].filter(Boolean).join(' · ')));
    card.appendChild(el('h3', '', task.title));
    var body = el('div', 'markdown');
    renderMarkdown(body, task.instruction_md);
    card.appendChild(body);
    if (task.deliverable) {
      var box = el('div', 'deliverable');
      box.appendChild(el('strong', '', 'Deliverable'));
      var deliverable = el('div', 'markdown');
      renderMarkdown(deliverable, task.deliverable);
      box.appendChild(deliverable);
      card.appendChild(box);
    }
    return card;
  }

  function showAssessment(data) {
    $('greeting').textContent = 'Hello, ' + (data.name || identity.name);
    $('candidate-email').textContent = data.email || identity.email;
    $('role-pill').textContent = data.role_name || '';
    var budget = formatMinutes(data.time_budget_minutes);
    $('time-budget').textContent = budget ? 'Time budget: ' + budget : '';
    setLink($('repo-link'), data.repo_url || config.REPO_URL);

    var tasks = $('tasks');
    tasks.textContent = '';
    (data.tasks || []).forEach(function (task, index) {
      tasks.appendChild(taskCard(task, index));
    });

    $('submit-form').reset();
    setFieldError('pr-url', '');
    setAlert('submit-alert', '');
    showScreen('assessment');
    focusHeading('greeting');
  }

  function showDone(submission, alreadySubmitted) {
    $('done-title').textContent = alreadySubmitted ? 'Already submitted' : 'Submission received';
    var email = (submission && submission.candidate_email) || (identity && identity.email) || '';
    $('done-email').textContent = email;
    $('done-email').hidden = !email;
    var message = alreadySubmitted
      ? 'We already have your submission. To change it, email ' + CONTACT + '.'
      : 'Thank you. We have recorded your pull request.';
    message += ' HR has received your submission and will schedule a 30-minute walkthrough.';
    var date = submission && submission.created_at ? new Date(submission.created_at) : null;
    if (date && !isNaN(date.getTime())) {
      message += ' Submitted on ' + date.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' }) + '.';
    }
    $('done-message').textContent = message;
    var url = submission && submission.pr_url;
    $('done-link-row').hidden = !url;
    setLink($('done-link'), url, url || '');
    showScreen('done');
    focusHeading('done-title');
  }

  // Best effort: the submission is already saved, so an email failure is never shown.
  function notifySubmission(submissionId) {
    if (!submissionId) return;
    try {
      getClient().functions.invoke('notify-submission', { body: { submission_id: submissionId } })
        .then(function (result) { if (result.error) console.warn(result.error); })
        .catch(function (error) { console.warn(error); });
    } catch (error) {
      console.warn(error);
    }
  }

  /* ---------- events ---------- */

  function onStart(event) {
    event.preventDefault();
    var form = event.currentTarget;
    var name = $('name').value.trim().replace(/\s+/g, ' ');
    var email = $('email').value.trim();
    var role = $('role').value;
    var emailValid = isEmail(email);
    setFieldError('name', name ? '' : 'Enter your full name.');
    setFieldError('email', emailValid ? '' : 'Enter a valid email address, such as you@example.com.');
    setFieldError('role', role ? '' : 'Select your role.');
    setAlert('start-alert', '');
    if (!name || !emailValid || !role) {
      $(!name ? 'name' : !emailValid ? 'email' : 'role').focus();
      return;
    }

    setBusy(form, true, 'Loading…');
    rpc('get_assessment', { p_name: name, p_role: role, p_email: email }).then(function (data) {
      if (data.error) {
        setAlert('start-alert', errorMessage(data.error));
        return;
      }
      identity = { name: name, role: role, email: email };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(identity)); } catch (e) { /* storage blocked */ }
      if (data.submission) showDone(data.submission, true);
      else showAssessment(data);
    }).catch(function (error) {
      console.error(error);
      setAlert('start-alert', GENERIC_ERROR);
    }).then(function () {
      setBusy(form, false);
    });
  }

  function onSubmit(event) {
    event.preventDefault();
    var form = event.currentTarget;
    var prUrl = $('pr-url').value.trim();
    var notes = $('notes').value.trim();
    var valid = isWebUrl(prUrl);
    setFieldError('pr-url', valid ? '' : 'Enter a link starting with http:// or https://, such as https://github.com/owner/repository/pull/1.');
    setAlert('submit-alert', '');
    if (!valid) {
      $('pr-url').focus();
      return;
    }

    setBusy(form, true, 'Submitting…');
    rpc('submit_assessment', {
      p_name: identity.name,
      p_role: identity.role,
      p_pr_url: prUrl,
      p_notes: notes,
      p_email: identity.email
    }).then(function (data) {
      if (data.error) {
        setAlert('submit-alert', errorMessage(data.error));
        return;
      }
      if (data.already_submitted) {
        showDone(data.submission, true);
        return;
      }
      notifySubmission(data.submission_id);
      showDone({ pr_url: prUrl }, false);
    }).catch(function (error) {
      console.error(error);
      setAlert('submit-alert', GENERIC_ERROR);
    }).then(function () {
      setBusy(form, false);
    });
  }

  function restart() {
    identity = null;
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* storage blocked */ }
    $('start-form').reset();
    setAlert('start-alert', '');
    showScreen('start');
    focusHeading('start-title');
  }

  function prefill() {
    try {
      var saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved) {
        $('name').value = saved.name || '';
        $('email').value = saved.email || '';
        $('role').value = saved.role || '';
      }
    } catch (e) { /* ignore bad or blocked storage */ }
  }

  $('start-form').addEventListener('submit', onStart);
  $('submit-form').addEventListener('submit', onSubmit);
  document.querySelectorAll('[data-action="restart"]').forEach(function (button) {
    button.addEventListener('click', restart);
  });
  prefill();
  showScreen('start');
})();
