// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Timber & Flint shared theme (material set, day/dusk/night tint, ember accent), icons and event copy.
var TF = (function () {
  var root = document.documentElement;
  var MATERIALS = {
    Timber:  ['#6B4A2B', '#4A311C', '#E6C48A', '#2A1A10'],
    Stone:   ['#565B5E', '#3F4447', '#A9B0B2', '#1E2224'],
    Leather: ['#5A3A28', '#3B2418', '#D9B98A', '#1D100A']
  };
  var TINTS = {
    Day:   'rgba(0,0,0,0)',
    Dusk:  'rgba(190,90,30,.22)',
    Night: 'rgba(20,40,90,.4)'
  };
  var TIMES = ['Day', 'Dusk', 'Night'];
  var NAMES = ['#9ED6F0', '#FFB3A0', '#D9BDFF', '#F5A04A', '#B8E08A'];

  var lastFieldTime = null;
  var currentTime = 'Day';
  var timeListeners = [];

  function activeTime(f) {
    var stored = Kit.get('timeOverride', null);
    if (stored && TINTS[stored]) return stored;
    var ft = f && f.time;
    return TINTS[ft] ? ft : 'Day';
  }

  function applyTheme(f) {
    f = f || Kit.fields() || {};
    if (lastFieldTime !== null && f.time && f.time !== lastFieldTime) {
      if (Kit.get('timeOverride', null)) Kit.put('timeOverride', null);
    }
    if (f.time) lastFieldTime = f.time;

    var m = MATERIALS[f.material] || MATERIALS.Timber;
    var t = activeTime(f);
    currentTime = t;
    var accent = f.accent || '#E8832B';
    var po = f.plateOpacity == null ? 1 : Math.max(0.6, Math.min(1, (+f.plateOpacity || 100) / 100));
    var s = Math.max(0.8, Math.min(1.3, (+f.textSize || 100) / 100));

    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--ember', accent);
    set('--m1', m[0]);
    set('--m2', m[1]);
    set('--stitch', m[2]);
    set('--rim', m[3]);
    set('--tint', TINTS[t]);
    set('--po', String(po));
    set('--s', String(s));
    root.setAttribute('data-time', t.toLowerCase());
    root.setAttribute('data-material', (f.material || 'Timber').toLowerCase());
    timeListeners.forEach(function (fn) { try { fn(t); } catch (err) { console.error(err); } });
  }

  Kit.onFields(applyTheme);
  if (window.lightair) {
    lightair.on('storage', function () { applyTheme(Kit.fields()); });
    lightair.on('button', function (name) {
      if (name !== 'cycleTime') return;
      var idx = TIMES.indexOf(currentTime);
      var next = TIMES[(idx + 1) % TIMES.length];
      Kit.put('timeOverride', next);
      applyTheme(Kit.fields());
    });
  }

  // Event icons (matching Alerts.dc.html, AlertStates.dc.html, RecentEvents.dc.html, Ticker.dc.html)
  var EVENT_ICONS = {
    follow: { d1: 'M12 3 L22 20 H2Z', fill: '#EBD3A0', d2: 'M12 11 L8.5 20 M12 11 L15.5 20' },
    sub:    { d1: 'M3 6 H21 V20 H3Z', fill: '#C99A5B', d2: 'M3 6 L21 20 M21 6 L3 20' },
    paid:   { d1: 'M12 3 L20 8 L19 17 L12 21 L5 17 L4 8Z', fill: '#E8B04A', d2: 'M12 3 V21 M4 8 L19 17' },
    cheer:  { d1: 'M12 2 C18 9 18 14 12 17 C6 14 6 9 12 2Z', fill: 'var(--ember)', d2: 'M12 17 V22', s2: '#C99A5B' },
    raid:   { d1: 'M9 4 C15 3 19 6 20 10 C17 9 14 9 11 10Z', fill: '#B8C0C2', d2: 'M10 3 L10 22', s2: '#C99A5B' },
    redeem: { d1: 'M12 3 L20 12 L12 21 L4 12Z', fill: '#9CBF6E', d2: 'M12 7 V17 M7 12 H17' }
  };

  function eventIcon(kind) {
    var ic = EVENT_ICONS[kind] || EVENT_ICONS.follow;
    var p2 = ic.d2 ? '<path d="' + ic.d2 + '" fill="none"' + (ic.s2 ? ' stroke="' + ic.s2 + '" stroke-width="2.4"' : '') + '/>' : '';
    var p1 = '<path d="' + ic.d1 + '" fill="' + ic.fill + '"/>';
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (ic.s2 ? p2 + p1 : p1 + p2) + '</svg>';
  }

  // Role badges from Chat.dc.html: flame (host), hammer (mod), nugget (vip), leaf (sub)
  var BADGES = {
    host: 'M10 2 C15 8 15 13 10 17 C5 13 5 8 10 2Z',
    mod:  'M3 4 H14 V8 H11 V18 H7 V8 H3Z',
    vip:  'M10 2 L17 6 L16 14 L10 18 L4 14 L3 6Z',
    sub:  'M3 17 C3 8 9 3 17 3 C17 11 12 17 3 17Z'
  };

  function roleBadge(role) {
    var d = BADGES[role];
    if (!d) return '';
    return '<svg class="badge" viewBox="0 0 20 20" aria-hidden="true"><path d="' + d + '" fill="#EBD3A0" stroke="#1E1510" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  }

  // Time of day sun / dusk / moon SVGs from DaysSurvived.dc.html
  var TIME_ICONS = {
    Day:   ['M12 7.5 A4.5 4.5 0 1 0 12 16.5 A4.5 4.5 0 1 0 12 7.5Z', 'M12 1.5 V4 M12 20 V22.5 M1.5 12 H4 M20 12 H22.5 M4.5 4.5 L6.3 6.3 M17.7 17.7 L19.5 19.5 M19.5 4.5 L17.7 6.3 M6.3 17.7 L4.5 19.5', '#F5C451'],
    Dusk:  ['M4 17 A8 8 0 0 1 20 17Z', 'M2 20 H22 M12 5 V7 M4.5 9 L6 10.5 M19.5 9 L18 10.5', '#F08A3E'],
    Night: ['M15 3 A9.5 9.5 0 1 0 21 16 A7.5 7.5 0 1 1 15 3Z', 'M19 4 V7 M17.5 5.5 H20.5', '#D8DEF0']
  };

  function timeIcon(t) {
    var sv = TIME_ICONS[t] || TIME_ICONS.Day;
    return '<svg width="40" height="40" viewBox="0 0 24 24" role="img" aria-label="' + Kit.esc(t || 'Day') + '">' +
      '<path d="' + sv[0] + '" fill="' + sv[2] + '" stroke="#1E1510" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<path d="' + sv[1] + '" fill="none" stroke="' + sv[2] + '" stroke-width="1.8" stroke-linecap="round"/></svg>';
  }

  function nameColour(n) {
    var h = 0, s = String(n || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }

  // Short survival-craft event lines for Recent Events
  function deed(e) {
    var k = Kit.kind(e), a = Kit.amount(e);
    switch (k) {
      case 'follow': return 'joined the camp';
      case 'sub':    return a ? 'subscribed, ' + a : 'subscribed';
      case 'paid':   return 'sent ' + a;
      case 'cheer':  return 'cheered ' + a;
      case 'raid':   return 'raided with ' + (e.kind && e.kind.viewers || 0);
      case 'redeem': return 'claimed ' + (e.headline || e.text || 'a favour');
      default:       return '';
    }
  }

  // Alert subtitle lines matching Alerts.dc.html / AlertStates.dc.html
  function alertLine(e, k) {
    var a = Kit.amount(e);
    switch (k) {
      case 'follow': return 'joins the camp';
      case 'sub':    return a ? 'subscribed for ' + a : 'subscribed';
      case 'paid':   return 'sent ' + a;
      case 'cheer':  return 'cheers with ' + a;
      case 'raid':   return 'rolls in with ' + (e.kind && e.kind.viewers || 0) + ' traders';
      case 'redeem': return 'claimed ' + (e.headline || e.text || 'a camp favour');
      default:       return '';
    }
  }

  return {
    time: function () { return currentTime; },
    onTime: function (fn) { timeListeners.push(fn); fn(currentTime); },
    eventIcon: eventIcon,
    roleBadge: roleBadge,
    timeIcon: timeIcon,
    nameColour: nameColour,
    deed: deed,
    alertLine: alertLine
  };
})();

// Timber & Flint chat box: each message on its own riveted plate, newest at the bottom.
var list = document.getElementById('list');
var buffer = [];
var timers = {};

function shown(e, f) {
  if (Kit.kind(e) !== 'message' || !e.user) return false;
  if (f.hideCommands !== false && /^\s*!/.test(e.text || '')) return false;
  var hidden = String(f.hideUsers || '').toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  return hidden.indexOf(Kit.name(e).toLowerCase()) < 0 && hidden.indexOf((e.user.login || '').toLowerCase()) < 0;
}

function buildRow(e, f, animate) {
  var d = document.createElement('div');
  d.className = 'plate cm' + (animate ? ' rise' : '');
  d.dataset.id = String(e.native_id || e.id);
  d.dataset.user = String(e.user.id || '');
  var b = Kit.badge(e), icons = '';
  if (f.showPlatform !== false && e.platform) {
    icons += '<img class="pf" alt="" src="' + Kit.icon(e.platform) + '">';
  }
  if (f.showBadges !== false && b) {
    icons += TF.roleBadge(b);
  }
  var colour = f.ownColours && e.user.color ? Kit.esc(e.user.color) : TF.nameColour(Kit.name(e));
  d.innerHTML = '<div class="bg"></div><div class="in">' + icons +
    '<b class="nm" style="color:' + colour + '">' + Kit.esc(Kit.name(e)) + '</b>' +
    '<span class="mute">: </span><span>' + Kit.message(e, '1.25em') + '</span></div>';
  return d;
}

function scheduleHide(e, el) {
  var life = +Kit.fields().lifetime || 0;
  if (life <= 0) return;
  var key = String(e.native_id || e.id);
  clearTimeout(timers[key]);
  timers[key] = setTimeout(function () {
    el.classList.add('gone');
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
      buffer = buffer.filter(function (x) { return String(x.native_id || x.id) !== key; });
    }, 360);
  }, life * 1000);
}

