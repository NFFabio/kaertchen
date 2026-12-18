'use strict';
const $ = id => document.getElementById(id);
const STORAGE = 'kaertchen-words-v2';
// Requested reset: discard the previous learning record; new progress remains saved.
try { localStorage.removeItem('kaertchen-words-v1'); } catch {}
const cards = window.DECK;
// Every term is learned in both directions: Begriff → Bedeutung and Bedeutung → Begriff.
const allCards = Cards.bothDirections(cards);
let saved;
try { saved = JSON.parse(localStorage.getItem(STORAGE)); } catch { saved = null; }
let history = {};
for (const [id, record] of Object.entries(saved?.history || {})) {
  const normalized = Cards.normalize(record);
  if (normalized) history[id] = normalized;
}
let sequence = Object.values(history).reduce((sum, record) => sum + record.attempts, 0);
let roundPoints = 0, toastTimer;
function toast(message) {
  clearTimeout(toastTimer); $('toast').textContent = message; $('toast').classList.add('show');
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2400);
}
function modalOpen() { return $('library').open || $('score-dialog').open || $('profile-dialog').open || $('legal-dialog').open; }
// A long answer can push the sentence out of view; the card then fades out at the bottom until scrolled.
function markOverflow() {
  const content = $('card-content');
  $('card').classList.toggle('more', revealed && content.scrollHeight - content.scrollTop - content.clientHeight > 8);
}
// Example sentences mark the learned word with *asterisks*; it is shown highlighted.
function sentence(element, text) {
  element.replaceChildren();
  text.split(/\*([^*]+)\*/).forEach((part, i) => {
    if (i % 2) { const word = document.createElement('strong'); word.textContent = part; element.append(word); }
    else if (part) element.append(part);
  });
}

