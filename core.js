(function (root) {
  const MINUTE = 60000, DAY = 86400000;
  const INTERVALS = [10 * MINUTE, DAY, 3 * DAY, 7 * DAY, 14 * DAY, 30 * DAY, 60 * DAY];
  // Begriff → Bedeutung keeps its original key, so existing progress stays attached.
  // Bedeutung → Begriff is its own card with its own key and schedule.
  function key(card) { return card.reverse ? JSON.stringify([card.term, card.answer, 'umgekehrt']) : JSON.stringify([card.term, card.answer]); }
  function baseKey(card) { return JSON.stringify([card.term, card.answer]); }
  function reversed(card) { return { ...card, reverse: true }; }
  // Every card in both directions (for stats and restoring a round).
  function bothDirections(cards) { return [...cards, ...cards.map(reversed)]; }
  // The reverse direction joins the rotation once the term has been known at least once.
  function learnable(cards, history) {
    return [...cards, ...cards.filter(c => history[key(c)]?.correct > 0).map(reversed)];
  }
  // On the reverse side the definition must not give the term away: words sharing its stem become "…".
  const GENERIC = /^(effekt|regel|gesetz|system|schema|prinzip|qualen)$/i;
  function maskTerm(text, term) {
    const letters = /[A-Za-zÄÖÜäöüßÀ-ÿ]+/g;
    const stems = (term.match(letters) || []).filter(w => w.length >= 5 && !GENERIC.test(w)).map(w => w.toLocaleLowerCase('de').slice(0, Math.max(5, w.length - 2)));
    if (!stems.length) return text;
    return text.replace(/[A-Za-zÄÖÜäöüßÀ-ÿ]+(?:-[A-Za-zÄÖÜäöüßÀ-ÿ]+)*/g, word => stems.some(stem => word.toLocaleLowerCase('de').includes(stem)) ? '…' : word);
  }
  function dayKey(time) {
    const date = new Date(time);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
  function recentDays(now) {
    const date = new Date(now), days = [];
    for (let i = 0; i < 7; i++) { days.push(dayKey(date.getTime())); date.setDate(date.getDate() - 1); }
    return days;
  }
  function integer(value, fallback = 0) { return Number.isSafeInteger(value) && value >= 0 ? value : fallback; }
  function normalize(record) {
    if (!record || !Number.isSafeInteger(record.attempts) || !Number.isSafeInteger(record.correct) || record.attempts < 1 || record.correct < 0 || record.correct > record.attempts || typeof record.last !== 'boolean') return null;
    const pointsByDay = {};
    for (const [day, points] of Object.entries(record.pointsByDay || {})) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isSafeInteger(points) && points >= 0 && points <= 15) pointsByDay[day] = points;
    }
    return { attempts: record.attempts, correct: record.correct, last: record.last,
      stage: Math.min(INTERVALS.length, integer(record.stage, record.last ? 1 : 0)),
      due: integer(record.due), lastSeen: integer(record.lastSeen), lastSequence: integer(record.lastSequence),
      xp: integer(record.xp, record.correct > 0 ? 10 : 0), pointsByDay };
  }
  function isDue(record, now, sequence) {
    if (!record) return false;
    // Leave at least three intervening answers before relearning a missed card.
    if (record.stage === 0) return now >= record.due || sequence - record.lastSequence >= 3;
    return now >= record.due;
  }
  function review(previous, success, now, sequence) {
    const prev = normalize(previous);
    const record = prev || { attempts: 0, correct: 0, stage: 0, due: 0, lastSeen: 0, lastSequence: 0, xp: 0, pointsByDay: {} };
    // sequence is the number of completed answers including this one.
    const eligible = !prev || isDue(prev, now, sequence - 1);
    const stage = success ? (eligible ? Math.min(record.stage + 1, INTERVALS.length) : record.stage) : 0;
    const due = !success ? now + 3 * MINUTE : eligible ? now + INTERVALS[stage - 1] : record.due;
    const day = dayKey(now), pointsByDay = {};
    for (const recent of recentDays(now)) if (record.pointsByDay[recent]) pointsByDay[recent] = record.pointsByDay[recent];
    const reward = success && eligible ? (record.correct === 0 ? 10 : 5) : 0;
    const points = Math.min(reward, 15 - (pointsByDay[day] || 0));
    if (points) pointsByDay[day] = (pointsByDay[day] || 0) + points;
    return { points, eligible, record: { attempts: record.attempts + 1, correct: record.correct + Number(success), last: success,
      stage, due, lastSeen: now, lastSequence: sequence, xp: record.xp + points, pointsByDay } };
  }
  function shuffle(list, random) {
    const result = [...list];
    for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [result[i], result[j]] = [result[j], result[i]]; }
    return result;
  }
  function planRound(cards, history, now, sequence, random = Math.random) {
    const pool = shuffle(cards, random), due = [], fresh = [], refresh = [], cooling = [];
    for (const card of pool) {
      const r = history[key(card)];
      if (!r) fresh.push(card);
      else if (isDue(r, now, sequence)) due.push(card);
      else if (r.last && r.stage > 0) refresh.push(card);
      else cooling.push(card);
    }
    due.sort((a, b) => history[key(a)].due - history[key(b)].due);
    refresh.sort((a, b) => history[key(a)].lastSeen - history[key(b)].lastSeen);
    cooling.sort((a, b) => history[key(a)].due - history[key(b)].due);
    const round = [], terms = new Set(); let refreshCount = 0;
    // Due cards have priority. At most four early refreshers keep known material in the mix.
    while (round.length < 20) {
      const refreshSlot = (round.length + 1) % 5 === 0;
      let next;
      if (refreshSlot && refresh.length && refreshCount < 4 && !due.length) { next = refresh.shift(); refreshCount++; }
      else next = due.shift() || fresh.shift();
      if (!next && refresh.length && refreshCount < 4) { next = refresh.shift(); refreshCount++; }
      if (!next) break;
      // Never both directions of one term in a round: one would give the other away.
      if (terms.has(baseKey(next))) continue;
      terms.add(baseKey(next)); round.push(next);
    }
    // Tiny custom/retry sets remain usable; premature practice never advances the schedule or awards XP.
    if (!round.length && cooling.length) round.push(cooling[0]);
    return round;
  }
  function scheduleRetry(queue, nextIndex, card) {
    const result = [...queue];
    if (nextIndex + 3 >= result.length) return result;
    const remainingIndex = result.findIndex((c, i) => i >= nextIndex && key(c) === key(card));
    if (remainingIndex >= nextIndex + 3) return result;
    if (remainingIndex >= nextIndex) result.splice(remainingIndex, 1);
    result.splice(nextIndex + 3, 0, card);
    if (result.length > queue.length) result.pop();
    return result;
  }
  function pendingMisses(misses, history) {
    return [...new Map(misses.filter(c => history[key(c)]?.last === false).map(c => [key(c), c])).values()];
  }
  function stats(cards, history, now = Date.now(), sequence = 0) {
    const records = cards.map(c => history[key(c)]).filter(Boolean), days = recentDays(now);
    const attempts = records.reduce((sum, r) => sum + r.attempts, 0);
    const correct = records.reduce((sum, r) => sum + r.correct, 0);
    return { mastered: records.filter(r => r.last === true).length,
      stable: records.filter(r => r.last && r.stage >= 3).length,
      due: records.filter(r => isDue(r, now, sequence)).length,
      xp: records.reduce((sum, r) => sum + r.xp, 0),
      weekXp: records.reduce((sum, r) => sum + days.reduce((n, day) => n + (r.pointsByDay[day] || 0), 0), 0),
      attempts, correct, rate: attempts ? Math.round(correct / attempts * 100) : null };
  }
  // A record with more answers is further along; on a tie the more recently seen one wins.
  function ahead(record, other) {
    return !other || record.attempts > other.attempts || (record.attempts === other.attempts && record.lastSeen > other.lastSeen);
  }
  // Combines saved states from several devices card by card; group and round come from the latest save.
  function merge(...candidates) {
    const states = candidates.filter(s => s && typeof s === 'object' && !Array.isArray(s));
    if (!states.length) return null;
    const history = {};
    for (const state of states) {
      for (const [id, raw] of Object.entries(state.history && typeof state.history === 'object' ? state.history : {})) {
        const record = normalize(raw);
        if (record && ahead(record, history[id])) history[id] = record;
      }
    }
    const latest = states.reduce((a, b) => integer(b.updatedAt) > integer(a.updatedAt) ? b : a);
    return { ...latest, history, updatedAt: Math.max(...states.map(s => integer(s.updatedAt))) };
  }
  const api = { key, baseKey, reversed, bothDirections, learnable, maskTerm, stats, normalize, review, planRound, scheduleRetry, pendingMisses, isDue, ahead, merge, INTERVALS, dayKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cards = api;
})(typeof globalThis === 'undefined' ? this : globalThis);