function renderAll() {
  var f = Kit.fields();
  var max = Math.max(1, +f.maxMessages || 7);
  var visible = buffer.filter(function (e) { return shown(e, f); }).slice(-max);
  list.innerHTML = '';
  visible.forEach(function (e) { list.appendChild(buildRow(e, f, false)); });
}

function addLive(e) {
  var f = Kit.fields();
  if (!shown(e, f)) return;
  buffer.push(e);
  if (buffer.length > 40) buffer.shift();
  var el = buildRow(e, f, true);
  list.appendChild(el);
  var max = Math.max(1, +f.maxMessages || 7);
  while (list.children.length > max) list.removeChild(list.firstChild);
  scheduleHide(e, el);
}

function removeBy(e) {
  var k = e.kind || {};
  buffer = buffer.filter(function (x) {
    return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
  });
  Array.prototype.slice.call(list.children).forEach(function (d) {
    if ((k.native_id && d.dataset.id === String(k.native_id)) || (k.user_id && d.dataset.user === String(k.user_id))) {
      d.remove();
    }
  });
}

lightair.on('load', function (api) {
  buffer = [];
  if (!(+Kit.fields().lifetime > 0)) {
    (api.recents || []).forEach(function (e) {
      if (Kit.kind(e) === 'deletion') removeBy(e);
      else if (Kit.kind(e) === 'message' && e.user) buffer.push(e);
    });
  }
  renderAll();
});

lightair.on('event', function (e) {
  if (Kit.kind(e) === 'deletion') removeBy(e);
  else addLive(e);
});

Kit.onFields(renderAll);
