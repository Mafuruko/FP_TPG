import * as island from '../studio/island.js';
import * as character from '../studio/character.js';
import * as building from '../studio/building.js';
import * as collectible from '../studio/collectible.js';
import * as resource from '../studio/resource.js';
import * as wildlife from '../studio/wildlife.js';
import * as studioUI from '../studio/ui.js';
import * as events from '../studio/events.js';
import { createAssets } from './assets.js';
import { screenToWorld, tileToWorld, worldToScreen, worldToTile } from './geometry.js';
import { foodSourceInfo } from './food-economy.js';
import { clampZoom, createCameraController } from './camera-controls.js';
import { createRenderer, svgUrl } from './render.js';
import { createUI } from './ui.js';
import { createWorld, enableWildlifeDirector, suggestPlacement, updateIslandPreview, updateWorld } from './world.js';
import { cameraWorldRect } from './wildlife-director.js';
import { startGameplay } from './gameplay.js';
import { collectionHutIssue, construction, costLabel, landmarks } from './progression.js';
import { createIslandSaves, loadUnlocks, restoreVillage, saveUnlocks, wipeAllGameData } from './save.js';
import { createDevUnlockInput, DEV_EVENTS_PAGE, runDevAction } from './dev-tools.js';
import { createMainMenu } from './main-menu.js';
import { createIslandDraft, createStartingIsland } from './island-setup.js';
import { loadPreferences, storePreferences } from './preferences.js';
import { lerp, smooth } from './climate.js';
import { buildEventSequence, ensureStoryState, getActiveChapter, STORY_CONFIG } from './story.js';
import { createAuronCheckIns } from './auron-dialogue.js';
import { createStoryDirector } from './story-ui.js';
import { createDialogueVoice } from './dialogue-voice.js';
import { createSoundEffects } from './sound-effects.js';
import { createIslandSoundscape } from './island-soundscape.js';
import { GuardianArt } from './guardian-art.js';

const assets = createAssets({ island, character, building, collectible, resource, wildlife, events, ui: studioUI });
const world = createWorld(assets);
let storage;
try { storage = window.localStorage; } catch { /* Continue without persistence. */ }
const pristine = structuredClone(world.state);
const saves = createIslandSaves(storage, world);
const settings = loadPreferences(storage);
const mixer = createSoundEffects(settings);
const soundscape = createIslandSoundscape(world, mixer);
const voice = createDialogueVoice(mixer, settings);
const auronCheckIns = createAuronCheckIns();
for (const event of ['pointerdown', 'keydown', 'click']) {
  window.addEventListener(event, input => {
    if (input.isTrusted && !mixer.enabled) void mixer.unlock();
  }, { capture: true });
}
let unlocks = loadUnlocks(storage);
const soundNames = {
  button: 'ui/button_click', test: 'ui/notification', 'command-pickup': 'movement/villager_pick_up',
  'command-land': 'movement/villager_land', 'command-send': 'movement/villager_send', 'command-invalid': 'ui/invalid_action',
};
const interfaceSounds = {
  'resume': 'ui/resume', 'save-now': 'ui/save', 'coltab': 'ui/tab_switch', 'ach-tab': 'ui/tab_switch',
  'open': 'ui/panel_open', 'open-guide': 'ui/panel_open', 'open-research-build': 'ui/panel_open',
  'close-panel': 'ui/panel_close', 'back-panel': 'ui/button_back',
};
const sound = (effect = 'button') => mixer.play(soundNames[effect] || effect, {
  bus: 'ui', variants: effect === 'button' ? 3 : 1, gain: 0.75, cooldown: 0.075,
});
world.onSound = (name, position) => {
  if (view.mode === 'playing' && !document.hidden) mixer.play(name, { position, cooldown: 0.18 });
};
document.addEventListener('click', event => {
  if (!event.isTrusted || view.mode !== 'playing') return;
  const control = event.target.closest('button, summary');
  if (!control || control.disabled || control.getAttribute('aria-disabled') === 'true') return;
  const { act, arg, story } = control.dataset;
  if (act === 'speed') sound(Number(arg) === 0 ? 'ui/pause' : 'ui/time_speed');
  else if (story === 'skip') sound('ui/panel_close');
  else sound(interfaceSounds[act] || interfaceSounds[control.id]);
}, { capture: true });
const fullscreenSupported = document.fullscreenEnabled && Boolean(document.documentElement.requestFullscreen);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let gameplay;
let wildlifeDirector;
let activeSlot;
let entry;
let previewingSavedIsland = false;
let scenicTime = 0;
let returnCamera;
const app = document.querySelector('main');
const title = document.getElementById('title-screen');
const loadingStatus = document.getElementById('island-loading');
const gameplayPanel = document.getElementById('panel');
const hud = ['studio-hud', 'hud-windows', 'panel', 'debug-panel', 'story-director'].map(id => document.getElementById(id));
hud.push(document.querySelector('.bottom'));
const storyRoot = document.getElementById('story-director');
const eventNotice = document.getElementById('island-event-notice');
let eventNoticeTime = 0;
const size = world.map.meta.tileSize;
const canvas = document.getElementById('island');
const dropHint = document.getElementById('drop-action');
const dropIcon = dropHint.querySelector('img');
const dropLabel = dropHint.querySelector('span');
const camera = { x: 0, y: 0, zoom: 2 };
const renderCamera = { ...camera };
const cameraController = createCameraController(camera);
const keyboardControls = 'input, select, textarea, [contenteditable], [role="tablist"], [role="listbox"], [role="slider"]';
const devOnEntry = new URLSearchParams(location.search).get('debug') === '1';
const enterDevCode = createDevUnlockInput();
const view = {
  selectedVillager: null, selectedObject: null, debug: false, mode: 'menu', settings,
  overlays: new Set(), placementType: null, placement: null, movingSiteId: null,
  pathMode: false, pathHover: null, drag: null, storyBeacon: null,
};
const renderer = createRenderer(canvas, world, renderCamera, view);
const center = () => ({ x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 });
const villageCenter = tileToWorld(world.map.villagerSpawns[2], size);
let viewportCenter = center();

