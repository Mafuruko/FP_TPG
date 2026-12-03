import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { islandAmbience } from '../src/island-soundscape.js';
import { createSoundEffects, positionalSound } from '../src/sound-effects.js';

function setup() {
  const start = [], stop = [], requests = [];
  const param = () => ({ setTargetAtTime(value) { this.target = value; } });
  const node = () => ({ connect() {}, disconnect() {} });
  const context = {
    state: 'running', currentTime: 0,
    createGain: () => ({ ...node(), gain: param() }),
    createBufferSource: () => ({ ...node(), playbackRate: {},
      start() { start.push(this); }, stop() { stop.push(this); this.onended?.(); } }),
    decodeAudioData: async bytes => ({ duration: 3, name: bytes }),
  };
  const settings = { master: 100, sfx: 50, voice: 40 };
  const mixer = createSoundEffects(settings, { createContext: () => context, random: () => 0,
    fetchClip: async name => { requests.push(name); return { ok: true, arrayBuffer: async () => name }; } });
  return { mixer, settings, context, start, stop, requests };
}

test('world cues pan toward their origin, stay quiet offscreen, and rotate cached samples', async () => {
  const { mixer, start, requests } = setup();
  await mixer.unlock();
  const listener = { x: 0, y: 0, width: 200, height: 100, zoom: 1 };
  mixer.setListener(listener);
  assert.equal(positionalSound({ x: 100, y: 50 }, listener).gain, 1);
  assert.ok(positionalSound({ x: 40, y: 50 }, listener).pan < 0);
  assert.ok(positionalSound({ x: 160, y: 50 }, listener).pan > 0);
  assert.equal(await mixer.play('jobs/chop_wood', { position: { x: 800, y: 50 }, variants: 5 }), false);
  for (let index = 0; index < 3; index++) assert.equal(await mixer.play('jobs/chop_wood', { variants: 5 }), true);
  assert.deepEqual(start.map(source => source.buffer.name.match(/_(\d+)\.wav$/)[1]), ['01', '02', '01']);
  assert.equal(requests.filter(name => name.includes('chop_wood')).length, 2);
});

test('ambience fades before releasing its loop, and stopping speech drops a pending syllable', async () => {
  const { mixer, context, start, stop, settings } = setup();
  await mixer.unlock();
  mixer.setAmbience({ 'ambience/ocean_surf_loop': 0.5 });
  await setImmediate();
  assert.equal(start[0].loop, true);
  mixer.setAmbience({});
  assert.equal(stop.length, 0);
  context.currentTime = 2.1;
  mixer.setAmbience({});
  assert.equal(stop[0], start[0]);
  settings.sfx = 0;
  assert.equal(await mixer.play('ui/button_click', { bus: 'ui', variants: 3 }), false);
  assert.equal(await mixer.play('auron/syllable_ah', { bus: 'voice' }), true);
  const pending = mixer.play('auron/babble_happy', { bus: 'voice', variants: 2 });
  mixer.stop('voice');
  assert.equal(await pending, false);
  settings.voiceMute = true;
  assert.equal(await mixer.play('auron/syllable_ah', { bus: 'voice' }), false);
});

test('the soundscape follows the camera, rain blend, and time of day', () => {
  const waterBodyGrid = [['ocean_001']];
  const state = { time: { minutes: 720, seconds: 0 }, weather: 'clear', worldFlags: {} };
  const world = { map: { meta: { tileSize: 16 }, waterBodyGrid, objects: [] }, state };
  const coast = { x: 0, y: 0, width: 16, height: 16, zoom: 1 };
  const inland = { ...coast, x: -500 };
  const near = islandAmbience(world, coast, 'playing', false);
  const far = islandAmbience(world, inland, 'playing', false);
  assert.ok(near['ambience/ocean_surf_loop'] > far['ambience/ocean_surf_loop']);
  assert.ok(near['ambience/island_day_loop'] > near['ambience/island_night_loop']);
  state.time.minutes = 0;
  state.time.seconds = 5;
  state.weather = { current: 'heavy_rain', from: { cloud: 0, rain: 0, wind: 0 }, startedAt: 0, duration: 10 };
  const dusk = islandAmbience(world, coast, 'playing', false);
  assert.ok(dusk['ambience/light_rain_loop'] > dusk['ambience/heavy_rain_loop']);
  assert.ok(dusk['ambience/island_night_loop'] > dusk['ambience/island_day_loop']);
  state.time.seconds = 10;
  const downpour = islandAmbience(world, coast, 'playing', true);
  assert.ok(downpour['ambience/heavy_rain_loop'] > dusk['ambience/heavy_rain_loop']);
  assert.ok(downpour['ambience/ocean_surf_loop'] < near['ambience/ocean_surf_loop']);
});
