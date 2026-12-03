const expressionTuning = {
  happy: [1.14, 0.92], laughing: [1.21, 0.85], proud: [1.04, 1.06],
  surprised: [1.18, 0.89], smug: [1.01, 1.08], thinking: [0.94, 1.18],
  worried: [0.96, 1.14], angry: [0.90, 0.88], sad: [0.86, 1.27],
  sleepy: [0.80, 1.34], mysterious: [0.90, 1.19], neutral: [1, 1],
};

export function createDialogueVoice(mixer, settings) {
  let next = 0;
  let busyUntil = 0;

  function enabled() {
    return mixer.enabled && !settings.voiceMute && settings.voice > 0 && settings.master > 0;
  }

  function syllable(letter, expression, index, speed) {
    if (!enabled() || !/\p{L}/u.test(letter) || mixer.time < next) return;
    const [pitch, pace] = expressionTuning[expression] || expressionTuning.neutral;
    const normalized = letter.normalize('NFD')[0].toLowerCase();
    const vowel = ({ a: 'ah', e: 'eh', i: 'ee', o: 'oh', u: 'oo', m: 'mm', n: 'mm' })[normalized]
      || ['eh', 'oo', 'ah', 'mm', 'oh', 'ee'][index % 6];
    next = mixer.time + Math.max(0.112, pace * 5.4 / speed);
    busyUntil = mixer.time + 0.31;
    mixer.play('auron/syllable_' + vowel, {
      bus: 'voice', gain: 1, rate: pitch * (0.94 + index % 7 * 0.021) * (speed >= 70 ? 1.14 : 1),
    });
  }

  function line(expression) {
    if (!enabled()) return;
    busyUntil = mixer.time + 1.22;
    mixer.play('auron/babble_' + (Object.hasOwn(expressionTuning, expression) ? expression : 'neutral'),
      { bus: 'voice', variants: 2, gain: 1 });
  }

  function stop() {
    mixer.stop('voice');
    next = busyUntil = 0;
  }

  return { syllable, line, stop, get speaking() { return enabled() && mixer.time < busyUntil; } };
}