function syncRenderCamera() {
  if (!settings.integer || view.mode === 'entering') {
    Object.assign(renderCamera, camera);
    return;
  }
  const screen = center();
  const point = screenToWorld(screen, camera);
  const scale = window.devicePixelRatio || 1;
  const zoom = Math.max(1, Math.round(camera.zoom * scale)) / scale;
  renderCamera.x = Math.round((screen.x - point.x * zoom) * scale) / scale;
  renderCamera.y = Math.round((screen.y - point.y * zoom) * scale) / scale;
  renderCamera.zoom = zoom;
}

function centerOn(position) {
  const screen = center();
  camera.x = Math.round(screen.x - position.x * camera.zoom);
  camera.y = Math.round(screen.y - position.y * camera.zoom);
  cameraController.syncFromCamera();
}

window.addEventListener('resize', () => {
  const resized = center();
  if (view.mode === 'playing') {
    camera.x += resized.x - viewportCenter.x;
    camera.y += resized.y - viewportCenter.y;
    cameraController.syncFromCamera();
    syncRenderCamera();
  }
  viewportCenter = resized;
});

function selectedVillager() {
  return world.state.villagers.find(villager => villager.id === view.selectedVillager);
}

function resetCamera() {
  camera.zoom = canvas.clientWidth < 580 ? 1 : 2;
  centerOn(villageCenter);
}

function adjustZoom(direction, point = center()) {
  cameraController.stepButtonZoom(direction, point);
}

function fitCamera() {
  const { pixelWidth, pixelHeight } = world.map.meta;
  const fit = Math.min(canvas.clientWidth / pixelWidth, canvas.clientHeight / pixelHeight);
  camera.zoom = clampZoom(fit);
  centerOn({ x: pixelWidth / 2, y: pixelHeight / 2 });
}

function selectVillager(id) {
  if (id !== view.selectedVillager) {
    view.commandCue = null;
    view.interactionPreview = null;
  }
  view.selectedVillager = id;
  view.selectedObject = null;
  ui.selectVillager(selectedVillager());
}

function isDevUnlocked() {
  return devOnEntry || Boolean(unlocks.devMode || world.state.achievements?.challenge_flawless_century);
}

function panToTarget(position, targetZoom = STORY_CONFIG.defaultSpotlightZoom, label = '', tone = 'gold', options = {}) {
  if (!position) return;
  const duration = options.duration ?? (reducedMotion.matches ? STORY_CONFIG.reducedPanDurationSec : STORY_CONFIG.panDurationSec);
  cameraController.panTo(position, targetZoom, center(), { duration, immediate: options.immediate });
  if (options.cue === 'water') view.storyBeacon = null;
  else if (label !== null) {
    view.storyBeacon = {
      position: { x: position.x, y: position.y },
      label: label || '',
      tone,
      dragFrom: options.dragFrom || null,
      excludeId: options.excludeId || null,
      until: options.persist ? null : performance.now() + 5500,
    };
  }
}

function panToObjective() {
  const { chapter, target } = getActiveChapter(world);
  if (!target?.position) return;
  panToTarget(target.position, target.zoom || STORY_CONFIG.defaultSpotlightZoom, target.label || chapter.shortTitle, 'gold', {
    dragFrom: target.dragFrom || null,
    cue: target.cue,
  });
}

function triggerStory(eventId, payload = {}) {
  const sequence = buildEventSequence(eventId, payload, world);
  if (!sequence) return false;
  sound('test');
  return storyDirector.play(sequence);
}

function showIslandEventNotice({ text, expression = 'neutral' }, id = '') {
  eventNotice.querySelector('img').src = svgUrl(GuardianArt.renderGuardian({ expression }));
  eventNotice.querySelector('p').textContent = text;
  eventNotice.dataset.eventId = id;
  eventNotice.hidden = false;
  eventNoticeTime = 8;
}

function openIslandEncounter(id, villagerId) {
  if (storyDirector.isBlocking()) return;
  const encounter = world.state.islandEvents.encounter;
  if (encounter?.id === id && ['debris', 'surge', 'discovery'].includes(encounter.key) && !villagerId) {
    ui.notify('Send a villager to investigate this shoreline find.');
    return;
  }
  const investigator = world.state.villagers.find(member => member.id === villagerId);
  const meeting = gameplay.islandEvents.inspect(id, investigator);
  if (!meeting) return;
  const choices = meeting.choices.map(([choice, label]) => choice === 'careful' ? { id: choice, label, next: 1 }
    : { id: choice, label, onChoose: () => {
      const result = gameplay.islandEvents.resolve(id, choice, villagerId);
      if (result) {
        if (eventNotice.dataset.eventId === id) eventNotice.hidden = true;
        saveActive();
      }
      return result?.story;
    } });
  const beats = [{ title: meeting.title, text: meeting.body, choices }];
  if (meeting.clue) beats.push({ title: 'A Closer Look', text: meeting.clue, choices: choices.filter(choice => choice.id !== 'careful') });
  storyDirector.play({ id, mode: 'choice', title: meeting.title, beats });
}

function wipeAllAndRestart({ enterFresh = false } = {}) {
  wipeAllGameData(storage);
  Object.assign(settings, loadPreferences(storage));
  unlocks = loadUnlocks(storage);
  ui.syncVolume();
  ui.hudWindows.resetLayout();
  storyDirector.reset();
  clearPointer();
  touchPointers.clear();
  pinchState = null;
  activeSlot = undefined;
  setMode('menu');
  loadPreview();
  ui.syncDevLock();
  scenicTime = 0;
  scenicCamera(0);
  if (enterFresh) menu.show('setup', 1);
}