let group = ['all', 'F. 1', 'F. 2', 'F. 3', 'F. 4', 'F. 5'].includes(saved?.group) ? saved.group : 'all';
$('group').value = group;
let queue = [], index = 0, revealed = false, busy = false, hits = 0, misses = [];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
function persist() {
  try {
    localStorage.setItem(STORAGE, JSON.stringify({ history, group, session: { keys: queue.map(Cards.key), index, hits, roundPoints, misses: misses.map(Cards.key) } }));
  } catch { $('save-note').textContent = 'Speichern ist hier nicht möglich. Dein Stand gilt nur, solange die App offen bleibt.'; }
}
function updateStats() {
  const s = Cards.stats(allCards, history, Date.now(), sequence);
  $('xp-total').textContent = s.xp.toLocaleString('de-AT');
  $('score-button').setAttribute('aria-label', `${s.xp} Punkte – Lernstand vergleichen`);
  $('due-count').textContent = s.due;
  $('mastered').textContent = s.mastered;
  $('total').textContent = '/ ' + allCards.length; $('open-count').textContent = allCards.length - s.mastered;
  $('rate').textContent = s.rate === null ? '–' : s.rate + ' %'; $('attempts').textContent = s.attempts;
  $('mastery-fill').style.width = (s.mastered / allCards.length * 100) + '%';
}
function render() {
  revealed = false; busy = false; $('group').disabled = false;
  const done = index >= queue.length;
  $('card').hidden = done; $('complete').hidden = !done; $('actions').hidden = done; $('keyboard-hint').hidden = done;
  const percent = queue.length ? index / queue.length * 100 : 0;
  $('round-fill').style.width = percent + '%'; $('round-progress').setAttribute('aria-valuenow', String(Math.round(percent)));
  $('round-label').textContent = done ? 'Runde abgeschlossen' : `Karte ${index + 1} von ${queue.length}`;
  if (done) {
    const pending = Cards.pendingMisses(misses, history);
    $('result-text').textContent = `${greeting()}${hits} von ${queue.length} gewusst · +${roundPoints} Punkte. ${pending.length ? `${pending.length} ${pending.length === 1 ? 'Begriff braucht' : 'Begriffe brauchen'} noch Übung.` : 'Eine kurze Pause hilft beim Behalten.'}`;
    $('retry').hidden = !pending.length;
    $('complete').className = 'flashcard complete enter';
    (pending.length ? $('retry') : $('again')).focus({ preventScroll: true });
    return;
  }
  $('card-content').scrollTop = 0;
  const card = queue[index];
  $('card').className = 'flashcard enter';
  // Reverse cards show the definition (with the term hidden) and ask for the term.
  $('term').textContent = card.reverse ? Cards.maskTerm(card.answer, card.term) : card.term;
  $('term').classList.toggle('prompt', !!card.reverse);
  $('card-hint').textContent = card.reverse ? 'Welcher Begriff ist gemeint?' : 'Überleg kurz, was er bedeutet – dann aufdecken.';
  $('answer').textContent = ''; $('answer').hidden = true; $('example').hidden = true; $('card-hint').hidden = false;
  $('face-label').textContent = (card.reverse ? 'Bedeutung → Begriff · ' : 'Begriff → Bedeutung · ') + card.group;
  const record = history[Cards.key(queue[index])];
  $('side-label').textContent = !record ? 'Neu' : Cards.isDue(record, Date.now(), sequence) ? 'Wiederholung' : 'Auffrischen';
  $('reveal').hidden = false; $('rating').hidden = true;
}
function start(list) { queue = [...list]; index = 0; hits = 0; misses = []; roundPoints = 0; render(); updateStats(); persist(); }
function newRound() {
  const pool = Cards.learnable(cards, history).filter(c => group === 'all' || c.group === group);
  start(Cards.planRound(pool, history, Date.now(), sequence));
}
function reveal() {
  if (revealed || busy || index >= queue.length || modalOpen()) return;
  revealed = true; $('card-content').scrollTop = 0;
  $('term').textContent = queue[index].term; $('term').classList.toggle('prompt', false);
  $('answer').textContent = queue[index].answer; $('answer').hidden = false; $('card-hint').hidden = true;
  $('answer').classList.toggle('long', queue[index].answer.length > 420);
  const example = queue[index].example;
  if (example) sentence($('example-text'), example);
  $('example').hidden = !example;
  $('face-label').textContent = 'Lösung · ' + queue[index].group;
  $('card').className = 'flashcard revealed turn'; $('reveal').hidden = true; $('rating').hidden = false;
  $('success').focus({ preventScroll: true });
  markOverflow();
}
function rate(success) {
  if (!revealed || busy || index >= queue.length || modalOpen()) return;
  busy = true; $('group').disabled = true;
  const card = queue[index], id = Cards.key(card);
  sequence++;
  const result = Cards.review(history[id], success, Date.now(), sequence);
  history[id] = result.record;
  roundPoints += result.points;
  if (success) hits++; else misses.push(card);
  index++;
  if (!success) queue = Cards.scheduleRetry(queue, index, card);
  persist(); updateStats();
  if (result.points) toast(`+${result.points} Punkte`);
  else if (!success) toast('Kommt gleich nochmal dran.');
  else toast('Aufgefrischt – Punkte gibt es zur nächsten fälligen Wiederholung.');
  $('card').className = 'flashcard revealed ' + (success ? 'leave-right' : 'leave-left');
  setTimeout(() => { render(); if (index < queue.length) $('reveal').focus({ preventScroll: true }); }, reduceMotion ? 0 : 220);
}
function renderLibrary() {
  const term = $('search').value.toLocaleLowerCase('de').trim();
  const results = cards.filter(c => c.term.toLocaleLowerCase('de').includes(term));
  $('library-summary').textContent = `${results.length} von ${cards.length} Begriffen · ✓ = Bedeutung gewusst · ✓✓ = in beide Richtungen`;
  const fragment = document.createDocumentFragment();
  for (const card of results) {
    const row = document.createElement('details'); row.className = 'word-row';
    const heading = document.createElement('summary'); heading.textContent = card.term;
    const known = [card, Cards.reversed(card)].filter(c => history[Cards.key(c)]?.last === true).length;
    const tag = document.createElement('small'); tag.textContent = card.group + (known ? ' · ' + '✓'.repeat(known) : '');
    heading.append(tag); const answer = document.createElement('p'); answer.textContent = card.answer;
    row.append(heading, answer);
    if (card.example) { const example = document.createElement('p'); example.className = 'word-example'; sentence(example, card.example); row.append(example); }
    fragment.append(row);
  }
  $('word-list').replaceChildren(fragment);
}
$('reveal').addEventListener('click', reveal);
$('card-content').addEventListener('scroll', markOverflow); window.addEventListener?.('resize', markOverflow);
$('success').addEventListener('click', () => rate(true)); $('miss').addEventListener('click', () => rate(false));
$('again').addEventListener('click', () => { newRound(); $('reveal').focus({ preventScroll: true }); });
$('retry').addEventListener('click', () => { start(Cards.pendingMisses(misses, history)); $('reveal').focus({ preventScroll: true }); });
$('group').addEventListener('change', () => { group = $('group').value; newRound(); });
$('manage').addEventListener('click', () => { if (busy) return; $('search').value = ''; renderLibrary(); $('library').showModal(); });
$('search').addEventListener('input', renderLibrary);
$('legal-button').addEventListener('click', () => { if (!busy) $('legal-dialog').showModal(); });
$('score-button').addEventListener('click', () => {
  if (busy) return;
  const s = Cards.stats(allCards, history, Date.now(), sequence);
  $('score-total').textContent = s.xp.toLocaleString('de-AT');
  $('score-week').textContent = s.weekXp.toLocaleString('de-AT');
  $('score-stable').textContent = `${s.stable} / ${allCards.length}`;
  $('share-score').value = `${profileName ? profileName + ' · ' : ''}Kärtchen · ${cards.length} Begriffe\n${s.weekXp} Punkte in den letzten 7 Tagen\n${s.xp} Punkte insgesamt\n${s.mastered} von ${allCards.length} Karten gewusst (beide Richtungen) · ${s.stable} gefestigt\nTrefferquote: ${s.rate === null ? '–' : s.rate + ' %'}\nStand: ${new Date().toLocaleDateString('de-AT')}`;
  $('copy-feedback').textContent = '';
  $('score-dialog').showModal();
});
$('copy-score').addEventListener('click', async () => {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText($('share-score').value);
    $('copy-feedback').textContent = 'Kopiert.';
  } catch {
    $('share-score').focus(); $('share-score').select();
    $('copy-feedback').textContent = 'Text markiert. Mit ⌘C (Mac) oder Strg+C kopieren.';
  }
});
document.addEventListener('keydown', event => {
  if (modalOpen() || event.repeat || event.altKey || event.ctrlKey || event.metaKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
  if (event.code === 'Space' && index < queue.length) { event.preventDefault(); reveal(); }
  if (event.code === 'ArrowLeft') { event.preventDefault(); rate(false); }
  if (event.code === 'ArrowRight') { event.preventDefault(); rate(true); }
});
// Optional name: only set when the learner asks for it, kept on this device only.
const PROFILE = 'kaertchen-profile';
let profileName = '';
try { profileName = cleanName(JSON.parse(localStorage.getItem(PROFILE))?.name); } catch {}
function cleanName(value) { return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 30) : ''; }
function greeting() { return profileName ? `Gut gemacht, ${profileName}! ` : ''; }
function showProfile() {
  $('profile-label').textContent = profileName || 'Name';
  $('profile-button').classList.toggle('named', !!profileName);
  $('profile-button').setAttribute('aria-label', profileName ? `${profileName} – Name und Sicherung` : 'Name festlegen und Fortschritt sichern');
  $('name-remove').hidden = !profileName;
  $('name-save').textContent = profileName ? 'Ändern' : 'Speichern';
}
function setName(name) {
  profileName = cleanName(name);
  try { profileName ? localStorage.setItem(PROFILE, JSON.stringify({ name: profileName })) : localStorage.removeItem(PROFILE); } catch {}
  showProfile();
}
$('profile-button').addEventListener('click', () => {
  if (busy) return;
  $('name-input').value = profileName; $('profile-feedback').textContent = '';
  $('profile-dialog').showModal();
});
$('name-form').addEventListener('submit', event => {
  event.preventDefault();
  const name = cleanName($('name-input').value);
  if (!name) { $('profile-feedback').textContent = 'Bitte gib einen Namen ein – oder lass es einfach weg.'; return; }
  setName(name); $('name-input').value = profileName;
  $('profile-feedback').textContent = `Hallo, ${profileName}!`;
});
$('name-remove').addEventListener('click', () => {
  setName(''); $('name-input').value = '';
  $('profile-feedback').textContent = 'Name entfernt. Dein Fortschritt bleibt erhalten.';
});
$('export-progress').addEventListener('click', () => {
  const backup = { app: 'kaertchen', version: 1, name: profileName || undefined, savedAt: new Date().toISOString(), history, group };
  const file = (profileName || 'fortschritt').toLocaleLowerCase('de').replace(/[^a-z0-9äöüß]+/g, '-').replace(/^-|-$/g, '') || 'fortschritt';
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
  link.download = `kaertchen-${file}-${Cards.dayKey(Date.now())}.json`;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  $('profile-feedback').textContent = 'Gesichert. Die Datei liegt in deinen Downloads.';
});
// Loading a backup merges card by card: whichever side has more answers wins, nothing gets lost.
function importBackup(text) {
  let backup;
  try { backup = JSON.parse(text); } catch { return 'Das ist keine Kärtchen-Sicherung.'; }
  if (!backup || backup.app !== 'kaertchen' || !backup.history || typeof backup.history !== 'object') return 'Das ist keine Kärtchen-Sicherung.';
  const known = new Set(allCards.map(Cards.key));
  const incoming = Object.fromEntries(Object.entries(backup.history).filter(([id]) => known.has(id)));
  const before = Object.keys(history).length;
  history = Cards.merge({ history }, { history: incoming }).history;
  sequence = Math.max(sequence, Object.values(history).reduce((sum, record) => sum + record.attempts, 0));
  if (!profileName && cleanName(backup.name)) setName(backup.name);
  persist(); updateStats();
  const added = Object.keys(history).length - before;
  return `Geladen: ${Object.keys(incoming).length} Begriffe aus der Sicherung${added ? `, ${added} davon neu hier` : ''}.`;
}
$('import-progress').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  $('profile-feedback').textContent = importBackup(await file.text());
  event.target.value = '';
});
showProfile();

function restore() {
  const session = saved?.session;
  const byKey = new Map(allCards.map(c => [Cards.key(c), c]));
  if (session && Array.isArray(session.keys) && session.keys.length && session.keys.every(k => byKey.has(k)) && Number.isInteger(session.index) && session.index >= 0 && session.index <= session.keys.length && Number.isInteger(session.hits) && session.hits >= 0 && session.hits <= session.index && Array.isArray(session.misses) && session.misses.length + session.hits === session.index && session.misses.every(k => byKey.has(k))) {
    queue = session.keys.map(k => byKey.get(k)); index = session.index; hits = session.hits; misses = session.misses.map(k => byKey.get(k)); roundPoints = Number.isSafeInteger(session.roundPoints) && session.roundPoints >= 0 ? session.roundPoints : 0; render(); updateStats(); persist();
  } else newRound();
}
restore();
