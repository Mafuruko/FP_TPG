const folder = './assets/soundeffects/';
const maxEffects = 12;
const ambienceFade = 0.38;
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));

export function positionalSound(position, listener) {
  if (!position || !listener) return { gain: 1, pan: 0 };
  const { x, y, zoom, width, height } = listener;
  const horizontal = (position.x * zoom + x - width / 2) / Math.max(1, width * 0.72);
  const vertical = (position.y * zoom + y - height / 2) / Math.max(1, height * 0.78);
  const distance = Math.hypot(horizontal, vertical);
  const edge = clamp(1 - distance);
  return { gain: edge * edge * (3 - 2 * edge), pan: clamp(horizontal * 1.25, -0.85, 0.85) };
}

export function createSoundEffects(settings, {
  createContext = () => {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    return Context ? new Context() : null;
  },
  fetchClip = url => fetch(url),
  random = Math.random,
} = {}) {
  const clips = new Map();
  const lastVariants = new Map();
  const loops = new Map();
  const active = new Set();
  const cooldowns = new Map();
  const epochs = { world: 0, voice: 0 };
  let context, buses, listener, waking, silent = false, primed = false;

  function refreshVolume() {
    if (!context || !buses) return;
    const at = context.currentTime;
    const master = silent ? 0 : settings.master / 100;
    const fx = master * settings.sfx / 100;
    buses.ui.gain.setTargetAtTime(fx, at, 0.045);
    buses.world.gain.setTargetAtTime(fx * 0.98, at, 0.045);
    buses.ambient.gain.setTargetAtTime(fx * 0.94, at, 0.12);
    buses.voice.gain.setTargetAtTime(settings.voiceMute ? 0 : master * settings.voice / 100, at, 0.045);
  }

  function load(name) {
    if (!clips.has(name)) {
      const pending = fetchClip(folder + name + '.wav')
        .then(response => {
          if (!response.ok) throw Error('Audio unavailable');
          return response.arrayBuffer();
        })
        .then(bytes => context.decodeAudioData(bytes))
        .catch(() => null);
      clips.set(name, pending);
    }
    return clips.get(name);
  }

  async function unlock() {
    try {
      if (!context) {
        context = createContext();
        if (!context) return;
        buses = Object.fromEntries(['ui', 'world', 'ambient', 'voice'].map(id => {
          const bus = context.createGain();
          bus.gain.value = 0;
          bus.connect(context.destination);
          return [id, bus];
        }));
        refreshVolume();
      }
      if (context.state !== 'running') {
        waking ??= context.resume().catch(() => {}).finally(() => { waking = undefined; });
        await waking;
      }
      if (!primed && context.state === 'running') {
        primed = true;
        for (const name of ['ui/button_click_01', 'ui/button_click_02', 'ui/button_click_03', 'ui/panel_open',
          'auron/syllable_ah', 'auron/syllable_eh', 'auron/syllable_ee', 'auron/syllable_oh', 'auron/syllable_oo', 'auron/syllable_mm']) load(name);
      }
    } catch { /* Audio is optional on browsers without Web Audio support. */ }
  }

  function pickVariant(name, count) {
    if (count <= 1) return name;
    const last = lastVariants.get(name);
    let index = Math.floor(random() * (last === undefined ? count : count - 1));
    if (last !== undefined && index >= last) index++;
    lastVariants.set(name, index);
    return name + '_' + String(index + 1).padStart(2, '0');
  }

  function enabled(bus) {
    return !silent && settings.master > 0
      && (bus === 'voice' ? !settings.voiceMute && settings.voice > 0 : settings.sfx > 0);
  }

  async function play(name, { bus = 'world', position, gain = 0.65, rate = 1, variants = 1, cooldown = 0 } = {}) {
    if (!context || silent || !enabled(bus)) return false;
    if (context.state !== 'running' && waking) await waking;
    if (context.state !== 'running') return false;
    const spatial = positionalSound(position, listener);
    if (spatial.gain * gain < 0.027) return false;
    const at = context.currentTime;
    if (cooldown && at < (cooldowns.get(name) ?? -Infinity)) return false;
    if (cooldown) cooldowns.set(name, at + cooldown);
    const epoch = epochs[bus];
    const buffer = await load(pickVariant(name, variants));
    if (!buffer || !enabled(bus) || epoch !== epochs[bus] || context.state !== 'running'
      || context.currentTime - at > (bus === 'world' ? 0.35 : 0.50)) return false;
    if (active.size >= maxEffects) {
      const quietest = [...active].filter(clip => clip.bus === 'world').sort((a, b) => a.level - b.level)[0];
      if (!quietest || bus === 'world' && quietest.level >= spatial.gain * gain) return false;
      active.delete(quietest);
      quietest.source.stop();
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const volume = context.createGain();
    volume.gain.value = clamp(spatial.gain * gain);
    source.connect(volume);
    const pan = position && context.createStereoPanner?.();
    if (pan) {
      pan.pan.value = spatial.pan;
      volume.connect(pan);
      pan.connect(buses[bus]);
    } else volume.connect(buses[bus]);
    const clip = { source, bus, level: volume.gain.value };
    active.add(clip);
    source.onended = () => {
      active.delete(clip);
      source.disconnect();
      volume.disconnect();
      pan?.disconnect();
    };
    source.start();
    return true;
  }

  function stop(bus) {
    if (Object.hasOwn(epochs, bus)) epochs[bus]++;
    for (const clip of active) {
      if (clip.bus !== bus) continue;
      active.delete(clip);
      clip.source.stop();
    }
  }

  function setAmbience(levels) {
    if (context?.state !== 'running' || !buses) return;
    for (const name of new Set([...loops.keys(), ...Object.keys(levels)])) {
      const level = enabled('ambient') ? clamp(levels[name] || 0) : 0;
      let loop = loops.get(name);
      if (!loop && level < 0.008) continue;
      if (!loop) {
        loop = { target: 0 };
        loops.set(name, loop);
        load(name).then(buffer => {
          if (!buffer || loops.get(name) !== loop || !loop.target || !enabled('ambient')) {
            if (loops.get(name) === loop) loops.delete(name);
            return;
          }
          const source = context.createBufferSource();
          const volume = context.createGain();
          source.buffer = buffer;
          source.loop = true;
          volume.gain.value = 0;
          source.connect(volume);
          volume.connect(buses.ambient);
          volume.gain.setTargetAtTime(loop.target, context.currentTime, ambienceFade);
          source.onended = () => { source.disconnect(); volume.disconnect(); };
          loop.source = source;
          loop.volume = volume;
          source.start(0, context.currentTime % buffer.duration);
        });
      }
      if (Math.abs(loop.target - level) > 0.004 || level === 0 && loop.target !== 0) {
        loop.target = level;
        loop.volume?.gain.setTargetAtTime(level, context.currentTime, ambienceFade);
        loop.silentAt = level === 0 ? context.currentTime : undefined;
      }
      if (level === 0 && context.currentTime - loop.silentAt > 2) {
        loops.delete(name);
        loop.source?.stop();
      }
    }
  }

  return {
    unlock, play, stop, refreshVolume, setAmbience,
    get enabled() { return context?.state === 'running' && !silent; },
    get time() { return context?.currentTime ?? 0; },
    setListener(value) { listener = value; },
    setHidden(hidden) {
      silent = hidden;
      if (hidden) {
        stop('world');
        stop('voice');
        setAmbience({});
      }
      refreshVolume();
    },
  };
}