const ui = createUI(world, view, {
  selectVillager, resetCamera, adjustZoom, fitCamera,
  preferences: settings, fullscreenSupported, applyPreference, openTitle,
  panToTarget, panToObjective, triggerStory, wipeAllData: wipeAllAndRestart, isDevUnlocked,
  save: () => saveActive(),
  lastSave: () => saves.read(activeSlot)?.savedAt,
  focusVillager: () => { if (selectedVillager()) panToTarget(selectedVillager().position, Math.max(camera.zoom, 2.6), selectedVillager().name, 'gold'); },
  openIslandEncounter,
});
document.fonts?.addEventListener('loadingdone', () => ui.hudWindows.clampAll(true));
const storyDirector = createStoryDirector(storyRoot, {
  world, view, icon: assets.ui.GameUI.ic, reducedMotion,
  guardian: GuardianArt, settings, voice,
  panTo: (pos, zoom, opts) => cameraController.panTo(pos, zoom, center(), opts),
  onOpen: () => {
    view.storyActive = true;
    if (storyDirector.isBlocking()) ui.clearToasts();
  },
  onModalChange: blocking => {
    for (const layer of hud) {
      if (layer !== storyRoot) layer.inert = blocking || view.mode !== 'playing';
    }
    canvas.inert = blocking;
    if (blocking) {
      cameraController.clearPanKeys();
      clearPointer();
    }
  },
  onComplete: (sequence, reason) => {
    if (sequence.id === 'intro_arrival' && (reason === 'completed' || reason === 'skipped')) {
      ensureStoryState(world.state).seenEvents.intro_arrival = true;
      saveActive();
    }
    if (sequence.followUp && (reason === 'completed' || (reason === 'skipped' && sequence.followOnSkip))) {
      triggerStory(sequence.followUp);
    }
  },
  onAction: (type, arg) => {
    if (type === 'open-menu') ui.setMenu(arg);
    else if (type === 'select-villager') {
      selectVillager(arg);
      const v = world.state.villagers.find(member => member.id === arg);
      if (v) panToTarget(v.position, STORY_CONFIG.villagerSpotlightZoom, v.name, 'gold');
    }
  },
  onWipeFresh: () => wipeAllAndRestart({ enterFresh: true }),
  onOpenTitle: () => openTitle('islands'),
});
const menu = createMainMenu(title, {
  saves, preferences: settings, fullscreenSupported, applyPreference, enter: enterIsland, deleted: loadPreview,
  wipeAll: () => wipeAllAndRestart({ enterFresh: false }),
  sound, icon: assets.ui.GameUI.ic,
  createDraft: () => createIslandDraft(pristine),
  portrait: appearance => svgUrl(assets.villager.svg({ config: { ...appearance, lifeStage: 'adult' } })),
});

let pendingFindFocus;
let pendingFirstFind;
const pendingAuronMilestones = new Map();

function updateFindPresentation() {
  if (pointer || pinchState || view.placementType) return;
  if (pendingFindFocus && storyDirector.isAmbient()) storyDirector.close('interrupted');
  if (pendingFindFocus && !storyDirector.isActive()) {
    const { villagerId, position } = pendingFindFocus;
    if (world.collectibleReveals.has(villagerId)) {
      panToTarget({ x: position.x, y: position.y - 18 }, Math.max(camera.zoom, 1.8), null, 'gold', {
        duration: reducedMotion.matches ? STORY_CONFIG.reducedPanDurationSec : 0.72,
      });
    }
    pendingFindFocus = null;
  }
  if (pendingFirstFind && !world.collectibleReveals.has(pendingFirstFind.villagerId)) {
    triggerStory('first_collectible', pendingFirstFind);
    pendingFirstFind = null;
  }
}

function handleGameplayEvent(ev) {
  if (view.mode !== 'playing') return;
  if (ev.type === 'island_encounter') {
    openIslandEncounter(ev.id, ev.villagerId);
    return;
  }
  if (ev.type === 'island_event_update') {
    if (ev.auron) showIslandEventNotice(ev.auron, ev.noticeId);
    ui.refreshProfile();
    return;
  }
  if (ev.type === 'building' && ev.building.type === 'collection_hut') pendingAuronMilestones.delete('collectible_teaser');
  if (ev.type === 'research_output') {
    ui.researchProduced(ev.amount, ev.villager.name);
    return;
  }
  if (ev.type === 'food_bonus') {
    ui.foodFound(ev.amount, ev.kind);
    return;
  }
  const eventSound = {
    achievement: 'village/achievement', building: 'jobs/build_complete', research: 'jobs/research_learned',
    birth: 'village/newborn', pregnancy: 'village/pregnancy', settler: 'village/settler_arrival',
    major_illness: 'village/illness_warning', low_food: 'village/food_shortage', life_stage: 'village/child_grows',
  }[ev.type];
  const landmarkSound = ev.type === 'landmark' && {
    light_campfire: 'campfire_light', unblock_spring: 'spring_restored', restore_garden: 'garden_restored',
    repair_bridge: 'bridge_restored', light_cave: 'cave_reveal', open_waterfall_passage: 'waterfall_passage',
    restore_monument: 'monument_restored',
  }[ev.puzzleId];
  if (landmarkSound) sound('village/' + landmarkSound);
  else if (eventSound) sound(eventSound);
  if (ev.type === 'collectible') {
    const find = assets.collectibles.find(item => item.id === ev.assetId);
    const category = { seashell: 'shell', mineral: 'mineral', artifact: 'artifact', butterfly: 'butterfly' }[find?.category];
    if (category) sound('village/collect_' + category);
    if (ev.firstEver && ['common', 'uncommon', 'rare', 'legendary'].includes(find?.rarity)) {
      mixer.play('village/rarity_' + find.rarity, { bus: 'ui', gain: 0.29 });
    }
  }
  const story = ensureStoryState(world.state);
  if (ev.type === 'illness' && ev.tutorialSafe && !story.seenEvents.first_illness) {
    story.seenEvents.first_illness = true;
    triggerStory('first_illness', ev);
  } else if (ev.type === 'death') {
    if (ev.cause === 'sickness' && !story.seenEvents.first_sickness_death) {
      story.seenEvents.first_sickness_death = true;
      triggerStory('first_sickness_death', ev);
    } else if (ev.cause === 'starvation' && !story.seenEvents.first_starvation_death) {
      story.seenEvents.first_starvation_death = true;
      triggerStory('first_starvation_death', ev);
    } else if (ev.cause === 'old_age' && !story.seenEvents.first_old_age_death) {
      story.seenEvents.first_old_age_death = true;
      triggerStory('first_old_age_death', ev);
    }
  } else if (ev.type === 'birth' && !story.seenEvents.first_birth) {
    story.seenEvents.first_birth = true;
    triggerStory('first_birth', ev);
  } else if (ev.type === 'landmark') {
    const key = `landmark_${ev.puzzleId}`;
    if (!story.seenEvents[key]) {
      story.seenEvents[key] = true;
      triggerStory('landmark_reveal', ev);
    }
  } else if (ev.type === 'research' && ['heal', 'farm', 'fish', 'advanced_construction', 'ancient_knowledge'].includes(ev.abilityId)) {
    const key = `research_${ev.abilityId}`;
    if (!story.seenEvents[key]) {
      story.seenEvents[key] = true;
      const showMystery = !story.seenEvents.auron_mystery;
      story.seenEvents.auron_mystery = true;
      triggerStory('feature_research', { ...ev, showMystery });
    }
  } else if (ev.type === 'building' && ['house', 'family_house'].includes(ev.building?.type) && !story.seenEvents.auron_care) {
    story.seenEvents.auron_care = true;
    triggerStory('tutorial_care');
  } else if (ev.type === 'low_food' && !story.seenEvents.auron_low_food) {
    story.seenEvents.auron_low_food = true;
    triggerStory('tutorial_low_food');
  } else if (ev.type === 'collectible') {
    pendingFindFocus = ev;
    if (ev.firstEver && !story.seenEvents.first_collectible) {
      story.seenEvents.first_collectible = true;
      pendingFirstFind = ev;
    }
  } else if (ev.type === 'achievement') {
    if (ev.achievement?.id === 'challenge_flawless_century') {
      unlocks.devMode = true;
      saveUnlocks(storage, unlocks);
      ui.syncDevLock();
    }
  } else if (ev.type === 'colony_lost') {
    triggerStory('colony_lost', ev);
  }
  const remarks = {
    collectible_teaser: ['Something on the Beach', 'mysterious', 'See that shell near camp? Build a Collection Hut and we can start a collection. I’d like to see what else washes up.'],
    pregnancy: ['A Place at the Table', 'happy', 'A little one is on the way. A full pantry makes for a gentler welcome.'],
    first_steps: ['Small Steps', 'proud', 'Off they go! The whole island can wait. The nursery is a grand enough expedition today.'],
    adulthood: ['A New Generation', 'proud', 'The child who once fit in two hands can help hold up the whole village now.'],
    founder_passing: ['Remembering a Founder', 'sad', 'They were here when the shore was quiet. Listen to the village now.'],
    major_illness: ['Time to Help', 'worried', 'Give the patient time to rest, and send someone healthy to treat them. The other work can wait.'],
  };
  const remark = ev.type === 'life_stage' && ev.stage === 'adult' ? 'adulthood'
    : ev.type === 'death' && ev.grave.founder ? 'founder_passing' : ev.type;
  if (remarks[remark] && !story.seenEvents[remark]) {
    const [title, expression, text] = remarks[remark];
    pendingAuronMilestones.set(remark, { id: remark, mode: 'ambient', pauseWorld: false, beats: [{ title, expression, text }] });
  }
  ui.refreshQuestTracker();
}

function setMode(next) {
  cameraController.clearPanKeys();
  view.mode = app.dataset.mode = next;
  for (const layer of hud) layer.inert = next !== 'playing';
  ui.syncMusic();
}

function showLoading(message = '') {
  loadingStatus.textContent = message;
  loadingStatus.hidden = !message;
}

function saveActive() {
  return view.mode === 'playing' && saves.write(activeSlot, world.state);
}

function replaceIsland(save) {
  soundscape.reset();
  pendingFindFocus = pendingFirstFind = null;
  pendingAuronMilestones.clear();
  eventNotice.hidden = true;
  eventNoticeTime = 0;
  view.selectedVillager = view.selectedObject = view.placementType = view.placement = view.storyBeacon = null;
  view.commandCue = view.interactionPreview = null;
  view.overlays.clear();
  storyDirector.reset();
  if (!restoreVillage(world, save ?? { state: structuredClone(pristine) })) throw new Error('Island save could not be restored.');
  gameplay = startGameplay(world);
  gameplay.subscribe(ui.notify);
  gameplay.subscribeEvents(handleGameplayEvent);
  wildlifeDirector = enableWildlifeDirector(world);
  ui.resetForIsland();
  ui.syncDevLock();
}

function loadPreview() {
  const latest = saves.recent();
  const save = latest && saves.read(latest.id);
  previewingSavedIsland = Boolean(save);
  try {
    replaceIsland(save);
    return '';
  } catch (error) {
    if (!previewingSavedIsland) throw error;
    console.error('Island preview could not load.', error);
    previewingSavedIsland = false;
    replaceIsland();
    return 'The saved island could not be previewed. Your saves are still available in Islands.';
  }
}

function recoverIslandLoad(error) {
  console.error('Island loading stopped.', error);
  entry = undefined;
  previewingSavedIsland = false;
  activeSlot = undefined;
  showLoading();
  replaceIsland();
  setMode('menu');
  scenicTime = 0;
  scenicCamera(0);
  menu.show('islands', undefined, 'The island could not be opened. Your save was kept. You can try again or choose another slot.');
}

function openTitle(page = 'home') {
  if (view.mode !== 'playing') return;
  if (!saveActive()) {
    ui.notify('This island could not be saved. You can try again from Save & Load.');
    return;
  }
  clearPointer();
  touchPointers.clear();
  pinchState = null;
  returnCamera = { ...screenToWorld(center(), renderCamera), zoom: renderCamera.zoom };
  activeSlot = undefined;
  setMode('menu');
  scenicTime = 0;
  const notice = loadPreview();
  scenicCamera(0);
  menu.show(page, undefined, notice);
}

function enterIsland(id, draft, confirmOverwrite = false) {
  if (view.mode !== 'menu') return false;
  let save = saves.read(id);
  if (draft) {
    if (save && !confirmOverwrite) return false;
    const state = createStartingIsland(pristine, draft);
    if (!state) return false;
    save = { state, savedAt: Date.now() };
  }
  if (!save) return false;
  activeSlot = id;
  previewingSavedIsland = false;
  entry = { save, from: screenToWorld(center(), renderCamera), zoom: renderCamera.zoom,
    elapsed: 0, duration: reducedMotion.matches ? 0.2 : 1.25, fresh: Boolean(draft) };
  title.inert = true;
  setMode('entering');
  showLoading('Opening island…');
  return true;
}

const campCenter = world.map.objects.find(object => object.type === 'campfire_site').anchor;
const scenicPoints = [
  { x: campCenter.x - 135, y: campCenter.y + 40 },
  { x: campCenter.x - 35, y: campCenter.y },
  { x: villageCenter.x + 95, y: villageCenter.y - 20 },
  { x: campCenter.x - 80, y: villageCenter.y + 102 },
];

function scenicCamera(elapsed) {
  const progress = (reducedMotion.matches ? 0 : elapsed / 12) % scenicPoints.length;
  const index = Math.floor(progress);
  const t = progress - index;
  const [p0, p1, p2, p3] = [-1, 0, 1, 2].map(offset =>
    scenicPoints[(index + offset + scenicPoints.length) % scenicPoints.length]);
  const curve = (a, b, c, d) => 0.5 * (2 * b + (c - a) * t
    + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  const point = { x: curve(p0.x, p1.x, p2.x, p3.x), y: curve(p0.y, p1.y, p2.y, p3.y) };
  camera.zoom = canvas.clientWidth < 580 ? 1.5 : 2;
  if (returnCamera && elapsed < 1.25 && !reducedMotion.matches) {
    const blend = smooth(elapsed / 1.25);
    point.x = lerp(returnCamera.x, point.x, blend);
    point.y = lerp(returnCamera.y, point.y, blend);
    camera.zoom = lerp(returnCamera.zoom, camera.zoom, blend);
  } else returnCamera = null;
  centerOn(point);
}

function advanceEntry(dt) {
  entry.elapsed += dt;
  const progress = Math.min(1, entry.elapsed / entry.duration);
  if (progress >= 0.18 && !entry.loaded) {
    replaceIsland(entry.save);
    entry.loaded = true;
  }
  const t = smooth(progress);
  const gameplayZoom = canvas.clientWidth < 580 ? 1 : 2;
  const scale = window.devicePixelRatio || 1;
  const endZoom = settings.integer ? Math.max(1, Math.round(gameplayZoom * scale)) / scale : gameplayZoom;
  camera.zoom = lerp(entry.zoom, endZoom, t);
  centerOn({ x: lerp(entry.from.x, villageCenter.x, t), y: lerp(entry.from.y, villageCenter.y, t) });
  if (progress < 1) return;
  if (entry.fresh && !saves.write(activeSlot, world.state)) throw new Error('The new island could not be saved.');
  title.hidden = true;
  const { fresh } = entry;
  entry = null;
  showLoading();
  setMode('playing');
  auronCheckIns.reset();
  ui.refreshStatus();
  ui.refreshQuestTracker();
  if (devOnEntry) ui.setDebug(true);
  canvas.focus({ preventScroll: true });
  const story = ensureStoryState(world.state);
  if ((fresh || !story.seenEvents.intro_arrival) && !world.state.worldFlags.light_campfire) {
    triggerStory('intro_arrival');
  } else if (world.state.islandEvents?.encounter) {
    showIslandEventNotice({ text: 'There’s still something waiting on the shore. You can find it in the Island Journal.' }, world.state.islandEvents.encounter.id);
  } else if (world.state.islandEvents?.decision) {
    showIslandEventNotice({ text: 'There’s still a decision to make in the Island Journal.' }, world.state.islandEvents.decision.id);
  } else if (world.state.islandEvents?.storm?.phase === 'warning') {
    showIslandEventNotice({ text: 'A storm is coming. Send villagers to camp or a finished house.', expression: 'worried' });
  }
}

function setFullscreen(enabled) {
  if (!fullscreenSupported) return;
  showFullscreenStatus('');
  const change = enabled && !document.fullscreenElement ? document.documentElement.requestFullscreen()
    : !enabled && document.fullscreenElement ? document.exitFullscreen() : null;
  change?.catch(() => {
    settings.fullscreen = Boolean(document.fullscreenElement);
    syncFullscreen();
    showFullscreenStatus('The browser did not allow this display change.');
  });
}

function showFullscreenStatus(message) {
  document.querySelectorAll('.fullscreen-status').forEach(status => { status.textContent = message; });
}

function syncFullscreen() {
  document.querySelectorAll('[data-preference="fullscreen"]').forEach(input => { input.checked = settings.fullscreen; });
  storePreferences(storage, settings);
}

function applyPreference(name, value) {
  settings[name] = value;
  storePreferences(storage, settings);
  if (name === 'master' || name === 'music') ui.syncVolume();
  mixer.refreshVolume();
  if (name === 'voiceMute' && value) voice.stop();
  if (name === 'sfx') sound('test');
  if (name === 'fullscreen') setFullscreen(value);
}

document.addEventListener('fullscreenchange', () => {
  settings.fullscreen = Boolean(document.fullscreenElement);
  syncFullscreen();
});
function restoreFullscreen(event) {
  if (!event.isTrusted) return;
  document.removeEventListener('click', restoreFullscreen, true);
  if (settings.fullscreen) setFullscreen(true);
}
document.addEventListener('click', restoreFullscreen, true);

setInterval(() => { if (!document.hidden) saveActive(); }, 5000);
window.addEventListener('pagehide', () => saveActive());
document.addEventListener('visibilitychange', () => {
  last = performance.now();
  mixer.setHidden(document.hidden);
  if (view.mode !== 'playing') return;
  if (document.hidden) {
    cameraController.clearPanKeys();
    cancelCanvasGesture();
    saveActive();
  } else {
    soundscape.reset();
  }
});

function canvasPosition(event) {
  const bounds = canvas.getBoundingClientRect();
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
}

function command(position, sendToVillager = false) {
  const hit = renderer.pick(position);
  const villager = selectedVillager();
  ui.inspect(position, hit);
  if (hit?.hit === 'villager' && (!sendToVillager || !villager || villager.id === hit.entity.id)) {
    selectVillager(hit.entity.id);
    return;
  }
  view.selectedObject = !villager && hit?.hit === 'object' ? hit.entity.id : null;
  if (hit?.hit === 'collectible' && hit.entity.id.startsWith('preview_')) {
    ui.notify(assets.registry.get(hit.entity.assetId).name + ' · developer preview');
    return;
  }
  if (hit?.hit === 'building' && (!villager || !sendToVillager && hit.entity.state === 'completed'
    && ['research_hut', 'collection_hut', 'farm_building', 'family_house', 'school', 'healing_hut', 'crafting_hut', 'food_storage', 'supply_storage', 'animal_pen'].includes(hit.entity.type))) {
    ui.showBuilding(hit.entity.id);
    return;
  }
  if (hit?.hit === 'crop' && !villager) {
    ui.setMenu('farm');
    return;
  }
  if (hit) {
    if (!villager) {
      const puzzle = landmarks[hit.entity.puzzleId];
      if (puzzle) ui.notify(puzzle.hint);
      else if (hit.hit === 'grave') ui.showMemorial(hit.entity.id);
      else if (hit.hit === 'wildlife') ui.notify(hit.entity.assetId === 'wildlife_crab' ? 'Crabs are sometimes caught while fishing on the coast.'
        : 'Select or drop a villager onto wild animals to hunt (requires Hunting), or shelter them in an Animal Pen.');
      else if (hit.hit === 'collectible') ui.notify(collectionHutIssue(world.state) || 'Drop a villager on this find to collect it.');
      else if (hit.hit === 'encounter') openIslandEncounter(hit.entity.id);
      else if (hit.hit === 'object') {
        const details = foodSourceInfo(world, hit.entity);
        if (details) ui.notify(details);
      }
      return;
    }
    const ref = dropRef(hit);
    const error = gameplay.assign(villager, ref);
    acknowledgeCommand(villager, error, hit);
    return;
  }
  if (villager) acknowledgeCommand(villager, gameplay.move(villager, worldToTile(position, size)));
}

let pointer = null;
const touchPointers = new Map();
let pinchState = null;
const dropRef = hit => hit && { kind: hit.hit, id: hit.entity.id };
let hoverScreen = null;

function acknowledgeCommand(villager, error, target) {
  const preview = !error && target ? gameplay.inspectTarget(villager, dropRef(target), false) : {};
  view.commandCue = {
    villagerId: villager.id, target, issue: error, label: preview.label, icon: preview.icon,
    destination: error ? null : villager.route.at(-1), until: performance.now() + 1000,
  };
  if (error) ui.notify(error);
  sound(error ? 'command-invalid' : 'command-send');
  ui.refreshProfile();
}

function setActionHint({ label, icon }) {
  dropHint.hidden = !label;
  if (!label) return;
  if (dropHint.dataset.icon !== icon) {
    dropHint.dataset.icon = icon;
    dropIcon.src = svgUrl(assets.registry.get(icon).svg());
  }
  if (dropLabel.textContent !== label) dropLabel.textContent = label;
}

function refreshInteractionPreview() {
  const drag = view.drag;
  const villager = drag ? pointer.villager : selectedVillager();
  const position = drag?.position || (hoverScreen && screenToWorld(hoverScreen, renderCamera));
  if (!villager || !position || view.mode !== 'playing' || storyDirector.isBlocking() || view.placementType
    || (!drag && (pointer || pinchState))) {
    view.interactionPreview = null;
    return;
  }
  const hit = renderer.pick(position, undefined, villager.id);
  const ref = dropRef(hit);
  const result = drag ? gameplay.inspectDrop(villager, worldToTile(position, size), ref, true)
    : ref && ref.kind !== 'villager' ? gameplay.inspectTarget(villager, ref) : {};
  const preview = { target: hit, position, issue: result.issue, label: result.label, icon: result.icon, landing: result.tile };
  view.interactionPreview = preview;
  if (drag) Object.assign(drag, preview);
}

function updateDragPosition() {
  view.drag.position = screenToWorld(pointer.screen, renderCamera);
}

function updateActionHint(now) {
  if (view.placementType && view.placement && view.mode === 'playing' && !storyDirector.isBlocking()) {
    const { origin, allowed, reason, snapped } = view.placement;
    const moving = Boolean(view.movingSiteId);
    const cost = moving ? {} : construction[view.placementType];
    const affordable = moving || world.resources.canAfford(cost);
    const point = worldToScreen(tileToWorld(origin, size), renderCamera);
    setActionHint({ label: reason || (!affordable ? 'Need ' + costLabel(cost)
      : moving ? (snapped ? 'Nearest clear site · Move (Free)' : 'Move here (Free)')
        : (snapped ? 'Nearest clear site · ' : 'Valid site · ') + costLabel(cost)),
      icon: allowed && affordable ? 'icon_build' : 'icon_warn' });
    dropHint.dataset.issue = String(!allowed || !affordable);
    dropHint.hidden = false;
    const margin = dropHint.offsetWidth / 2 + 8;
    dropHint.style.left = `${Math.round(Math.max(margin, Math.min(canvas.clientWidth - margin, point.x)))}px`;
    dropHint.style.top = `${Math.round(Math.max(dropHint.offsetHeight + 8, Math.min(canvas.clientHeight - 8, point.y - 10)))}px`;
    return;
  }
  const cue = view.commandCue;
  const preview = view.interactionPreview;
  const explicit = cue?.villagerId === view.selectedVillager && now < cue.until && !pointer;
  const hint = view.drag ? preview : explicit && cue.label ? cue : preview;
  if (view.mode !== 'playing' || storyDirector.isBlocking() || !hint || (!hint.label && !hint.issue)) {
    dropHint.hidden = true;
    return;
  }
  setActionHint({ label: hint.issue || hint.label, icon: hint.icon || 'icon_question' });
  dropHint.dataset.issue = String(Boolean(hint.issue));
  const tile = hint.landing || hint.target?.entity.waterTarget;
  const target = hint.target;
  const position = tile ? tileToWorld(tile, size)
    : target?.width ? { x: target.x + target.width / 2, y: target.y + target.height / 2 }
      : target?.entity.position || hint.position;
  if (!position) {
    dropHint.hidden = true;
    return;
  }
  const anchor = worldToScreen(position, renderCamera);
  const margin = dropHint.offsetWidth / 2 + 6;
  dropHint.style.left = `${Math.round(Math.max(margin, Math.min(canvas.clientWidth - margin, anchor.x)))}px`;
  const top = view.drag ? Math.min(pointer.screen.y - 46 * renderCamera.zoom, anchor.y - 12) : anchor.y - 28;
  dropHint.style.top = `${Math.round(Math.max(dropHint.offsetHeight + 6, Math.min(canvas.clientHeight - 6, top)))}px`;
}

function liftVillager() {
  if (!pointer?.villager || view.drag) return;
  if (pointer.villager.lifeStage === 'baby') return;
  if (!world.state.villagers.includes(pointer.villager)) {
    cancelCanvasGesture();
    return;
  }
  const sleepy = gameplay.pickUp(pointer.villager);
  world.heldVillager = pointer.villager.id;
  view.commandCue = null;
  view.drag = { id: world.heldVillager, startedAt: performance.now(), sleepy };
  updateDragPosition();
  refreshInteractionPreview();
  updateActionHint(performance.now());
  sound('command-pickup');
  canvas.classList.add('dragging');
}

function clearPointer(releasing = false) {
  clearTimeout(pointer?.holdTimer);
  if (view.drag && !releasing) gameplay.cancelPickup(pointer.villager);
  pointer = null;
  world.heldVillager = null;
  view.drag = null;
  view.interactionPreview = null;
  hoverScreen = null;
  dropHint.hidden = true;
  canvas.classList.remove('dragging');
}

function cancelCanvasGesture() {
  const id = pointer?.id;
  clearPointer();
  touchPointers.clear();
  pinchState = null;
  if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
}

function touchGestureSnapshot() {
  const pts = [...touchPointers.values()];
  if (pts.length < 2) return null;
  const [a, b] = pts;
  return {
    midpoint: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
  };
}

canvas.addEventListener('contextmenu', event => event.preventDefault());
canvas.addEventListener('wheel', event => {
  event.preventDefault();
  if (view.mode !== 'playing' || storyDirector.isBlocking()) return;
  cameraController.handleWheel(event, canvasPosition(event));
}, { passive: false });

canvas.addEventListener('pointerdown', event => {
  if (view.mode !== 'playing' || storyDirector.isBlocking()) return;
  cameraController.clearPanKeys();
  view.interactionPreview = null;
  dropHint.hidden = true;
  const start = canvasPosition(event);
  if (event.pointerType === 'touch') {
    touchPointers.set(event.pointerId, start);
    if (touchPointers.size === 2) {
      clearPointer();
      pinchState = touchGestureSnapshot();
      canvas.setPointerCapture(event.pointerId);
      return;
    }
  }
  if (pointer || pinchState || (event.button !== 0 && event.button !== 2 && event.button !== 1)) return;
  const hit = !view.placementType && !view.pathMode && event.button === 0 ? renderer.pick(screenToWorld(start, renderCamera)) : null;
  const villager = hit?.hit === 'villager' ? hit.entity : null;
  pointer = { id: event.pointerId, start, screen: start, x: camera.x, y: camera.y, villager, moved: false, button: event.button };
  if (villager) pointer.holdTimer = setTimeout(liftVillager, event.pointerType === 'touch' ? 240 : 175);
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener('pointermove', event => {
  if (view.mode !== 'playing') return;
  const screen = canvasPosition(event);
  if (event.pointerType === 'mouse') hoverScreen = screen;
  if (event.pointerType === 'touch' && touchPointers.has(event.pointerId)) {
    touchPointers.set(event.pointerId, screen);
    if (pinchState && touchPointers.size >= 2) {
      const next = touchGestureSnapshot();
      cameraController.handleTouchPinch(pinchState.midpoint, next.midpoint, next.distance / pinchState.distance);
      pinchState = next;
      return;
    }
  }
  if (pointer?.id === event.pointerId) {
    pointer.screen = screen;
    const dx = screen.x - pointer.start.x;
    const dy = screen.y - pointer.start.y;
    if (Math.hypot(dx, dy) >= (event.pointerType === 'touch' ? 9 : 5)) pointer.moved = true;
    if (pointer.moved && !pointer.villager) {
      camera.x = Math.round(pointer.x + dx);
      camera.y = Math.round(pointer.y + dy);
      cameraController.syncFromCamera();
      canvas.classList.add('dragging');
    }
    if (pointer.moved && pointer.villager) liftVillager();
  }
  if (view.pathMode) {
    view.pathHover = worldToTile(screenToWorld(screen, renderCamera), size);
  } else if (view.placementType) {
    const definition = assets.buildings.find(building => building.type === view.placementType);
    const tile = worldToTile(screenToWorld(screen, renderCamera), size);
    view.placement = suggestPlacement(world, definition, tile, view.movingSiteId);
  }
});

canvas.addEventListener('pointerleave', () => {
  hoverScreen = null;
  if (!view.drag) view.interactionPreview = null;
});

canvas.addEventListener('pointerup', event => {
  if (view.mode !== 'playing') return;
  if (event.pointerType === 'touch') {
    touchPointers.delete(event.pointerId);
    if (touchPointers.size < 2) pinchState = null;
  }
  if (pointer?.id !== event.pointerId) return;
  const { villager, moved, button } = pointer;
  const held = Boolean(view.drag);
  clearPointer(true);
  if (button !== 0 || (moved && !villager)) return;
  const position = screenToWorld(canvasPosition(event), renderCamera);
  if (view.pathMode) {
    const tile = worldToTile(position, size);
    const error = gameplay.togglePath(tile);
    if (error) ui.notify(error);
    return;
  }
  if (view.placementType) {
    const tile = worldToTile(position, size);
    const definition = assets.buildings.find(building => building.type === view.placementType);
    const preview = suggestPlacement(world, definition, tile, view.movingSiteId);
    view.placement = preview;
    if (event.pointerType === 'touch') {
      const previous = view.placementTouch;
      view.placementTouch = preview.origin;
      if (previous?.x !== preview.origin.x || previous?.y !== preview.origin.y) return;
    }
    const error = view.movingSiteId
      ? gameplay.moveBuilding(view.movingSiteId, preview.origin, preview.rotation)
      : gameplay.place(view.placementType, preview.origin);
    if (error) ui.notify(error);
    else {
      view.movingSiteId = null;
      view.placementType = null;
      view.placement = null;
      view.placementTouch = null;
    }
    return;
  }
  if (held) {
    const { x, y } = canvasPosition(event);
    if (x < 0 || y < 0 || x >= canvas.clientWidth || y >= canvas.clientHeight) {
      gameplay.cancelPickup(villager);
      ui.notify('Release over the island to put this villager down.');
      sound('command-invalid');
      return;
    }
    const hit = renderer.pick(position, undefined, villager.id);
    const error = gameplay.drop(villager, worldToTile(position, size), dropRef(hit));
    selectVillager(villager.id);
    if (error) ui.notify(error);
    sound(error ? 'command-invalid' : 'command-land');
    return;
  }
  command(position, event.shiftKey);
});

for (const eventName of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(eventName, input => {
  touchPointers.delete(input.pointerId);
  if (touchPointers.size < 2) pinchState = null;
  if (pointer?.id === input.pointerId) clearPointer();
});

window.addEventListener('keydown', event => {
  if (!event.repeat && !event.defaultPrevented && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey
    && !event.target.closest?.(keyboardControls) && enterDevCode(event.key, event.timeStamp)) {
    event.preventDefault();
    unlocks.devMode = true;
    saveUnlocks(storage, unlocks);
    ui.syncDevLock();
    if (view.mode === 'playing' && !storyDirector.isBlocking()) {
      ui.setDebug(true);
      ui.setDevPage(DEV_EVENTS_PAGE);
      ui.notify('Dev Mode unlocked.');
    }
    return;
  }
  if (view.mode !== 'playing') {
    if (event.key === 'Escape' && view.mode === 'menu') menu.closePanel();
    return;
  }
  if (!storyDirector.isBlocking() && !pointer && !pinchState
    && !event.defaultPrevented && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey
    && !event.target.closest?.(keyboardControls)
    && cameraController.setPanKey(event.code, true, event.repeat)) {
    event.preventDefault();
    return;
  }
  if (storyDirector.isActive() && (storyDirector.isBlocking() || storyRoot.contains(event.target))) {
    if (event.key === 'Escape') {
      event.preventDefault();
      storyDirector.close();
      return;
    }
    if ((event.code === 'Space' || event.key === 'Enter') && !event.target.closest?.('button, input, select, textarea, a')) {
      event.preventDefault();
      storyDirector.advance();
      return;
    }
  }
  if (event.code === 'Space' && (event.target === document.body || event.target === canvas)) {
    event.preventDefault();
    ui.togglePause();
  }
  if (event.key === 'Escape') {
    if (pointer) {
      const { id } = pointer;
      clearPointer();
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    } else if (view.pathMode) {
      view.pathMode = false;
      view.pathHover = null;
    } else if (view.placement || view.placementType || view.movingSiteId) {
      view.movingSiteId = null;
      view.placementType = null;
      view.placement = null;
    } else ui.closeMenu();
  }
});

window.addEventListener('keyup', event => cameraController.setPanKey(event.code, false));
window.addEventListener('blur', cameraController.clearPanKeys);
window.addEventListener('blur', cancelCanvasGesture);
document.addEventListener('focusin', event => {
  if (event.target.closest?.(keyboardControls)) cameraController.clearPanKeys();
});

setMode('menu');
const previewNotice = loadPreview();
scenicCamera(0);
menu.show('home', undefined, previewNotice);

window.__ISLAND_DEV__ = {
  world, view, camera, renderCamera, cameraController, renderer, ui, storyDirector,
  selectVillager, panToTarget, panToObjective, triggerStory, wipeAllAndRestart,
  runDevAction: (id, eventChoice) => runDevAction(id, world, view, {
    resetHud: () => ui.hudWindows.resetLayout(),
    openMenu: next => ui.setMenu(next),
    triggerStory,
    panToObjective,
    wipeAllData: () => wipeAllAndRestart({ enterFresh: true }),
    selectedEvent: () => eventChoice,
    openEventJournal: ui.openEventJournal,
  }),
};

let last = performance.now();
let lastStatus = 0;
let lastPreview = 0;
function frame(now) {
  const mode = view.mode;
  try {
    drawFrame(now);
    if (mode === 'entering' && view.mode === 'playing') saveActive();
  } catch (error) {
    if (mode !== 'entering' && !(mode === 'menu' && previewingSavedIsland)) throw error;
    recoverIslandLoad(error);
  }
  last = now;
  requestAnimationFrame(frame);
}

function drawFrame(now) {
  if (document.hidden) {
    return;
  }
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
  const playing = view.mode === 'playing';
  if (view.mode === 'menu') {
    scenicTime += dt;
    scenicCamera(scenicTime);
  } else if (view.mode === 'entering') {
    advanceEntry(dt);
  } else {
    cameraController.update(dt);
    storyDirector.update(dt);
  }
  syncRenderCamera();
  const listener = { ...renderCamera, width: canvas.clientWidth, height: canvas.clientHeight };
  mixer.setListener(listener);
  wildlifeDirector.setView(cameraWorldRect(renderCamera, canvas.clientWidth, canvas.clientHeight));
  if (view.mode === 'menu') updateIslandPreview(world, dt);
  else if (playing && view.mode === 'playing' && !storyDirector.isBlocking()) updateWorld(world, dt);
  soundscape.update(listener,
    { mode: view.mode, paused: world.state.time.paused || storyDirector.isBlocking(), speaking: voice.speaking });
  ui.duckMusic(dt, voice.speaking);
  if (view.mode === 'playing') {
    if (!eventNotice.hidden) {
      eventNoticeTime -= dt;
      if (eventNoticeTime <= 0) eventNotice.hidden = true;
    }
    updateFindPresentation();
    if (!world.state.time.paused && !storyDirector.isActive() && gameplayPanel.hidden
      && !pointer && !pinchState && !view.placementType && !view.debug
      && !pendingFirstFind && !world.collectibleReveals.size
      && world.state.villagers.length) {
      const next = pendingAuronMilestones.values().next().value;
      if (next) {
        if (storyDirector.play(next)) {
          world.state.story.seenEvents[next.id] = true;
          pendingAuronMilestones.delete(next.id);
        }
      } else auronCheckIns.update(dt, world.state, storyDirector.play);
    }
  }
  if (view.drag && !world.state.villagers.includes(pointer.villager)) cancelCanvasGesture();
  if (view.drag) updateDragPosition();
  if (view.commandCue?.destination && !view.commandCue.arrivedAt) {
    const villager = selectedVillager();
    const destination = villager?.route.at(-1);
    if (destination && villager.currentTask?.manual) view.commandCue.destination = destination;
    else if (villager && !view.drag && villager.tile.x === view.commandCue.destination.x
      && villager.tile.y === view.commandCue.destination.y) view.commandCue.arrivedAt = now;
    else if (now >= view.commandCue.until) view.commandCue = null;
  } else if (view.commandCue && now >= Math.max(view.commandCue.until, (view.commandCue.arrivedAt || 0) + 400)) {
    view.commandCue = null;
  }
  if ((view.drag || hoverScreen) && now - lastPreview >= 85) {
    refreshInteractionPreview();
    lastPreview = now;
  }
  updateActionHint(now);
  renderer.render();
  if (view.mode === 'playing' && now - lastStatus >= 100) {
    ui.refreshStatus();
    ui.refreshProfile();
    ui.refreshQuestTracker();
    lastStatus = now;
  }
}
requestAnimationFrame(frame);
