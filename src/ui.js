import { describeInteraction } from './assets.js';
import { CLOCK_CONFIG, sampleWeather, timePeriod, weatherId, weatherProfiles } from './climate.js';
import { recentFoodTrend } from './food-economy.js';
import { tileToWorld, walkable, worldToTile } from './geometry.js';
import { debugOptions, svgUrl } from './render.js';
import { buildingPoints } from './world.js';
import { buildingRequirement, buildingRules, collectionHutIssue, construction, costLabel, economy, landmarks, nearbyBuilding, storageBonus } from './progression.js';
import { needStatus, quirkBenefits, recolorSvgToGold, skillBenefits, skillProgress,
  villagerPortraitExpression, villagerQuirks, villagerSkills } from './villagers.js';
import { hasInheritedCurls, inheritedAppearance } from './villager-genetics.js';
import { bindSmartTooltips } from './tooltips.js';
import { createHudWindowManager } from './hud-windows.js';
import { renderDevActionsHtml, runDevAction } from './dev-tools.js';
import { familyReadiness as requiredFamiliarity, researchRate, technologies, technologyIssue, technologyLevel, technologyNames,
  technologyNumerals, technologyPurchases } from './technology.js';
import { createMusicPlayer } from './music.js';
import { bindPreferences, renderPreferences } from './preferences.js';
import { foodIsUrgent, foodSecurity, illnessSeverity, survival, timeToMilestone } from './survival.js';
import { BALANCE_CONFIG, computeSeasonState, destroyRefundRate, difficultyConfig } from './balance.js';
import {
  ACHIEVEMENT_DEFS, CHALLENGE_DEFS, FEATURE_GUIDE_MAP, FEATURE_GUIDES,
  findNearestResource, getActiveChapter, landmarkAnchor, STORY_CONFIG,
} from './story.js';

const element = id => document.getElementById(id);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const img = (svg, css) => `<img class="${css}" src="${escape(svgUrl(svg))}" alt="">`;
const buildingFeatureMenus = { research_hut: 'research', collection_hut: 'collection', farm_building: 'farm', family_house: 'family' };
const names = {
  villagers: 'Villagers', buildings: 'Buildings', research: 'Research',
  collection: 'Collection Book', settings: 'Settings', save: 'Save & Load',
  achievements: 'Achievements', notifications: 'Notifications & Events', pause: 'Paused', journal: 'Island Journal',
  guide: 'Field Guide', family: 'Family House', memorial: 'Island Memorial', 'building-detail': 'Building', farm: 'Farm Plots',
};
const panelIcons = {
  villagers: 'villagers', buildings: 'build', research: 'research', collection: 'book',
  settings: 'gear', save: 'save', achievements: 'trophy', notifications: 'info', pause: 'pause', journal: 'book',
  guide: 'curious', family: 'love', memorial: 'info', 'building-detail': 'build', farm: 'work',
};
const collectionTabs = [
  ['seashell', 'Shells'],
  ['mineral', 'Minerals'],
  ['artifact', 'Artifacts'],
  ['butterfly', 'Butterflies'],
];

const RESOURCES_TAB_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true">
  <path fill="#3b2a22" d="M2 3h10v9H2z"/>
  <path fill="#c89456" d="M3 4h8v7H3z"/>
  <path fill="#8e6032" d="M3 7h8v1H3zm3-3h2v7H6z"/>
  <path fill="#f0d28b" d="M4 5h2v1H4zm4 0h2v1H8z"/>
</svg>`;

/**
 * Pixel-art crisp SVG icons matching the warm wood/parchment studio palette (#3b2a22 outline):
 * - health: heart
 * - hunger: crossed fork & spoon
 * - energy: lightning bolt
 */
export const NEED_ICONS = {
  health: `<svg class="need-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true">
    <path fill="#3b2a22" d="M3 2h3v1h2V2h3v1h1v1h1v3h-1v2h-1v1h-1v1H9v1H8v1H6v-1H5v-1H4v-1H3V9H2V7H1V4h1V3h1z"/>
    <path fill="#d94e45" d="M3 3h3v1h2V3h3v1h1v3h-1v2h-1v1H9v1H8v1H6v-1H5v-1H4V9H3V7H2V4h1z"/>
    <path fill="#f79c8e" d="M3 4h2v1H4v1H3z"/>
  </svg>`,
  hunger: `<svg class="need-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true">
    <path fill="#3b2a22" d="M2 1h1v2h1V1h1v2h1v3H5v1h2v1h1V6h1V2h2v1h1v3h-1v1H9v1h1v1h1v1h1v2h-2v-1H9v-1H8V9H6v1H5v1H4v1H2v-2h1V9h1V8h1V7H3V6H2V1z"/>
    <path fill="#e7dec8" d="M3 2h1v2H3V2zm2 0h1v2H5V2zM3 4h3v2H3V4zm7-1h1v3h-1V3z"/>
    <path fill="#c89e64" d="M5 6h2v2H5V6zm2 1h2v2H7V7zm-2 2h1v1H4v1H3v-1h1V9h1zm4 0h1v1h1v1h-1v-1H9V9z"/>
  </svg>`,
  energy: `<svg class="need-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14" width="14" height="14" shape-rendering="crispEdges" aria-hidden="true">
    <path fill="#3b2a22" d="M7 1h4v2h-1v2h2v2h-1v1h-1v1H9v1H8v2H6v1H4v-3h1V8H3V6h1V5h1V3h1V2h1z"/>
    <path fill="#f2c444" d="M7 2h3v1H9v2H8v1h3v1h-1v1H9v1H8v1H7v1H5v-2h1V7H4V6h1V5h1V3h1z"/>
    <path fill="#fff4b8" d="M7 3h1v2H7V3zM6 6h2v1H6V6z"/>
  </svg>`,
};

function formatClockTime(minutes) {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function musicTrack({ time, weather }) {
  if (time.paused) return 'menu';
  if (sampleWeather(weather, time.seconds).rain >= 0.12) return 'rain';
  return time.minutes >= 360 && time.minutes < 1140 ? 'daytime' : 'nighttime';
}

export function createUI(world, view, actions) {
  const { state, assets, map } = world;
  const { GameUI, applyTheme, timeBox } = assets.ui;
  const { btn, ic } = GameUI;
  applyTheme();
  const panel = element('panel');
  const content = element('panel-content');
  const hud = element('studio-hud');
  const hudWindowsLayer = element('hud-windows');
  const questTracker = element('quest-tracker');
  const debugPanel = element('debug-panel');
  const wipeDataBtn = element('wipe-data');
  let storage = null;
  try { storage = window.localStorage; } catch { /* Ignore storage unavailability. */ }
  const { preferences } = actions;
  let menu = null;
  let memorialId;
  let activeSiteId;
  let featureSiteId;
  let familyReadiness = '';
  let collectionDetail = null;
  let collectionTab = 'seashell';
  let buildingFilter = 'buildable';
  let buildingType = 'research_hut';
  let buildingState = 'completed';
  let buildingSitePage = 0;
  let villagerPage = 0;
  let journalPage = 0;
  let journalTab = 'landmarks';
  let eventPage = 0;
  let notesPage = 0;
  let achTab = 'milestones';
  let achPage = 0;
  let guideId = 'basics';
  let guidePage = 0;
  let confirmSaveWipe = false;
  let wipeArmedUntil = 0;
  let wipeArmTimer = null;
  let lastQuestSignature = '';
  let devTab = 'actions';
  let devActionPage = 0;
  let noticeTimer;
  let lastClockVisualKey = null;
  let lastClockDay = null;
  let lastClockMinute = null;
  let lastSpeed;
  let lastPopulation;
  let menuTrigger;
  const menuHistory = [];
  const notes = [];
  let lastRevision;
  const expandedTech = new Set();
  let lastResearchOutput;
  let renderedTechProgress;
  const music = createMusicPlayer({
    volume: preferences.master * preferences.music / 10000,
    onError: () => notify('Music could not start in this browser.'),
  });
  let musicBed = 1;

  const resources = [
    ['food', 'Food', 'resource_berries'], ['wood', 'Wood', 'resource_wood_log'],
    ['stone', 'Stone', 'resource_stone'], ['knowledge', 'Tech Points'],
  ].map(([id, tip, assetId]) => ({ id, tip, assetId, max: Boolean(assetId), icon: !assetId && 'knowledge', warn: -1 }));
  const hudState = () => ({
    screen: menu, res: { ...state.resources, ...Object.fromEntries(resources.filter(resource => resource.max)
      .map(({ id }) => [id + 'Max', world.resources.limit(id)])) }, day: state.time.day, hour: (Math.floor(state.time.minutes) + 0.00001) / 60,
    weather: weatherId(state.weather.current), weatherLabel: weatherProfiles[weatherId(state.weather.current)].label,
    period: timePeriod(state.time.minutes), speed: state.time.paused ? 0 : state.time.speed,
    pop: state.villagers.length, popMax: state.world.populationCapacity, toasts: [],
  });
  GameUI.A = (kind, id, options = {}) => {
    const asset = assets.registry.get(id);
    if (kind === 'vil') return options.v ? portrait(options.v, 'thumb') : '';
    if (!asset) return '';
    const url = escape(svgUrl(asset.svg(options)));
    const scale = options.z || 1;
    return `<img src="${url}" width="${asset.width * scale}" height="${asset.height * scale}" alt="">`;
  };
  hud.innerHTML = GameUI.renderGameHUD(hudState(), { resources });
  const topPanels = [...hud.querySelectorAll('.gu-top > .gu-panel')];
  const resourcePanel = topPanels[0];
  const timePanel = topPanels.at(-1);
  const counters = [...resourcePanel.querySelectorAll('.gu-res .gu-ctr')];
  const foodForecast = document.createElement('p');
  foodForecast.className = 'food-forecast';
  const foodFind = document.createElement('p');
  foodFind.className = 'food-find';
  foodFind.hidden = true;
  foodFind.setAttribute('aria-live', 'polite');
  let foodFindUntil = 0;
  resourcePanel.append(foodForecast, foodFind);
  resources.forEach(syncResourceCounter);
  counters.at(-1).setAttribute('aria-label', 'Population and housing capacity');
  const selection = hud.querySelector('.gu-sel');
  const toasts = hud.querySelector('.gu-toasts');
  const nav = hud.querySelector('.gu-nav');
  for (const button of nav.querySelectorAll('button[data-tip]')) {
    const label = document.createElement('span');
    label.className = 'nav-label';
    label.textContent = ({ collection: 'Finds', achievements: 'Awards', settings: 'Settings' })[button.dataset.arg] || button.dataset.tip;
    button.append(label);
  }
  const cameraPanel = hud.querySelector('.gu-br > .gu-panel') || hud.querySelector('.gu-br');
  const focusButton = cameraPanel.querySelector('[data-act="cam"][data-arg="focus"]');
  selection.replaceChildren();
  hud.querySelector('.gu-top')?.remove();
  hud.querySelector('.gu-br')?.remove();
  hud.querySelector('.gu-paused')?.remove();
  element('close-panel').innerHTML = ic('close', 16);

  // Build modular floating, resizable, viewport-clamped, mergeable HUD windows.
  const hudWindows = createHudWindowManager(hudWindowsLayer, [
    {
      id: 'resources',
      element: resourcePanel,
      title: () => 'Resources',
      shortTitle: () => 'Resources',
      iconHtml: () => RESOURCES_TAB_ICON,
      isVisible: () => true,
    },
    {
      id: 'quest',
      element: questTracker,
      title: () => 'Island Guide',
      shortTitle: () => 'Guide',
      iconHtml: () => ic('curious', 14),
      isVisible: () => true,
    },
    {
      id: 'clock',
      element: timePanel,
      title: () => 'Clock & Speed',
      shortTitle: () => 'Clock',
      iconHtml: () => ic('clock', 14),
      isVisible: () => true,
    },
    {
      id: 'nav',
      element: nav,
      title: () => 'Menu Bar',
      shortTitle: () => '',
      mergedTitle: () => 'Menu',
      iconHtml: () => ic('book', 14),
      isVisible: () => true,
    },
    {
      id: 'menu',
      element: panel,
      title: () => names[menu] || 'Panel',
      shortTitle: () => names[menu] || 'Panel',
      iconHtml: () => ic(panelIcons[menu] || 'info', 14),
      isVisible: () => Boolean(menu),
    },
    {
      id: 'selection',
      element: selection,
      title: () => 'Selected Villager',
      shortTitle: () => 'Selected',
      iconHtml: () => ic('villagers', 14),
      isVisible: () => Boolean(!menu && view.selectedVillager && selection.childElementCount),
    },
    {
      id: 'camera',
      element: cameraPanel,
      title: () => 'Camera Controls',
      shortTitle: () => 'Camera',
      iconHtml: () => ic('zoomin', 14),
      isVisible: () => true,
    },
    {
      id: 'dev',
      element: debugPanel,
      title: () => 'Dev Mode',
      shortTitle: () => 'Dev Mode',
      iconHtml: () => ic('gear', 14),
      isVisible: () => Boolean(view.debug),
    },
  ], storage);

  panel.addEventListener('toggle', event => {
    if (!event.target.matches('.tech-details')) return;
    const id = event.target.dataset.technology;
    if (event.target.open) expandedTech.add(id);
    else expandedTech.delete(id);
  }, true);

  function syncResourceCounter(resource, index) {
    const { id, tip, max } = resource;
    const counter = counters[index];
    const value = world.resources.get(id);
    const text = counter.querySelector('span');
    if (text.firstChild.textContent !== String(value)) text.firstChild.textContent = value;
    if (!max) {
      counter.setAttribute('aria-label', `${tip}: ${value}`);
      return;
    }
    const limit = world.resources.limit(id);
    const cap = text.querySelector('small');
    if (cap.textContent !== `/${limit}`) cap.textContent = `/${limit}`;
    counter.classList.toggle('storage-full', value >= limit);
    const status = value > limit ? ' · Over capacity' : value === limit ? ' · Storage full' : '';
    const expansion = id === 'food' ? 'Food Storage' : 'Supply Storage';
    counter.setAttribute('aria-label', `${tip}: ${value} of ${limit}${status}`);
    counter.dataset.tip = `${tip}: ${value}/${limit}${status}. Build ${expansion} to raise capacity.`;
  }

  world.resources.subscribe(key => {
    const index = resources.findIndex(resource => resource.id === key);
    if (index >= 0) syncResourceCounter(resources[index], index);
    if (menu === 'research' && key === 'knowledge') syncResearchPanel();
    if (menu === 'buildings') renderMenu();
  });

  function clearToasts() {
    clearTimeout(noticeTimer);
    toasts.replaceChildren();
    element('panel-notice').textContent = '';
  }

  function notify(text, { encounterId, choiceId, quiet = false } = {}) {
    const note = { id: `note-${notes.length + 1}`, type: 'info', title: text, text: '', encounterId, choiceId };
    notes.push(note);
    if (menu === 'notifications') renderMenu();
    if (quiet || view.storyActive) return;
    if (menu && !encounterId && !choiceId) {
      toasts.replaceChildren();
      element('panel-notice').textContent = text;
      hudWindows.syncWidget('menu');
    } else {
      toasts.innerHTML = `<div class="gu-panel sm gu-toast">${ic('info', 18)}
        <span class="gu-grow">${escape(text)}</span>
        ${encounterId ? btn('Locate', { v: 's', act: 'pan-encounter', arg: encounterId }) : ''}
        ${choiceId ? btn('Review', { v: 's', act: 'review-island-event', arg: choiceId }) : ''}
        ${btn('', { v: 's', icon: 'close', act: 'dismiss', label: 'Dismiss message' })}</div>`;
    }
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      toasts.replaceChildren();
      if (element('panel-notice').textContent) {
        element('panel-notice').textContent = '';
        hudWindows.syncWidget('menu');
      }
    }, encounterId || choiceId ? 9000 : 4200);
  }

  function syncMusic() {
    music.select(view.mode === 'playing' ? musicTrack(state) : 'menu');
  }

  function syncVolume() {
    music.setVolume(preferences.master * preferences.music / 10000 * musicBed);
  }

  function duckMusic(dt, speaking) {
    const target = speaking ? 0.58 : 1;
    const next = musicBed + (target - musicBed) * (1 - Math.exp(-dt / (speaking ? 0.16 : 0.45)));
    if (Math.abs(target - musicBed) < 0.001) return;
    musicBed = Math.abs(target - next) < 0.002 ? target : next;
    syncVolume();
  }

  function startMusic(event) {
    if (event.isTrusted) music.retry();
  }
  window.addEventListener('click', startMusic);
  window.addEventListener('keydown', startMusic);

  let clockDayNode = null;
  let clockTimeNode = null;
  function bindClockNodes() {
    const bolds = timePanel.firstElementChild?.querySelectorAll('b');
    clockDayNode = bolds?.[0] || null;
    clockTimeNode = bolds?.[1] || null;
  }
  bindClockNodes();

  function refreshStatus() {
    syncDevEventOdds();
    resources.forEach(syncResourceCounter);
    const { daily, reserve, status } = foodSecurity(state);
    const season = computeSeasonState(state.time.day);
    const diff = difficultyConfig(state);
    const seeds = state.world.berrySeeds || 0;
    const seasonTag = `${season.label} (${season.daysRemaining}d)`;
    const trend = recentFoodTrend(state);
    const mood = { steady: '', low: 'Low', critical: 'Critical', starving: 'Starving' }[status];
    const forecast = [
      daily ? `${daily.toFixed(1)} food/day · ${reserve.toFixed(1)}d stored` : '',
      trend === null ? '' : `Recent net ${trend > 0 ? '+' : ''}${trend}`,
      mood,
      `${diff.label} · ${seasonTag}${seeds ? ` · Seeds: ${seeds}` : ''}`,
    ].filter(Boolean).join(' · ');
    if (foodForecast.textContent !== forecast) {
      foodForecast.textContent = forecast;
      foodForecast.dataset.status = status;
      hudWindows.syncWidget('resources');
    }
    if (!foodFind.hidden && state.time.seconds >= foodFindUntil) foodFind.hidden = true;
    const { time, weather } = state;
    const wholeMinute = Math.floor(time.minutes);
    const visualKey = `${timePeriod(time.minutes)}|${weather.current}`;
    const speed = time.paused ? 0 : time.speed;
    syncMusic();

    // Rebuild the clock artwork only when the period or weather label changes.
    if (visualKey !== lastClockVisualKey) {
      lastClockVisualKey = visualKey;
      lastClockDay = time.day;
      lastClockMinute = wholeMinute;
      const clock = document.createElement('div');
      clock.innerHTML = timeBox(hudState());
      timePanel.firstElementChild.replaceWith(clock.firstElementChild);
      bindClockNodes();
      hudWindows.syncWidget('clock');
    } else if (wholeMinute !== lastClockMinute || time.day !== lastClockDay) {
      // Fast zero-reflow in-place text update on normal minute ticks.
      if (time.day !== lastClockDay) {
        lastClockDay = time.day;
        if (clockDayNode) clockDayNode.textContent = `Day ${time.day}`;
      }
      if (wholeMinute !== lastClockMinute) {
        lastClockMinute = wholeMinute;
        if (clockTimeNode) clockTimeNode.textContent = formatClockTime(wholeMinute);
      }
    }

    if (lastSpeed !== speed) {
      lastSpeed = speed;
      timePanel.querySelectorAll('[data-act="speed"]').forEach(button => {
        const active = Number(button.dataset.arg) === speed;
        button.setAttribute('aria-pressed', active);
        button.classList.toggle('g', active);
        button.classList.toggle('s', !active);
      });
    }
    const population = `${state.villagers.length}/${state.world.populationCapacity}`;
    if (population !== lastPopulation) {
      lastPopulation = population;
      const counter = counters.at(-1);
      counter.querySelector('span').firstChild.textContent = state.villagers.length;
      counter.querySelector('small').textContent = '/' + state.world.populationCapacity;
      counter.classList.toggle('low', state.villagers.length >= state.world.populationCapacity);
    }
    focusButton.disabled = !view.selectedVillager;
    if (menu === 'family' && world.gameplay) {
      const next = renderFamily();
      if (familyReadiness !== next) {
        familyReadiness = next;
        renderMenu();
      }
    } else familyReadiness = '';
    if (lastRevision !== world.gameplay?.revision) {
      lastRevision = world.gameplay?.revision;
      if (view.selectedVillager && !state.villagers.some(villager => villager.id === view.selectedVillager)) {
        view.selectedVillager = null;
        selection.replaceChildren();
        hudWindows.refresh();
      }
      if (menu === 'research') {
        if (renderedTechProgress === technologyPurchases(state)) syncResearchPanel();
        else renderMenu();
      } else if (['villagers', 'journal', 'buildings', 'collection', 'achievements'].includes(menu)) renderMenu();
    }
  }

  function portrait(villager, css) {
    const raw = assets.villager.svg({ config: {
      ...villager.appearance, name: villager.name, lifeStage: villager.lifeStage,
      expression: villagerPortraitExpression(villager),
    } });
    return img(villager.special?.golden ? recolorSvgToGold(raw) : raw, css);
  }

  function renderPager(page, totalPages, act) {
    if (totalPages <= 1) return '';
    return `<div class="pager-bar">
      <button type="button" class="gu-btn s pager-btn" data-act="${act}" data-arg="${Math.max(0, page - 1)}" ${page <= 0 ? 'disabled' : ''}>‹ Prev</button>
      <span class="pager-count">${page + 1} / ${totalPages}</span>
      <button type="button" class="gu-btn s pager-btn" data-act="${act}" data-arg="${Math.min(totalPages - 1, page + 1)}" ${page >= totalPages - 1 ? 'disabled' : ''}>Next ›</button>
    </div>`;
  }

  function renderNeedRow(key, tipLabel) {
    return `<div class="need-bar-item" data-need="${key}" data-tip="${tipLabel}" aria-label="${tipLabel}">
      ${NEED_ICONS[key]}
      <span class="need-bar-caption">${tipLabel} <b class="need-value"></b></span>
      <div class="need-bar-track" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" aria-label="${tipLabel}">
        <div class="need-bar-fill" data-tone="good" style="width:100%"></div>
      </div>
    </div>`;
  }

  function renderVillagers() {
    const selected = state.villagers.find(villager => villager.id === view.selectedVillager);
    const isHolding = Boolean(selected && selected.holdStillUntil > state.time.seconds);
    const preferences = { auto: 'Auto', gathering: 'Focus Gathering', building: 'Focus Building',
      research: 'Focus Research', healing: 'Focus Healing', rest: 'Rest / Idle' };
    const skillDetailsOpen = Boolean(content.querySelector('.villager-skill-details')?.open);
    const profileDetailsOpen = Boolean(content.querySelector('.profile-details')?.open);
    const family = selected?.relationships;
    const known = id => state.villagers.find(villager => villager.id === id)?.name;
    const familyText = family ? [
      known(family.partner) && `Partner ${known(family.partner)}`,
      family.parents?.map(known).filter(Boolean).length && `Parents ${family.parents.map(known).filter(Boolean).join(', ')}`,
      family.children?.length && `${family.children.length} ${family.children.length === 1 ? 'child' : 'children'}`,
    ].filter(Boolean).join(' · ') : '';
    const genetics = selected?.genetics;
    const inherited = genetics?.inherited ? inheritedAppearance(genetics) : null;
    const traitText = inherited ? `${inherited.hairColor.replaceAll('_', ' ')} hair · ${hasInheritedCurls(genetics) ? 'Curly' : 'Straight'} · Skin tone ${inherited.skinTone.at(-1)}` : '';
    const specialTags = selected ? [
      selected.special?.golden ? '<span class="villager-special-chip is-gold">★ Golden</span>' : '',
      selected.special?.champion ? '<span class="villager-special-chip is-champ">⚡ 10× Speed</span>' : '',
    ].filter(Boolean).join('') : '';
    const profile = selected ? `<div class="villager-card">
      <div class="villager-card-top">
        ${portrait(selected, 'portrait')}
        <div class="villager-card-meta">
          <div class="villager-card-head">
            <h3>${escape(selected.name)}</h3>
            <span class="villager-age-chip">${selected.sex === 'female' ? 'Female · ' : selected.sex === 'male' ? 'Male · ' : ''}<span id="villager-life-stage">${escape(selected.lifeStage)}</span> · <span id="villager-age">${selected.age}</span></span>
          </div>
          ${specialTags ? `<div class="villager-special-row">${specialTags}</div>` : ''}
          <p class="villager-task-line" id="villager-task"></p>
          <div class="villager-needs-bars" id="villager-needs" aria-label="Villager needs">
            ${renderNeedRow('health', 'Health')}
            ${renderNeedRow('hunger', 'Fed')}
            ${renderNeedRow('energy', 'Energy')}
          </div>
        </div>
      </div>
      <div id="villager-survival" class="villager-survival" hidden></div>
      ${selected.lifeStage !== 'baby' ? `<div class="villager-work-options">
        <label for="villager-work-preference">Work preference</label>
        <select class="gu-in" id="villager-work-preference" ${selected.lifeStage === 'baby' ? 'disabled' : ''}>
          ${Object.entries(preferences).map(([value, label]) =>
            `<option value="${value}" ${(selected.workPreference || 'auto') === value ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
      </div>` : ''}
      <div class="villager-actions-grid" aria-label="Villager actions">
        <button type="button" class="gu-btn g villager-act-btn" data-act="find-villager">Find on map</button>
        ${selected.lifeStage !== 'baby' ? `<button type="button" class="gu-btn s villager-act-btn" data-act="stop-work">Stop Work</button>
        <button type="button" class="gu-btn ${isHolding ? 'g' : 's'} villager-act-btn" id="btn-stop-moving" data-act="stop-moving">${isHolding ? 'Release Hold' : 'Hold Position'}</button>` : ''}
      </div>
      ${selected.lifeStage === 'adult' ? btn('Family House', { icon: 'love', v: 's', act: 'open', arg: 'family' }) : ''}
      ${selected.lifeStage !== 'baby' ? `<details class="profile-details" ${profileDetailsOpen ? 'open' : ''}>
      <summary>Skills &amp; traits</summary>
      <p class="villager-quirks">${(selected.quirks || []).map(quirk =>
        `<span data-tip="${escape(quirkBenefits[quirk])}">${escape(villagerQuirks[quirk])}</span>`).join(' · ')}</p>
      <div class="villager-skills-grid" aria-label="Skills">${Object.entries(villagerSkills).map(([key, skill]) => `
        <div class="villager-skill-pill" data-skill="${key}">
          <span class="skill-label">${skill.label}</span><b class="skill-rank" data-tier="0"></b>
          <progress class="villager-skill-progress" max="1" value="0" aria-label="${skill.label} XP progress"></progress>
        </div>`).join('')}</div>
      <details class="villager-skill-details" ${skillDetailsOpen ? 'open' : ''}>
        <summary>Compare ranks</summary>
        ${Object.entries(villagerSkills).map(([key, skill]) => `<div data-skill-details="${key}"><b>${skill.label}</b><p></p></div>`).join('')}
      </details></details>` : ''}
      ${familyText ? `<div class="villager-children-row"><span class="villager-children">${escape(familyText)}</span></div>` : ''}
      ${traitText ? `<div class="villager-children-row"><span class="villager-children">Inherited traits · ${escape(traitText)}</span></div>` : ''}
    </div>` : '';

    const perPage = 6;
    const totalPages = Math.max(1, Math.ceil(state.villagers.length / perPage));
    villagerPage = Math.max(0, Math.min(totalPages - 1, villagerPage));
    const slice = state.villagers.slice(villagerPage * perPage, villagerPage * perPage + perPage);

    return profile + `<div class="entries villager-roster">${slice.map(villager =>
      `<button class="gu-btn s entry${villager.illness ? ' is-sick' : ''}${villager.special?.golden ? ' is-golden' : ''}" data-villager="${villager.id}" aria-pressed="${selected === villager}">
      ${portrait(villager, 'thumb')}<span>${escape(villager.name)}${villager.special?.golden ? ' ★' : ''}
      <small class="villager-roster-status"></small></span></button>`).join('')}</div>${renderPager(villagerPage, totalPages, 'vil-page')}`;
  }

  function needsResearchHut() {
    return !state.buildings.some(site => site.type === 'research_hut' && site.state === 'completed');
  }

  function renderBuildings() {
    const buildableList = assets.buildings.filter(b => Boolean(construction[b.type]))
      .sort((a, b) => Number(b.type === 'research_hut') - Number(a.type === 'research_hut'));
    const list = buildingFilter === 'buildable' ? buildableList : assets.buildings;
    if (!list.some(b => b.type === buildingType)) {
      buildingType = list[0].type;
      const states = list[0].states;
      buildingState = states.completed ? 'completed' : Object.keys(states)[0];
    }
    const definition = list.find(b => b.type === buildingType) || list[0];
    const stateKeys = Object.keys(definition.states);
    if (!definition.states[buildingState]) {
      buildingState = definition.states.completed ? 'completed' : stateKeys[0];
    }
    const asset = definition.states[buildingState];
    const cost = construction[definition.type];
    const canAfford = cost ? world.resources.canAfford(cost) : false;
    const lock = buildingRequirement(state, definition.type);
    const needsCampfire = !state.worldFlags.light_campfire;
    const priority = !needsCampfire && buildingFilter === 'buildable' && needsResearchHut()
      ? (state.buildings.some(site => site.type === 'research_hut') ? 'Finish first' : 'Build first')
      : '';

    const sitesPerPage = 4;
    const totalSitePages = Math.max(1, Math.ceil(state.buildings.length / sitesPerPage));
    buildingSitePage = Math.max(0, Math.min(totalSitePages - 1, buildingSitePage));
    const siteSlice = state.buildings.slice(buildingSitePage * sitesPerPage, buildingSitePage * sitesPerPage + sitesPerPage);

    return `${needsCampfire ? `<section class="compact-card">
      <h3 class="gu-h">Light the Campfire First</h3>
      <p class="compact-desc">Gather ${landmarks.light_campfire.cost.wood} Wood, then drop an adult on the stone ring to unlock construction.</p>
      ${btn('Show Campfire', { icon: 'work', v: 'g', act: 'pan-campfire' })}
    </section>` : ''}
    <div class="compact-toolbar">
      <div class="compact-tabs" role="tablist">
        <button type="button" class="gu-btn ${buildingFilter === 'buildable' ? 'g' : 's'} compact-tab" data-act="bld-filter" data-arg="buildable">Build (${buildableList.length})</button>
        <button type="button" class="gu-btn ${buildingFilter === 'all' ? 'g' : 's'} compact-tab" data-act="bld-filter" data-arg="all">Gallery (${assets.buildings.length})</button>
        <button type="button" class="gu-btn ${view.pathMode ? 'p' : 's'} compact-tab" data-act="toggle-path" ${needsCampfire ? 'disabled' : ''}>${view.pathMode ? 'Exit Path' : 'Path (1W)'}</button>
      </div>
      <span class="compact-meta-badge">Sites: ${state.buildings.length}</span>
    </div>
    <div class="compact-card bld-card">
      <div class="bld-card-top">
        <div class="bld-preview-box">${img(asset.svg(), 'bld-thumb')}</div>
        <div class="bld-card-meta">
          <div class="bld-card-head">
            <h3>${escape(definition.name)}</h3>
            ${priority && definition.type === 'research_hut'
              ? `<span class="compact-chip bld-priority">${priority}</span>`
              : `<span class="compact-chip">${asset.footprint.width}×${asset.footprint.height}</span>`}
          </div>
          <p class="compact-desc">${escape(buildingRules[definition.type]?.effect || 'Restore this landmark on the island.')}</p>
          ${buildingRules[definition.type]?.storage ? `<p class="compact-desc">Capacity: +${costLabel(storageBonus(assets, definition.type))}</p>` : ''}
          ${definition.type === 'fishing_dock' ? '<p class="compact-desc">Coast only. The preview turns the pier toward open water.</p>'
            : definition.type === 'farm_building' ? '<p class="compact-desc">Place within 12 tiles of the farm plots.</p>' : ''}
          ${buildingFilter === 'all' ? `<div class="bld-state-pills">${stateKeys.map(key =>
            `<button type="button" class="state-chip ${key === buildingState ? 'is-active' : ''}" data-act="bld-state" data-arg="${key}">${escape(key)}</button>`).join('')}</div>
          ` : ''}
        </div>
      </div>
      <div class="bld-card-foot">
        <span class="compact-cost ${cost && !canAfford ? 'is-short' : ''}">${cost ? costLabel(cost) : 'Fixed landmark'}</span>
        ${cost && !lock ? `<button class="gu-btn ${canAfford ? 'p' : 's'} compact-cta" type="button" data-placement="${definition.type}">${ic('build', 14)} Place</button>` : ''}
      </div>
      ${cost && lock ? `<p class="compact-desc">${escape(lock)}</p>` : ''}
      ${definition.type === 'farm_building' && state.crops.length ? btn('Manage plots', { v: 's', act: 'open', arg: 'farm' }) : ''}
    </div>
    <div class="bld-picker-grid">${list.map(b => `
      <button type="button" class="gu-btn ${b.type === definition.type ? 'g' : 's'} bld-pick-btn" data-act="bld-select" data-arg="${b.type}">
        <span class="bld-pick-name">${escape(b.name)}</span>
        ${priority && b.type === 'research_hut' && definition.type !== b.type ? `<small class="bld-pick-tag bld-priority">${priority}</small>`
          : construction[b.type] ? `<small class="bld-pick-tag">${buildingRequirement(state, b.type) ? 'Locked' : `${construction[b.type].wood}W · ${construction[b.type].stone}S`}</small>` : '<small class="bld-pick-tag">Landmark</small>'}
      </button>`).join('')}</div>
    ${state.buildings.length ? `<div class="compact-section-head">Active sites</div>
      <div class="site-pills">${siteSlice.map(site => {
        const name = assets.buildings.find(b => b.type === site.type)?.name || site.type;
        const pct = site.progress * 25;
        return `<button type="button" class="gu-btn s site-pill ${pct === 100 ? 'is-done' : ''}" data-act="open-site" data-arg="${site.id}"><span>${escape(name)}</span><b>${pct}%</b></button>`;
      }).join('')}</div>${renderPager(buildingSitePage, totalSitePages, 'bld-site-page')}` : ''}`;
  }

  function plotStage(crop) {
    if (crop.stage === 3) return 'Ready to harvest';
    if (crop.stage === 0) return 'Ready to plant';
    return crop.growthAt > state.time.seconds ? `Growing · ${Math.ceil(crop.growthAt - state.time.seconds)}s` : 'Ready to tend';
  }

  function farmControls() {
    if (!state.crops.length) return '<p>Restore the freshwater spring to prepare the farm plots.</p>';
    const seeds = state.world.berrySeeds || 0;
    return `<p class="compact-desc">Changes apply on the next planting. Berry Seeds stored: <b>${seeds}</b> (farmed berries yield less, but regrow).</p><div class="plot-list">${state.crops.map((crop, index) => {
      const plan = crop.plannedCrop || crop.cropType;
      const served = nearbyBuilding(state, 'farm_building', crop.tile, economy.farmRange);
      const stage = plotStage(crop);
      return `<label class="plot-choice"><span><b>Plot ${index + 1}</b><small>${stage}${served ? ' · Farm support' : ''}</small></span>
        <select class="gu-in" data-crop-plan="${crop.id}" aria-label="Next crop for plot ${index + 1}">${Object.entries(economy.crops)
          .map(([id, config]) => `<option value="${id}" ${id === plan ? 'selected' : ''}>${id[0].toUpperCase() + id.slice(1)} · ${config.label}</option>`).join('')}</select></label>`;
    }).join('')}</div>`;
  }

  function renderSite() {
    const site = state.buildings.find(item => item.id === activeSiteId);
    if (!site) return '<p>This building is unavailable.</p>';
    const definition = assets.buildings.find(item => item.type === site.type);
    const workers = state.villagers.filter(member => member.work?.ref.id === site.id || member.work?.serviceId === site.id);
    const complete = site.state === 'completed';
    let actions = '';
    if (complete && ['house', 'family_house'].includes(site.type)) {
      const rest = buildingPoints(world, site).filter(point => walkable(world.collision, point));
      actions = `<p>${rest.length} reachable rest ${rest.length === 1 ? 'spot' : 'spots'}</p>`;
      if (site.type === 'family_house') actions += btn('Family planning', { v: 's', act: 'open', arg: 'family' });
    }
    if (complete && site.type === 'farm_building') actions = farmControls();
    if (complete && site.type === 'collection_hut') {
      actions = world.gameplay.collectionMilestones().map(item => `<p>${collectionTabs.find(([key]) => key === item.category)?.[1]}
        <b>${item.discoveries}/${item.goal}</b> · ${item.claimed ? 'Reward claimed' : '5 Tech Points at completion'}</p>`).join('')
        + btn('Collection Book', { v: 's', act: 'open', arg: 'collection' });
    }
    if (complete && ['school', 'healing_hut'].includes(site.type)) {
      const school = site.type === 'school';
      const adults = state.villagers.filter(member => ['adult', 'elder'].includes(member.lifeStage) && !member.illness
        && (!school || Object.keys(villagerSkills).some(skill => skillProgress(member, skill).tier >= 1)));
      const recipients = state.villagers.filter(member => member.lifeStage !== 'baby'
        && (school || member.illness || member.needs.health < 75));
      const options = list => list.map(member => `<option value="${member.id}">${escape(member.name)}</option>`).join('');
      actions = `<form id="building-service" data-kind="${site.type}" class="building-service">
        <label>${school ? 'Teacher' : 'Healer'}<select name="worker" class="gu-in" required><option value="">Choose…</option>${options(adults)}</select></label>
        <label>${school ? 'Learner' : 'Patient'}<select name="recipient" class="gu-in" required><option value="">Choose…</option>${options(recipients)}</select></label>
        ${school ? `<label>Skill<select name="skill" class="gu-in">${Object.entries(villagerSkills).map(([id, skill]) =>
          `<option value="${id}">${skill.label}</option>`).join('')}</select></label>` : ''}
        <button class="gu-btn g" type="submit">${school ? 'Start Lesson' : 'Start Treatment'}</button>
        <p id="service-progress"></p>
      </form>`;
    }
    if (site.type === 'research_hut' && complete) {
      actions = '<p id="site-research-summary"></p>';
    }
    if (buildingRules[site.type]?.storage) {
      actions = `<p class="compact-desc">Capacity ${complete ? 'added' : 'on completion'}: +${costLabel(storageBonus(assets, site.type))}</p>`;
    }
    if (site.type === 'animal_pen' && complete && world.gameplay) {
      const inside = world.gameplay.penAnimals(site.id);
      const cap = BALANCE_CONFIG.animals.penCapacity;
      const pool = state.animalEcology?.wildPool || {};
      const speciesRows = Object.entries(BALANCE_CONFIG.animals.huntable).filter(([key]) => key !== 'crab').map(([key, cfg]) => {
        const countInPen = inside.filter(a => a.assetId === `wildlife_${key}`).length;
        const wildLeft = pool[key] ?? 0;
        const canCapture = inside.length < cap && wildLeft > 0;
        const canBreed = inside.length < cap && countInPen >= 2 && state.resources.food >= cfg.breedFood && !((site.breedReadyAt || 0) > state.time.seconds);
        return `<div class="pen-species-row">
          <span><b>${cfg.label}</b> · In pen: ${countInPen} · Wild: ${wildLeft}</span>
          <div class="row">
            <button type="button" class="gu-btn s" data-act="pen-capture" data-arg="${site.id}:${key}" ${!canCapture ? 'disabled' : ''}>Shelter Wild</button>
            <button type="button" class="gu-btn ${canBreed ? 'p' : 's'}" data-act="pen-breed" data-arg="${site.id}:${key}" ${!canBreed ? 'disabled' : ''}>Breed (${cfg.breedFood}F)</button>
          </div>
        </div>`;
      }).join('');
      const animalList = inside.length ? inside.map(animal => {
        const asset = assets.registry.get(animal.assetId);
        return `<div class="pen-animal-row">
          <span>${escape(asset?.name || animal.assetId)} <small>(Safe · 0 upkeep)</small></span>
          <button type="button" class="gu-btn s" data-act="pen-release" data-arg="${site.id}:${animal.id}">Take Out</button>
        </div>`;
      }).join('') : '<p class="compact-desc">No animals sheltered yet. Shelter wild pairs to breed them safely.</p>';
      actions = `<div class="pen-panel">
        <p class="compact-desc">Sheltered: <b>${inside.length}/${cap}</b> · 0 Food upkeep · Cannot be hunted inside pen.</p>
        ${speciesRows}
        <div class="pen-list">${animalList}</div>
      </div>`;
    }
    return `<div class="compact-card building-detail">
      <div class="bld-card-top"><div class="bld-preview-box">${img(definition.states[site.state].svg(), 'bld-thumb')}</div>
      <div class="bld-card-meta"><h3>${escape(definition.name)}</h3><p id="site-build-progress">${complete ? 'Complete' : (site.progress * 25) + '% built'}</p>
      <p>${escape(buildingRules[site.type].effect)}</p></div></div>
      ${!complete ? `<p><b id="site-builder-count">${workers.length}</b>/2 builders · ${escape(costLabel(construction[site.type]))} committed</p>` : ''}
      ${renderSiteActions(site)}
      ${actions}</div>`;
  }

  function renderSiteActions(site) {
    const refundRate = destroyRefundRate(state);
    const refund = Object.fromEntries(Object.entries(construction[site.type])
      .map(([resource, amount]) => [resource, Math.floor(amount * refundRate)]).filter(([, amount]) => amount > 0));
    const label = refundRate > 0 ? `Demolish (up to ${costLabel(refund)})` : 'Demolish (0% refund)';
    return `<div class="row site-manage-actions">
      <button type="button" class="gu-btn s" data-act="move-site" data-arg="${site.id}">Move (Free)</button>
      <button type="button" class="gu-btn d" data-act="destroy-site" data-arg="${site.id}">${escape(label)}</button>
    </div>`;
  }

  function renderFeatureSiteActions() {
    const site = state.buildings.find(item => item.id === featureSiteId && item.state === 'completed');
    if (!site || buildingFeatureMenus[site.type] !== menu) return '';
    const { name } = assets.buildings.find(definition => definition.type === site.type);
    return `<details class="compact-card profile-details" data-manage-site="${site.id}">
      <summary>Manage ${escape(name)}</summary>
      ${renderSiteActions(site)}
    </details>`;
  }

  function renderResearch() {
    renderedTechProgress = technologyPurchases(state);
    return `<div class="compact-toolbar">
      <span class="compact-meta-badge">${ic('knowledge', 14)} <b data-tech-balance>${state.resources.knowledge}</b> Tech Points</span>
      <span class="compact-chip">${renderedTechProgress} / 12 upgrades</span>
    </div>
    <div class="research-grid">${Object.entries(technologies).map(([id, branch]) => {
      const level = technologyLevel(state, id);
      const current = branch.levels[level - 1];
      const next = branch.levels[level];
      const issue = next && technologyIssue(state, id, level + 1);
      return `<section class="research-tile" data-tech-branch="${id}">
        <div class="research-tile-head"><span class="research-tile-icon">${ic(branch.icon, 16)}</span>
          <b>${branch.name}</b><span class="tech-levels" role="img" aria-label="${technologyNames[level - 1]}, Level ${level} of 3">
            ${technologyNumerals.map((number, index) => `<span class="${index < level ? 'is-earned' : ''}">${number}</span>`).join('')}
          </span>
        </div>
        <p class="compact-desc"><strong>${current.title}</strong> ? ${current.benefit}</p>
        ${next ? `<details class="tech-details" data-technology="${id}" ${expandedTech.has(id) ? 'open' : ''}>
          <summary>${next.title}</summary><p class="compact-desc">${next.benefit}</p>
        </details>
        <p id="tech-issue-${id}" data-tech-issue class="compact-desc" ${issue ? '' : 'hidden'}>${escape(issue || '')}</p>
        <div class="research-tile-foot"><button type="button" class="gu-btn ${issue ? 's' : 'p'} compact-cta"
          data-act="research" data-arg="${id}" data-level="${level + 1}" aria-label="Upgrade ${branch.name} to ${technologyNumerals[level]} for ${next.cost} Tech Points"
          aria-describedby="tech-issue-${id}" ${issue ? 'disabled' : ''}>Upgrade ${technologyNumerals[level]} ? ${next.cost} TP</button></div>`
        : '<div class="research-tile-foot"><span class="status-pill is-done">Fully developed</span></div>'}
      </section>`;
    }).join('')}</div>
    <p data-tech-production class="compact-footnote">${researchInstruction()}</p>
    ${state.buildings.some(site => site.type === 'research_hut') ? '' : btn('Build Research Hut', { act: 'open-research-build' })}`;
  }

  function researchInstruction() {
    return state.buildings.some(site => site.type === 'research_hut' && site.state === 'completed')
      ? 'Assign an adult to the Research Hut to earn Tech Points.'
      : 'Complete a Research Hut to begin earning Tech Points.';
  }

  function syncResearchPanel() {
    const balance = panel.querySelector('[data-tech-balance]');
    if (!balance) return;
    balance.textContent = state.resources.knowledge;
    for (const button of panel.querySelectorAll('[data-level][data-act="research"]')) {
      const issue = technologyIssue(state, button.dataset.arg, Number(button.dataset.level));
      const message = button.closest('.research-tile').querySelector('[data-tech-issue]');
      button.disabled = Boolean(issue);
      button.classList.toggle('p', !issue);
      button.classList.toggle('s', Boolean(issue));
      message.textContent = issue || '';
      message.hidden = !issue;
    }
  }

  function renderBook() {
    const issue = collectionHutIssue(state);
    const foundation = issue && state.buildings.find(site => site.type === 'collection_hut');
    const teaser = issue && state.activeCollectibles[0];
    const unlock = issue ? `<section class="compact-card">
      <p class="compact-desc">${issue}${state.worldFlags.light_campfire ? '' : ' Light the campfire to unlock the building.'}</p>
      <div class="gu-row">
        ${foundation ? btn('View Foundation', { icon: 'build', v: 's', act: 'open-site', arg: foundation.id })
          : btn('Build Collection Hut', { icon: 'build', v: 's', act: 'open-collection-build' })}
        ${teaser ? btn('Show Shell', { icon: 'discovery', v: 's', act: 'pan-teaser' }) : ''}
      </div>
    </section>` : '';
    const totalDiscovered = assets.collectibles.filter(c => state.collectionProgress[c.id]?.discovered).length;
    const totalCount = assets.collectibles.length;
    const items = assets.collectibles.filter(c => c.category === collectionTab);
    if (!collectionDetail || !items.some(c => c.id === collectionDetail)) {
      collectionDetail = items[0]?.id || null;
    }
    const selected = items.find(c => c.id === collectionDetail) || items[0];
    const progressEntry = selected ? state.collectionProgress[selected.id] : null;
    const isFound = Boolean(progressEntry?.discovered);
    const pct = Math.round((totalDiscovered / Math.max(1, totalCount)) * 100);

    return `${unlock}<div class="compact-toolbar">
      <div class="col-tabs" role="tablist">${collectionTabs.map(([id, label]) => {
        const catItems = assets.collectibles.filter(c => c.category === id);
        const catFound = catItems.filter(c => state.collectionProgress[c.id]?.discovered).length;
        return `<button type="button" class="gu-btn ${collectionTab === id ? 'g' : 's'} compact-tab col-tab-btn" data-act="coltab" data-arg="${id}">${label} <small>${catFound}/${catItems.length}</small></button>`;
      }).join('')}</div>
    </div>
    <div class="compact-meter-row">
      <span class="compact-chip">${ic('discovery', 13)} ${totalDiscovered} / ${totalCount}</span>
      <div class="need-bar-track compact-meter"><div class="need-bar-fill" data-tone="${pct >= 80 ? 'good' : pct >= 40 ? 'warn' : 'low'}" style="width:${pct}%"></div></div>
      <span class="compact-chip">${pct}%</span>
    </div>
    <div class="compact-card col-grid-card">
      <div class="col-slot-grid">${items.map(item => {
        const found = Boolean(state.collectionProgress[item.id]?.discovered);
        const active = item.id === selected?.id;
        return `<button type="button" class="col-slot rarity-${item.rarity} ${found ? 'is-found' : 'is-hidden'} ${active ? 'is-selected' : ''}" data-act="colsel" data-arg="${item.id}" data-tip="${found ? escape(item.name) : 'Undiscovered'}">
          ${img(item.svg({ state: found ? 'normal' : 'undiscovered' }), 'col-sprite')}
        </button>`;
      }).join('')}</div>
    </div>
    ${selected ? `<div class="compact-card col-detail-card">
      <div class="col-detail-icon rarity-${selected.rarity}">${img(selected.svg({ state: isFound ? 'normal' : 'undiscovered' }), 'col-detail-sprite')}</div>
      <div class="col-detail-meta">
        <div class="bld-card-head">
          <h3>${isFound ? escape(selected.name) : 'Undiscovered Find'}</h3>
          <span class="compact-chip rarity-chip-${selected.rarity}">${escape(selected.rarity)}</span>
        </div>
        <p class="compact-desc">${isFound ? escape(selected.description) : issue ? '' : 'Drop a villager onto a sparkle to discover this item.'}</p>
        <p class="compact-footnote">${isFound
          ? `Zone: ${escape((selected.spawn.zoneTags?.[0] || 'island').replaceAll('_', ' '))} · Day ${progressEntry.firstDiscoveredAt ?? '—'} · Found ×${progressEntry.discoveryCount}`
          : `Habitat hint: ${escape((selected.spawn.zoneTags?.[0] || 'island').replaceAll('_', ' '))}`}</p>
      </div>
    </div>` : ''}`;
  }

  function renderAchievements() {
    const milestoneStates = ACHIEVEMENT_DEFS.map(def => ({ ...def, ...def.eval(world) }));
    const challengeStates = CHALLENGE_DEFS.map(def => ({ ...def, ...def.eval(world) }));
    const doneMilestones = milestoneStates.filter(c => c.done).length;
    const doneChallenges = challengeStates.filter(c => c.done).length;

    const toolbar = `<div class="compact-toolbar">
      <div class="compact-tabs" role="tablist">
        <button type="button" class="gu-btn ${achTab === 'milestones' ? 'g' : 's'} compact-tab" data-act="ach-tab" data-arg="milestones">Milestones (${doneMilestones}/${milestoneStates.length})</button>
        <button type="button" class="gu-btn ${achTab === 'challenges' ? 'g' : 's'} compact-tab" data-act="ach-tab" data-arg="challenges">Challenges (${doneChallenges}/${challengeStates.length})</button>
      </div>
      <span class="compact-chip">${ic('trophy', 12)} ${doneMilestones + doneChallenges}/${milestoneStates.length + challengeStates.length}</span>
    </div>`;

    if (achTab === 'challenges') {
      const goldenVillager = state.villagers.find(v => v.special?.golden);
      const champion = state.villagers.find(v => v.id === state.challenges?.championVillagerId || v.special?.champion);
      return `${toolbar}
      <div class="compact-card challenge-list">${challengeStates.map(ch => {
        const pct = Math.round((ch.current / Math.max(1, ch.goal)) * 100);
        let rewardUi = `<span class="challenge-reward-tag">Reward: ${escape(ch.reward)}</span>`;
        if (ch.id === 'challenge_lone_survivor' && ch.done) {
          rewardUi = `<span class="challenge-reward-tag is-claimed">★ Golden Skin Active${goldenVillager ? `: ${escape(goldenVillager.name)}` : ''}</span>`;
        } else if (ch.id === 'challenge_speedrun' && ch.done) {
          if (champion) {
            rewardUi = `<span class="challenge-reward-tag is-claimed">⚡ Champion: ${escape(champion.name)} (Max Stats · 10× Speed)</span>`;
          } else if (state.villagers.length) {
            rewardUi = `<div class="champion-picker-row">
              <select id="champion-select" class="champion-select" aria-label="Choose villager to promote">${state.villagers.map(v =>
                `<option value="${v.id}">${escape(v.name)} (${escape(v.lifeStage)})</option>`).join('')}</select>
              <button type="button" class="gu-btn g compact-mini-btn" data-act="promote-champion">Promote 10×</button>
            </div>`;
          }
        } else if (ch.id === 'challenge_flawless_century' && ch.done) {
          rewardUi = `<span class="challenge-reward-tag is-claimed">✓ Dev Mode Permanently Unlocked</span>`;
        }
        const statusChip = ch.done ? 'Unlocked' : ch.failed ? 'Failed' : `${ch.current}/${ch.goal}`;
        return `<div class="challenge-card ${ch.done ? 'is-done' : ch.failed ? 'is-failed' : ''}">
          <div class="ach-tile-head">
            <span class="ach-tile-icon">${ic(ch.icon, 16)}</span>
            <b>${escape(ch.title)}</b>
            <span class="compact-chip ${ch.done ? 'is-done' : ''}">${statusChip}</span>
          </div>
          <p class="compact-desc">${escape(ch.desc)}</p>
          <div class="need-bar-track ach-bar"><div class="need-bar-fill" data-tone="${ch.done ? 'good' : ch.failed ? 'low' : pct >= 40 ? 'warn' : 'low'}" style="width:${pct}%"></div></div>
          ${rewardUi}
        </div>`;
      }).join('')}</div>`;
    }

    const perPage = 6;
    const totalPages = Math.max(1, Math.ceil(milestoneStates.length / perPage));
    achPage = Math.max(0, Math.min(totalPages - 1, achPage));
    const slice = milestoneStates.slice(achPage * perPage, achPage * perPage + perPage);

    return `${toolbar}
    <div class="compact-card ach-grid-card">
      <div class="ach-grid">${slice.map(card => {
        const pct = Math.round((card.current / Math.max(1, card.goal)) * 100);
        return `<div class="ach-tile ${card.done ? 'is-done' : ''}">
          <div class="ach-tile-head">
            <span class="ach-tile-icon">${ic(card.icon, 16)}</span>
            <b>${escape(card.title)}</b>
            <span class="compact-chip ${card.done ? 'is-done' : ''}">${card.done ? 'Done' : `${card.current}/${card.goal}`}</span>
          </div>
          <p class="compact-desc">${escape(card.desc)}</p>
          <div class="need-bar-track ach-bar"><div class="need-bar-fill" data-tone="${card.done ? 'good' : pct >= 40 ? 'warn' : 'low'}" style="width:${pct}%"></div></div>
        </div>`;
      }).join('')}</div>
    </div>${renderPager(achPage, totalPages, 'ach-page')}`;
  }

  function renderJournal() {
    const entries = Object.entries(landmarks);
    const perPage = 4;
    const totalPages = Math.max(1, Math.ceil(entries.length / perPage));
    journalPage = Math.max(0, Math.min(totalPages - 1, journalPage));
    const slice = entries.slice(journalPage * perPage, journalPage * perPage + perPage);
    const doneCount = entries.filter(([id]) => state.worldFlags[id]).length;
    const events = state.islandEvents;
    const history = events?.history ?? [];
    const tabs = `<div class="compact-toolbar">
      ${btn('Landmarks', { icon: 'book', v: journalTab === 'landmarks' ? 'g' : 's', act: 'jrn-tab', arg: 'landmarks' })}
      ${btn('Island Events', { icon: 'info', v: journalTab === 'events' ? 'g' : 's', act: 'jrn-tab', arg: 'events' })}
    </div>`;
    if (journalTab === 'events') {
      const pages = Math.max(1, Math.ceil(history.length / perPage));
      eventPage = Math.min(Math.max(0, eventPage), pages - 1);
      const entries = history.slice(eventPage * perPage, (eventPage + 1) * perPage);
      return `${tabs}<div class="compact-card journal-list">
        ${events?.encounter ? `<div class="journal-row">${btn('Locate Shoreline Find', { icon: 'curious', v: 's', act: 'pan-encounter' })}</div>` : ''}
        ${events?.decision ? `<div class="journal-row">${btn('Review Damp Food', { icon: 'info', v: 'g',
          act: 'review-island-event', arg: events.decision.id })}</div>` : ''}
        ${events?.storm ? `<div class="journal-row"><b>${events.storm.phase === 'warning' ? 'Storm approaching' : 'Storm in progress'}</b>
          <p class="compact-desc">Shelter villagers at the camp or a finished home.</p></div>` : ''}
        ${history.length ? '' : '<p class="compact-desc">No island events recorded yet.</p>'}
        ${entries.map(entry => `<div class="journal-row"><b>Day ${Number(entry.day)} · ${escape(entry.title)}</b>
          <p class="compact-desc">${escape(entry.detail)}</p></div>`).join('')}
      </div>${renderPager(eventPage, pages, 'event-page')}`;
    }

    return `${tabs}<div class="compact-toolbar">
      <span class="compact-meta-badge">${ic('book', 14)} Landmarks: <b>${doneCount} / ${entries.length}</b></span>
      <button type="button" class="gu-btn s compact-mini-btn" data-act="open" data-arg="guide">${ic('curious', 12)} Field Guide</button>
    </div>
    <div class="compact-card journal-list">${slice.map(([id, puzzle]) => `
      <div class="journal-row ${state.worldFlags[id] ? 'is-done' : ''}">
        <div class="bld-card-head">
          <b>${escape(puzzle.label)}</b>
          <div class="journal-row-actions">
            <button type="button" class="gu-btn s compact-mini-btn" data-act="pan-landmark" data-arg="${id}" data-tip="Pan camera to this landmark">Locate</button>
            <span class="compact-chip ${state.worldFlags[id] ? 'is-done' : ''}">${state.worldFlags[id] ? 'Done' : 'Open'}</span>
          </div>
        </div>
        <p class="compact-desc">${state.worldFlags[id] ? 'Completed' : escape(puzzle.hint)}</p>
      </div>`).join('')}</div>${renderPager(journalPage, totalPages, 'jrn-page')}`;
  }

  function renderGuide() {
    const active = FEATURE_GUIDE_MAP[guideId] || FEATURE_GUIDES[0];
    const target = active.resolveTarget?.(world);
    return `<label class="guide-topic-select" for="guide-topic">Topic
      <select class="gu-in" id="guide-topic">${FEATURE_GUIDES.map(item =>
        `<option value="${item.id}" ${item.id === active.id ? 'selected' : ''}>${escape(item.title)}</option>`).join('')}</select>
    </label>
    <div class="compact-card guide-detail-card">
      <p class="compact-desc">${escape(active.summary)}</p>
      <ol class="guide-steps-list">${active.steps.map(step => `<li>${escape(step)}</li>`).join('')}</ol>
      <div class="gu-row">
        ${target ? btn('Show on map', { v: 'g', act: 'guide-locate', arg: active.id }) : ''}
        ${active.id === 'basics' ? btn('Replay intro', { v: 's', act: 'replay-intro' }) : ''}
      </div>
      <details class="profile-details"><summary>Tip</summary><p>${escape(active.actionHint)}</p></details>
    </div>`;
  }

  function refreshQuestTracker() {
    if (!questTracker) return;
    const active = getActiveChapter(world);
    const sick = state.villagers.filter(v => v.illness || v.needs.health < 55)
      .sort((a, b) => a.needs.health - b.needs.health);
    const { status: foodStatus } = foodSecurity(state);
    const lowFood = state.villagers.length > 0 && foodStatus !== 'steady';
    const untendedGrave = (state.graves || []).find(g => !g.tendedCount);
    const sig = [
      active.chapter.id,
      active.completedCount,
      active.steps.map(s => `${s.done}:${s.progress}`).join(','),
      sick.map(v => `${v.id}:${Math.ceil(v.needs.health)}`).join(','),
      lowFood ? state.resources.food : '',
      untendedGrave?.id || '',
    ].join('|');
    if (sig === lastQuestSignature) return;
    lastQuestSignature = sig;

    let alertHtml = '';
    if (sick.length) {
      const worst = sick[0];
      const hp = Math.max(1, Math.ceil(worst.needs.health));
      alertHtml = `<div class="quest-alert is-danger">
        <span class="quest-alert-text">${ic('sick', 13)}<b>${escape(worst.name)} is sick (${hp}% HP)!</b>${sick.length > 1 ? ` +${sick.length - 1}` : ''}</span>
        <button type="button" class="gu-btn d quest-mini-btn" data-act="pan-sick" data-arg="${worst.id}" data-tip="Pan to sick villager">Locate</button>
      </div>`;
    } else if (lowFood) {
      alertHtml = `<div class="quest-alert ${foodIsUrgent(foodStatus) ? 'is-danger' : 'is-warn'}">
        <span class="quest-alert-text">${ic('warn', 13)}<b>${foodStatus === 'starving' ? 'Villagers are starving' : foodIsUrgent(foodStatus) ? 'Critical food reserve' : 'Low food reserve'} (${state.resources.food})</b></span>
        <button type="button" class="gu-btn g quest-mini-btn" data-act="pan-food" data-tip="Pan to nearest food source">Find Food</button>
      </div>`;
    } else if (untendedGrave) {
      alertHtml = `<div class="quest-alert is-memorial">
        <span class="quest-alert-text">${ic('info', 13)}<b>${escape(untendedGrave.name)}'s memorial awaits respects</b></span>
        <button type="button" class="gu-btn s quest-mini-btn" data-act="pan-grave" data-arg="${untendedGrave.id}" data-tip="Pan to memorial cairn">Locate</button>
      </div>`;
    }

    questTracker.innerHTML = `<div class="quest-head">
        <b class="quest-title">${escape(active.chapter.shortTitle)}</b>
        <div class="quest-head-btns">
          <button type="button" class="gu-btn g quest-mini-btn" data-act="pan-objective" data-tip="Pan camera to where to act next">Show Me</button>
          <button type="button" class="gu-btn s quest-mini-btn" data-act="open-guide" data-arg="${active.chapter.guideId}" data-tip="Open step-by-step feature guide">Guide</button>
        </div>
      </div>
      <div class="quest-steps">${active.steps.filter(step => !step.done).map(step =>
        `<span class="quest-step-chip">${escape(step.label)} <b>${escape(step.progress)}</b></span>`
      ).join('')}</div>
      ${alertHtml}`;
    hudWindows.syncWidget('quest');
  }

  function renderSettings() {
    return `${renderPreferences(preferences, actions.fullscreenSupported)}
    <div class="gu-div"></div>
    <section class="gu-col" aria-labelledby="hud-settings-title">
      <h3 id="hud-settings-title" class="gu-h">HUD &amp; Guides</h3>
      <p class="desktop-hud-help">Drag a HUD header to move it. Drag a corner to resize.</p>
      <div class="gu-row">
        ${btn('Reset HUD layout', { v: 's', act: 'reset-hud' })}
        ${btn('Field Guide', { icon: 'curious', v: 's', act: 'open', arg: 'guide' })}
        ${btn('Island Journal', { icon: 'book', v: 's', act: 'open', arg: 'journal' })}
      </div>
    </section>
    <div class="gu-div"></div>
    ${btn('Notifications & Events', { icon: 'info', v: 's', act: 'open', arg: 'notifications' })}`;
  }

  function renderNotifications() {
    if (!notes.length) return '<div class="gu-empty">No notifications yet.</div>';
    const ordered = [...notes].reverse();
    const perPage = 5;
    const totalPages = Math.max(1, Math.ceil(ordered.length / perPage));
    notesPage = Math.max(0, Math.min(totalPages - 1, notesPage));
    const slice = ordered.slice(notesPage * perPage, notesPage * perPage + perPage);
    return `<div class="compact-card journal-list">${slice.map(note =>
      `<div class="journal-row"><div class="bld-card-head"><b>${escape(note.title)}</b>
        ${note.encounterId && note.encounterId === state.islandEvents?.encounter?.id
          ? btn('Locate', { v: 's', act: 'pan-encounter', arg: note.encounterId }) : ''}
        ${note.choiceId && note.choiceId === state.islandEvents?.decision?.id
          ? btn('Review', { v: 's', act: 'review-island-event', arg: note.choiceId }) : ''}</div></div>`).join('')}</div>${renderPager(notesPage, totalPages, 'note-page')}`;
  }

  function renderFamily() {
    const selected = state.villagers.find(member => member.id === view.selectedVillager && member.lifeStage === 'adult');
    const expected = state.villagers.filter(member => member.pregnancy).length;
    const housing = state.buildings.some(site => site.type === 'family_house' && site.state === 'completed');
    const settler = world.gameplay.settlerOptions();
    const adults = state.villagers.filter(member => member.lifeStage === 'adult');
    const focus = selected || adults.find(member => member.relationships.partner) || adults[0];
    const pairs = focus ? adults.filter(member => member !== focus).map(member => [focus, member]) : [];
    return `<section class="compact-card"><h3 class="gu-h">Household readiness</h3>
      <p>${state.villagers.length}/${state.world.populationCapacity} places occupied${expected ? ` · ${expected} reserved for expected babies` : ''}</p>
      <p>${housing ? 'Family House complete' : 'Complete a Family House to start a family.'}</p>
      ${pairs.map(([a, b]) => {
        const { issue, familiarity, partners, reserve, label } = world.gameplay.familyOptions(a, b);
        const relationship = partners ? 'Partners' : familiarity >= requiredFamiliarity(state) ? 'Ready to partner'
          : familiarity >= 2 ? 'Close' : familiarity ? 'Getting acquainted' : 'New acquaintances';
        return `<div class="family-readiness-row"><b>${escape(a.name)} &amp; ${escape(b.name)}</b>
          <div>${relationship} · ${escape(issue || label)}${reserve ? ` · ${state.resources.food}/${reserve} Food` : ''}</div></div>`;
      }).join('') || '<p>Eligible adult pairs appear here as the village grows.</p>'}
      <details class="profile-details family-help"><summary>How to start a family</summary>
        <p>Drag one adult onto the other, or select one and Shift-click the other. Keep 1.25 days of food in reserve.</p>
      </details>
      ${settler.issue ? `<p>${escape(settler.issue)}</p>` : btn('Welcome a settler', { icon: 'villagers', v: 's', act: 'welcome-settler' })}
      </section>`;
  }

  function renderMemorial() {
    const grave = state.graves.find(item => item.id === memorialId);
    if (!grave) return '';
    const causes = { sickness: 'Illness', starvation: 'Starvation', old_age: 'Old age', 'snake bite': 'Snake bite', lightning: 'Lightning strike' };
    return `<section class="compact-card"><h3 class="gu-h">In memory of ${escape(grave.name)}</h3>
      <p>${grave.founder ? 'Island founder · ' : ''}${escape(grave.lifeStage || 'Villager')} · Age ${escape(grave.age)}</p>
      <p>Remembered since Day ${grave.day} · ${causes[grave.cause] || 'Passed away'}</p>
      ${grave.bestSkill ? `<p>${escape(grave.bestSkill.rank)} ${escape(grave.bestSkill.name)}</p>` : ''}
      ${grave.family?.partnerName ? `<p>Partner of ${escape(grave.family.partnerName)}</p>` : ''}
      ${grave.family?.parentNames?.length ? `<p>Child of ${escape(grave.family.parentNames.join(', '))}</p>` : ''}
      ${grave.family?.children?.length ? `<p>Parent of ${escape(grave.family.childNames?.join(', ') || grave.family.children.length)}</p>` : ''}
      <p>Send a villager here to lay flowers.</p></section>`;
  }

  const views = {
    'building-detail': renderSite,
    farm: farmControls,
    family: renderFamily,
    memorial: renderMemorial,
    villagers: renderVillagers, buildings: renderBuildings, research: renderResearch,
    collection: renderBook, settings: renderSettings, journal: renderJournal,
    guide: renderGuide,
    achievements: renderAchievements,
    save: () => `<p>${escape(state.world.name || 'This island')} saves automatically in this browser.</p>
      ${actions.lastSave?.() ? `<p>Last save: ${escape(new Date(actions.lastSave()).toLocaleString())}</p>` : ''}
      <div class="gu-row">${btn('Save now', { icon: 'save', act: 'save-now' })}
        ${btn('Manage islands', { icon: 'load', v: 's', act: 'islands' })}</div>
      <div class="gu-div"></div>
      <details class="profile-details" ${confirmSaveWipe || content.querySelector('[data-save-reset]')?.open ? 'open' : ''} data-save-reset>
        <summary>Reset game data</summary>
        <p class="compact-desc">Deletes all islands and settings from this browser.</p>
        <div class="gu-row">
          ${confirmSaveWipe
            ? `${btn('Confirm Wipe All Data', { icon: 'delete', v: 'd', act: 'wipe-save-confirm' })}
               ${btn('Cancel', { v: 's', act: 'wipe-save-cancel' })}`
            : btn('Delete all data…', { icon: 'delete', v: 'd', act: 'wipe-save-arm' })}
        </div>
      </details>`,
    notifications: renderNotifications,
    pause: () => `<div class="entries">${btn('Resume', { icon: 'play', act: 'resume' })}
      ${btn('Field Guide', { icon: 'curious', v: 's', act: 'open', arg: 'guide' })}
      ${btn('Save & Load', { icon: 'save', v: 's', act: 'open', arg: 'save' })}
      ${btn('Settings', { icon: 'gear', v: 's', act: 'open', arg: 'settings' })}
      ${btn('Main Menu', { icon: 'arrowL', v: 's', act: 'title' })}</div>`,
  };

  function renderMenu() {
    if (!menu) return;
    const active = document.activeElement;
    const key = content.contains(active) && active.dataset.act;
    const scroll = content.scrollTop;
    const openHelp = menu === 'family' && content.querySelector('.family-help')?.open;
    const openManagement = content.querySelector('details[data-manage-site][open]')?.dataset.manageSite;
    const focusId = content.contains(active) && active.id;
    content.innerHTML = renderFeatureSiteActions() + views[menu]();
    if (openHelp && menu === 'family') content.querySelector('.family-help').open = true;
    if (openManagement === featureSiteId) content.querySelector('details[data-manage-site]')?.setAttribute('open', '');
    content.scrollTop = scroll;
    if (key) [...content.querySelectorAll('[data-act]')].find(button =>
      button.dataset.act === key && button.dataset.arg === active.dataset.arg)?.focus({ preventScroll: true });
    else if (focusId) element(focusId)?.focus({ preventScroll: true });
    refreshProfile();
    hudWindows.syncWidget('menu');
  }

  function setMenu(next, focus = true, { siteId, building } = {}) {
    const changed = next !== menu || siteId !== featureSiteId;
    menu = next;
    featureSiteId = siteId;
    if (changed) {
      if (next === 'buildings' && (building || needsResearchHut())) {
        buildingFilter = 'buildable';
        buildingType = building || 'research_hut';
      }
      content.scrollTop = 0;
      element('panel-notice').textContent = '';
      if (next) toasts.replaceChildren();
    }
    hudWindowsLayer.toggleAttribute('data-panel-open', Boolean(menu));
    panel.hidden = !menu;
    panel.classList.toggle('collection', menu === 'collection');
    panel.classList.toggle('villager-panel', menu === 'villagers' || menu === 'family');
    element('back-panel').hidden = menuHistory.length === 0;
    nav.querySelectorAll('button').forEach(button => {
      const active = (button.dataset.arg === 'build' ? 'buildings' : button.dataset.arg) === menu;
      button.setAttribute('aria-expanded', active);
      button.setAttribute('aria-pressed', active);
      button.setAttribute('aria-controls', 'panel');
      button.classList.toggle('g', active);
      button.classList.toggle('s', !active);
    });
    if (!menu) {
      hudWindows.refresh();
      return;
    }
    element('panel-title').innerHTML = ic(panelIcons[menu], 22) + escape(names[menu]);
    renderMenu();
    hudWindows.reveal('menu');
    if (focus) element('panel-title').focus({ preventScroll: true });
  }

  function refreshProfile() {
    const techProduction = panel.querySelector('[data-tech-production]');
    if (techProduction && lastResearchOutput && state.time.seconds - lastResearchOutput.at < 8) {
      techProduction.textContent = `+${lastResearchOutput.amount} Tech Points · ${lastResearchOutput.name}`;
    } else if (techProduction) {
      techProduction.textContent = researchInstruction();
    }
    const siteBuild = element('site-build-progress');
    if (siteBuild) {
      const site = state.buildings.find(item => item.id === activeSiteId);
      if (site) {
        const builders = element('site-builder-count');
        if (builders && site.state === 'completed') {
          renderMenu();
          return;
        }
        if (builders) {
          const count = state.villagers.filter(member => member.work?.job === 'build' && member.work.ref.id === site.id).length;
          if (builders.textContent !== String(count)) builders.textContent = count;
          const percent = site.progress * 25 + '% built';
          if (siteBuild.textContent !== percent) siteBuild.textContent = percent;
        }
        const research = element('site-research-summary');
        if (research) {
          const active = state.villagers.filter(member => member.work?.job === 'research'
            && member.work.ref.id === site.id && member.work.phase === 'work');
          const knowledge = active.reduce((total, member) => total + researchRate(state, skillProgress(member, 'research').rank), 0);
          const text = `${active.length} working · ${Number(knowledge.toFixed(1))} Tech Points per cycle combined`;
          if (research.textContent !== text) research.textContent = text;
        }
      }
    }
    const progress = element('service-progress');
    if (progress) {
      const worker = state.villagers.find(member => member.work?.serviceId === activeSiteId && ['teach', 'heal'].includes(member.work.job));
      const participant = state.villagers.find(member => member.id === worker?.work.partnerId);
      const recovering = state.villagers.find(member => member.recoveryClinicId === activeSiteId && member.recoveryUntil > state.time.seconds);
      const text = worker ? `${worker.name} + ${participant?.name || 'partner'} · ${worker.work.phase === 'work'
        ? Math.round(100 * (1 - worker.work.remaining / worker.work.duration)) + '% complete' : 'On the way'}`
        : recovering ? recovering.name + ' is recovering' : 'Available';
      if (progress.textContent !== text) progress.textContent = text;
    }
    if (menu === 'farm' || menu === 'building-detail') {
      for (const choice of content.querySelectorAll('[data-crop-plan]')) {
        const crop = state.crops.find(item => item.id === choice.dataset.cropPlan);
        const label = choice.previousElementSibling?.querySelector('small');
        if (!crop || !label) continue;
        const note = plotStage(crop);
        const text = nearbyBuilding(state, 'farm_building', crop.tile, economy.farmRange) ? note + ' · Farm support' : note;
        if (label.textContent !== text) label.textContent = text;
      }
    }
    const tasks = [element('villager-task'), element('selected-task')].filter(Boolean);
    const villager = state.villagers.find(villager => villager.id === view.selectedVillager);
    const text = villager?.activity || (villager?.currentTask ? 'Walking' : 'Idle');
    for (const task of tasks) if (task.textContent !== text) task.textContent = text;
    for (const row of content.querySelectorAll('.villager-roster [data-villager]')) {
      const member = state.villagers.find(entry => entry.id === row.dataset.villager);
      if (!member) continue;
      const action = member.illness ? 'Sick' : member.holdStillUntil > state.time.seconds ? 'Hold Position'
        : member.resting ? 'Resting' : member.activity || 'Idle';
      const trained = Object.keys(villagerSkills).map(skill => ({ skill, ...skillProgress(member, skill) }))
        .filter(value => value.tier > 0).sort((a, b) => b.tier - a.tier || b.xp - a.xp)[0];
      const status = trained ? `${action} · ${trained.rank.name} ${villagerSkills[trained.skill].label}` : action;
      const caption = row.querySelector('.villager-roster-status');
      if (caption.textContent !== status) caption.textContent = status;
    }
    if (!villager || !element('villager-needs')) return;
    element('villager-age').textContent = villager.age;
    element('villager-life-stage').textContent = villager.lifeStage;
    const lifeInfo = element('villager-survival');
    const severity = illnessSeverity(villager);
    const treatment = state.villagers.find(member => member.work?.job === 'heal'
      && member.work.phase === 'work' && member.work.ref.id === villager.id)?.work;
    const details = [];
    if (severity) details.push(`${severity[0].toUpperCase() + severity.slice(1)} illness · ${severity === 'critical' ? 'Urgent care needed' : state.abilities.heal ? 'Assign a healthy healer' : 'Unlock Medicine II in Research'}`);
    if (treatment) details.push(`Treatment ${Math.max(0, Math.round(100 * (1 - treatment.remaining / (treatment.duration || survival.treatmentSeconds))))}%`);
    if (villager.recoveryUntil > state.time.seconds) {
      details.push(villager.snakeBiteProtection > state.time.seconds ? 'Recovering from a snake bite' : 'Recovering after treatment');
    }
    if (villager.pregnancy) {
      const due = (villager.pregnancy.dueAt - state.time.seconds) / CLOCK_CONFIG.dayLengthSeconds;
      details.push(`Expecting a baby · Due in ${Math.max(0.1, due).toFixed(1)} days`);
    }
    const milestone = timeToMilestone(state, villager).toFixed(1);
    if (villager.lifeStage === 'baby') {
      const caregiver = state.villagers.find(member => member.id === villager.caregiverId);
      const phase = villager.development === 'carried' ? 'Carried newborn' : 'Crawling baby';
      details.push(`${phase} · ${caregiver ? caregiver.name + ' is the caregiver' : 'Needs an available caregiver'}`);
      details.push(`${villager.development === 'carried' ? 'Crawling' : 'Childhood'} in about ${milestone} days · No work yet`);
    }
    if (villager.lifeStage === 'child') details.push(`Adulthood in about ${milestone} days · Can gather, fish, and collect finds`);
    if (villager.lifeStage === 'elder') details.push('Experienced worker · Heavy work uses more Energy');
    if (villager.carryingBaby) details.push('Carrying a newborn · Light work available');
    const lifeText = details.join('\n');
    lifeInfo.hidden = !lifeText;
    if (lifeInfo.textContent !== lifeText) lifeInfo.textContent = lifeText;
    const needLabels = { health: 'Health', hunger: 'Fed', energy: 'Energy' };
    for (const key of ['health', 'hunger', 'energy']) {
      const item = content.querySelector(`[data-need="${key}"]`);
      if (!item) continue;
      const { value, tone } = needStatus(villager.needs[key]);
      const tip = `${needLabels[key]}: ${value}%`;
      if (item.dataset.tip !== tip) {
        item.dataset.tip = tip;
        item.setAttribute('aria-label', tip);
      }
      const track = item.querySelector('.need-bar-track');
      const valueLabel = item.querySelector('.need-value');
      if (valueLabel.textContent !== `${value}%`) valueLabel.textContent = `${value}%`;
      if (track) track.setAttribute('aria-valuenow', String(value));
      const fill = item.querySelector('.need-bar-fill');
      if (fill) {
        const w = `${value}%`;
        if (fill.style.width !== w) fill.style.width = w;
        if (fill.dataset.tone !== tone) fill.dataset.tone = tone;
      }
    }

    for (const row of content.querySelectorAll('[data-skill]')) {
      const skill = row.dataset.skill;
      const { rank, tier, level, xp, goal, next, progress } = skillProgress(villager, skill);
      const badge = row.querySelector('.skill-rank');
      const label = `${rank.name} Lv. ${level}`;
      if (badge.textContent !== label) badge.textContent = label;
      if (badge.dataset.tier !== String(tier)) badge.dataset.tier = String(tier);
      const meter = row.querySelector('progress');
      if (meter.value !== progress) meter.value = progress;
      row.dataset.tip = `${xp} XP · ${skillBenefits(skill, rank)}${next ? ` · Next at ${goal} XP` : ''}`;
      const details = content.querySelector(`[data-skill-details="${skill}"] p`);
      const description = `${xp} / ${goal} XP · ${skillBenefits(skill, rank)}${next ? ` | ${next.name} · ${skillBenefits(skill, next)}` : ''}`;
      if (details.textContent !== description) details.textContent = description;
    }

    const holdBtn = element('btn-stop-moving');
    if (holdBtn) {
      const remaining = villager.holdStillUntil ? Math.ceil(villager.holdStillUntil - state.time.seconds) : 0;
      const holding = remaining > 0;
      const nextLabel = holding ? `Release (${remaining}s)` : 'Hold Position';
      if (holdBtn.textContent !== nextLabel) holdBtn.textContent = nextLabel;
      holdBtn.classList.toggle('g', holding);
      holdBtn.classList.toggle('s', !holding);
    }
  }

  function inspect(position, hit) {
    if (!view.debug) return;
    const tile = worldToTile(position, map.meta.tileSize);
    const object = hit?.hit === 'object' ? hit.entity : null;
    const activeTile = object?.tile || object?.standPosition || hit?.entity.tile || tile;
    const worldPosition = hit?.entity.anchor || hit?.entity.position || (object ? tileToWorld(activeTile, map.meta.tileSize) : position);
    const record = {
      id: hit?.entity.id, assetId: hit?.entity.assetId, world: { x: Math.round(worldPosition.x), y: Math.round(worldPosition.y) },
      tile: activeTile, terrain: map.terrainGrid[activeTile.y]?.[activeTile.x], walkable: walkable(world.collision, activeTile),
      ...(object && {
        state: state.objects[object.id], footprint: object.footprint,
        interaction: describeInteraction(object, assets),
        puzzle: map.puzzleLocations.find(puzzle => puzzle.objectId === object.id),
        lockedRegion: map.unlockableAreas.find(area => area.contains?.includes(object.id))?.id,
      }),
      ...(hit?.hit === 'collectible' && { preview: true, zone: hit.entity.zoneId }),
      ...(hit?.hit === 'villager' && { villagerWork: world.gameplay.diagnosticsFor(hit.entity.id) }),
    };
    element('inspector').textContent = JSON.stringify(record, null, 2);
  }

  function renderDevActions() {
    element('dev-actions').innerHTML = renderDevActionsHtml(devActionPage);
    hudWindows.syncWidget('dev');
  }

  function syncDevEventOdds() {
    if (!view.debug || devTab !== 'actions') return;
    const panel = element('dev-event-odds');
    if (!panel?.parentElement.open || !world.gameplay) return;
    const { seconds, baseChance, issue, outcomes } = world.gameplay.islandEvents.odds();
    const remaining = `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
    const signature = JSON.stringify([remaining, issue, outcomes]);
    if (signature === panel.dataset.odds) return;
    panel.dataset.odds = signature;
    panel.innerHTML = `<p class="dev-note">Next check in ${remaining} at 1×. An eligible random check has a ${Math.round(baseChance * 100)}% chance to draw an event.</p>
      ${issue ? `<p class="dev-note">${escape(issue)}</p>` : `<ul>${outcomes.map(({ title, chance }) =>
        `<li>${escape(title)} · ${(chance * 100).toFixed(1)}%</li>`).join('')}</ul>`}`;
  }

  function openEventJournal() {
    journalTab = 'events';
    setMenu('journal');
  }

  function setDevTab(next) {
    devTab = next;
    for (const name of ['actions', 'overlays', 'inspector']) {
      element(`dev-tab-${name}`).hidden = name !== devTab;
    }
    debugPanel.querySelectorAll('[data-dev-tab]').forEach(button => {
      const active = button.dataset.devTab === devTab;
      button.setAttribute('aria-selected', String(active));
      button.classList.toggle('g', active);
      button.classList.toggle('s', !active);
    });
    hudWindows.syncWidget('dev');
  }

  function setDebug(enabled) {
    view.debug = enabled;
    world.gameplay?.setDiagnostics(enabled);
    element('debug').setAttribute('aria-pressed', enabled);
    debugPanel.hidden = !enabled;
    if (!enabled) {
      view.placementType = null;
      view.placement = null;
      element('inspector').textContent = '';
      hudWindows.refresh();
    } else {
      setDevTab(devTab);
      hudWindows.reveal('dev');
    }
    if (menu === 'collection') renderMenu();
  }

  element('dev-actions').innerHTML = renderDevActionsHtml(devActionPage);
  element('overlays').innerHTML = Object.entries(debugOptions).map(([key, label]) =>
    `<label><input type="checkbox" value="${key}"> ${label}</label>`).join('');
  element('overlays').addEventListener('change', event => {
    const { value, checked } = event.target;
    if (checked) view.overlays.add(value);
    else view.overlays.delete(value);
  });

  content.addEventListener('change', event => {
    if (event.target.dataset.cropPlan) {
      world.gameplay.configureCrop(event.target.dataset.cropPlan, event.target.value);
      return;
    }
    if (event.target.id === 'guide-topic') {
      guideId = event.target.value;
      renderMenu();
      return;
    }
    if (event.target.id !== 'villager-work-preference') return;
    const villager = state.villagers.find(member => member.id === view.selectedVillager);
    if (villager && world.gameplay.setWorkPreference(villager, event.target.value)) {
      view.commandCue = null;
      refreshProfile();
      hudWindows.syncWidget('menu');
    }
  });
  content.addEventListener('submit', event => {
    if (event.target.id !== 'building-service') return;
    event.preventDefault();
    const data = new FormData(event.target);
    const error = world.gameplay.startService(event.target.dataset.kind, activeSiteId, data.get('worker'), data.get('recipient'), data.get('skill'));
    if (error) notify(error);
    else refreshProfile();
  });
  content.addEventListener('toggle', event => {
    if (event.target.matches?.('details')) hudWindows.syncWidget('menu');
  }, true);

  debugPanel.addEventListener('toggle', syncDevEventOdds, true);
  debugPanel.addEventListener('click', event => {
    const tabBtn = event.target.closest('button[data-dev-tab]');
    if (tabBtn) {
      setDevTab(tabBtn.dataset.devTab);
      return;
    }
    const pageBtn = event.target.closest('button[data-dev-page]');
    if (pageBtn) {
      devActionPage = Number(pageBtn.dataset.devPage) || 0;
      renderDevActions();
      return;
    }
    const devBtn = event.target.closest('button[data-dev]');
    if (!devBtn) return;
    const result = runDevAction(devBtn.dataset.dev, world, view, {
      resetHud: () => hudWindows.resetLayout(),
      openMenu: targetMenu => setMenu(targetMenu),
      triggerStory: id => actions.triggerStory?.(id),
      panToObjective: () => actions.panToObjective?.(),
      wipeAllData: () => actions.wipeAllData?.({ enterFresh: true }),
      selectedEvent: () => element('dev-event-choice')?.value,
      openEventJournal,
    });
    if (result?.message) notify(result.message);
    refreshStatus();
    refreshProfile();
    refreshQuestTracker();
    if (menu) renderMenu();
    hudWindows.refresh();
  });

  function syncDevLock() {
    const unlocked = actions.isDevUnlocked ? actions.isDevUnlocked() : true;
    const btnEl = element('debug');
    if (!btnEl) return;
    btnEl.dataset.locked = unlocked ? 'false' : 'true';
    btnEl.textContent = unlocked ? 'Dev Mode' : '🔒 Dev Mode';
    btnEl.dataset.tip = unlocked
      ? 'Toggle Dev Mode & Debugger'
      : 'Locked — Reach Day 100 without any villager dying to unlock Dev Mode (or launch with ?debug=1)';
    if (!unlocked && view.debug) setDebug(false);
  }

  element('debug').onclick = () => {
    if (actions.isDevUnlocked && !actions.isDevUnlocked()) {
      notify('Dev Mode is locked! Complete the "Flawless Century" challenge (Day 100 with 0 deaths) to unlock it.');
      return;
    }
    setDebug(!view.debug);
  };
  syncDevLock();
  if (wipeDataBtn) {
    wipeDataBtn.onclick = () => {
      const now = performance.now();
      if (now < wipeArmedUntil) {
        clearTimeout(wipeArmTimer);
        wipeArmedUntil = 0;
        wipeDataBtn.textContent = 'Wipe Data';
        wipeDataBtn.classList.remove('is-armed');
        actions.wipeAllData?.({ enterFresh: true });
        return;
      }
      wipeArmedUntil = now + 4500;
      wipeDataBtn.textContent = 'Confirm Wipe?';
      wipeDataBtn.classList.add('is-armed');
      notify('Click "Confirm Wipe?" within 4 seconds to delete all saved data and start fresh.');
      clearTimeout(wipeArmTimer);
      wipeArmTimer = setTimeout(() => {
        wipeArmedUntil = 0;
        wipeDataBtn.textContent = 'Wipe Data';
        wipeDataBtn.classList.remove('is-armed');
      }, 4500);
    };
  }
  element('close-panel').onclick = closeMenu;
  element('back-panel').onclick = () => {
    const previous = menuHistory.pop();
    if (!previous) return;
    setMenu(previous.menu);
    content.querySelector(`[data-act="open"][data-arg="${previous.arg}"]`)?.focus();
  };

  function setSpeed(value) {
    state.time.paused = value === 0;
    if (value) state.time.speed = value;
    refreshStatus();
    syncMusic();
  }

  document.querySelector('main').addEventListener('click', event => {
    if (view.mode !== 'playing') return;
    const button = event.target.closest('button[data-act]');
    if (!button) return;
    const { act, arg } = button.dataset;
    if (['open', 'open-research-build', 'open-collection-build'].includes(act)) {
      const building = { 'open-research-build': 'research_hut', 'open-collection-build': 'collection_hut' }[act];
      const next = arg === 'build' || building ? 'buildings' : arg;
      if (menu === next) closeMenu();
      else {
        if (content.contains(button)) menuHistory.push({ menu, arg });
        else {
          menuHistory.length = 0;
          menuTrigger = button;
        }
        setMenu(next, true, { building });
      }
    } else if (act === 'open-site') {
      menuHistory.push({ menu, arg });
      activeSiteId = arg;
      setMenu('building-detail');
    } else if (act === 'speed') {
      menuHistory.length = 0;
      menuTrigger = button;
      setSpeed(Number(arg));
      if (Number(arg) === 0) setMenu('pause');
      else if (menu === 'pause') setMenu(null);
    } else if (act === 'cam') {
      const camera = { in: () => actions.adjustZoom(1), out: () => actions.adjustZoom(-1),
        reset: actions.resetCamera, focus: actions.focusVillager, fit: actions.fitCamera };
      camera[arg]();
    } else if (act === 'resume') {
      menuHistory.length = 0;
      setMenu(null);
      setSpeed(state.time.speed);
      timePanel.querySelector(`[data-act="speed"][data-arg="${state.time.speed}"]`)?.focus();
    } else if (act === 'title') {
      actions.openTitle();
    } else if (act === 'dismiss') {
      toasts.replaceChildren();
    } else if (act === 'research') {
      const error = world.gameplay.research(arg, Number(button.dataset.level));
      if (error) notify(error);
      renderMenu();
      if (!error) panel.querySelector(`[data-tech-branch="${arg}"]`)?.classList.add('tech-celebrate');
      (panel.querySelector(`[data-act="research"][data-arg="${arg}"]:enabled`) || element('panel-title')).focus();
    } else if (act === 'stop-work') {
      const villager = state.villagers.find(member => member.id === view.selectedVillager);
      if (villager) {
        world.gameplay.stop(villager);
        view.commandCue = null;
        refreshProfile();
      }
    } else if (act === 'welcome-settler') {
      const error = world.gameplay.welcomeSettler();
      if (error) notify(error);
      renderMenu();
    } else if (act === 'stop-moving') {
      const villager = state.villagers.find(member => member.id === view.selectedVillager);
      if (villager) {
        if (villager.holdStillUntil > state.time.seconds) world.gameplay.releaseHold(villager);
        else world.gameplay.holdStill(villager);
        view.commandCue = null;
        refreshProfile();
      }
    } else if (act === 'find-villager') {
      const villager = state.villagers.find(member => member.id === view.selectedVillager);
      if (villager) {
        if (hudWindowsLayer.classList.contains('is-docked')) closeMenu();
        actions.panToTarget?.(villager.position, STORY_CONFIG.villagerSpotlightZoom, villager.name, 'gold');
      }
    } else if (act === 'ach-tab') {
      achTab = arg;
      renderMenu();
    } else if (act === 'ach-page') {
      achPage = Number(arg) || 0;
      renderMenu();
    } else if (act === 'promote-champion') {
      const selectEl = element('champion-select');
      const chosenId = selectEl?.value || state.villagers[0]?.id;
      const err = world.gameplay.promoteChampion(chosenId);
      if (err) notify(err);
      renderMenu();
      refreshProfile();
    } else if (act === 'save-now') {
      notify(actions.save() ? 'Village saved.' : 'This browser could not save the village.');
      renderMenu();
    } else if (act === 'islands') {
      actions.openTitle('islands');
    } else if (act === 'reset-hud') {
      hudWindows.resetLayout();
      notify('HUD layout reset to default.');
    } else if (act === 'colsel' || act === 'coltab') {
      if (act === 'coltab') {
        collectionTab = arg;
        collectionDetail = null;
      } else collectionDetail = arg;
      renderMenu();
    } else if (act === 'bld-filter') {
      buildingFilter = arg;
      renderMenu();
    } else if (act === 'toggle-path') {
      view.pathMode = !view.pathMode;
      view.pathHover = null;
      view.placementType = null;
      view.placement = null;
      view.movingSiteId = null;
      if (view.pathMode) {
        setMenu(null);
        notify('Path tool active (1 Wood per tile). Click ground to place or remove paths. Escape exits.');
      } else renderMenu();
    } else if (act === 'move-site') {
      const site = state.buildings.find(b => b.id === arg);
      if (!site) notify('Fixed landmarks cannot be moved.');
      else {
        view.pathMode = false;
        view.movingSiteId = site.id;
        view.placementType = site.type;
        view.placementTouch = null;
        setMenu(null);
        notify('Choose a new clear footprint to move this building (free). Escape cancels.');
      }
    } else if (act === 'destroy-site') {
      const err = world.gameplay.destroyBuilding(arg);
      if (err) notify(err);
      else {
        activeSiteId = null;
        setMenu('buildings');
      }
    } else if (act === 'pen-capture') {
      const [siteId, species] = arg.split(':');
      const err = world.gameplay.captureAnimalToPen(siteId, species);
      if (err) notify(err);
      renderMenu();
    } else if (act === 'pen-breed') {
      const [siteId, species] = arg.split(':');
      const err = world.gameplay.breedInPen(siteId, species);
      if (err) notify(err);
      renderMenu();
    } else if (act === 'pen-release') {
      const [siteId, animalId] = arg.split(':');
      const err = world.gameplay.releaseFromPen(siteId, animalId);
      if (err) notify(err);
      renderMenu();
    } else if (act === 'bld-select') {
      buildingType = arg;
      const states = assets.buildings.find(d => d.type === buildingType)?.states || {};
      buildingState = states.completed ? 'completed' : Object.keys(states)[0];
      renderMenu();
    } else if (act === 'bld-state') {
      buildingState = arg;
      renderMenu();
    } else if (act === 'bld-site-page') {
      buildingSitePage = Number(arg) || 0;
      renderMenu();
    } else if (act === 'vil-page') {
      villagerPage = Number(arg) || 0;
      renderMenu();
    } else if (act === 'jrn-tab') {
      journalTab = arg === 'events' ? 'events' : 'landmarks';
      renderMenu();
    } else if (act === 'event-page') {
      eventPage = Number(arg) || 0;
      renderMenu();
    } else if (act === 'jrn-page') {
      journalPage = Number(arg) || 0;
      renderMenu();
    } else if (act === 'note-page') {
      notesPage = Number(arg) || 0;
      renderMenu();
    } else if (act === 'review-island-event') {
      if (state.islandEvents?.decision?.id === arg) {
        closeMenu();
        actions.openIslandEncounter?.(arg);
      }
    } else if (act === 'pan-teaser') {
      const teaser = collectionHutIssue(state) && state.activeCollectibles[0];
      if (teaser) {
        closeMenu();
        actions.panToTarget?.(teaser.position, 2.5, 'Shell near camp', 'gold');
      }
    } else if (act === 'pan-encounter') {
      const encounter = state.islandEvents?.encounter;
      if (encounter && (!arg || arg === encounter.id)) {
        closeMenu();
        actions.panToTarget?.(encounter.position, 2.4, 'Shoreline encounter', 'gold');
      }
    } else if (act === 'pan-objective') {
      actions.panToObjective?.();
    } else if (act === 'pan-campfire') {
      closeMenu();
      actions.panToTarget?.(landmarkAnchor(world, 'light_campfire'), 2.55, 'Drop an Adult on the Campfire', 'gold', { dragFrom: 'adult' });
    } else if (act === 'pan-landmark') {
      const puzzle = landmarks[arg];
      actions.panToTarget?.(landmarkAnchor(world, arg), 2.5, puzzle?.label || arg, 'gold');
    } else if (act === 'pan-sick') {
      const sick = state.villagers.find(v => v.id === arg) || state.villagers.find(v => v.illness || v.needs.health < 55);
      if (sick) {
        actions.selectVillager(sick.id);
        actions.panToTarget?.(sick.position, STORY_CONFIG.villagerSpotlightZoom, `${sick.name} — Heal Now!`, 'danger');
      }
    } else if (act === 'pan-food') {
      const food = findNearestResource(world, 'food');
      if (food) actions.panToTarget?.(food.position, 2.5, 'Gather Food Here', 'gold');
    } else if (act === 'pan-grave') {
      const grave = (state.graves || []).find(g => g.id === arg) || state.graves?.[state.graves.length - 1];
      if (grave) actions.panToTarget?.(grave.position, 2.75, `${grave.name}'s Memorial`, 'gold');
    } else if (act === 'open-guide') {
      if (arg && FEATURE_GUIDE_MAP[arg]) guideId = arg;
      setMenu('guide');
    } else if (act === 'guide-locate') {
      const target = FEATURE_GUIDE_MAP[arg]?.resolveTarget?.(world);
      if (target) {
        if (hudWindowsLayer.classList.contains('is-docked')) closeMenu();
        actions.panToTarget?.(target.position, target.zoom || 2.5, target.label, 'gold', { cue: target.cue });
      }
      else notify('No active map target for this guide yet.');
    } else if (act === 'replay-intro') {
      closeMenu();
      actions.triggerStory?.('intro_arrival');
    } else if (act === 'wipe-save-arm') {
      confirmSaveWipe = true;
      renderMenu();
    } else if (act === 'wipe-save-cancel') {
      confirmSaveWipe = false;
      renderMenu();
    } else if (act === 'wipe-save-confirm') {
      confirmSaveWipe = false;
      actions.wipeAllData?.({ enterFresh: true });
    }
  });
  bindPreferences(content, actions.applyPreference);
  content.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.villager) actions.selectVillager(button.dataset.villager);
    if (button.dataset.placement) {
      view.pathMode = false;
      view.movingSiteId = null;
      view.placementType = button.dataset.placement;
      view.placementTouch = null;
      setMenu(null);
      notify('Choose a clear footprint. Tap twice on touch screens. Escape cancels.');
    }
  });

  function selectVillager(villager) {
    if (!villager) return;
    if (menu !== 'villagers') {
      menuHistory.length = 0;
      menuTrigger = nav.querySelector('[data-arg="villagers"]');
    }
    selection.innerHTML = GameUI.panel({ cls: 'sm', body: `<div class="gu-row">
      ${portrait(villager, 'thumb')}<div class="gu-grow"><b>${escape(villager.name)}</b><div class="gu-mut" id="selected-task"></div></div>
      ${btn('Profile', { v: 's', icon: 'villagers', act: 'open', arg: 'villagers' })}</div>` });
    setMenu('villagers', false);
    content.scrollTop = 0;
    hudWindows.refresh();
    inspect(tileToWorld(villager.tile, map.meta.tileSize), { entity: villager, hit: 'villager' });
    refreshStatus();
    refreshProfile();
  }

  function closeMenu() {
    menuHistory.length = 0;
    setMenu(null);
    menuTrigger?.focus();
    menuTrigger = null;
  }

  function resetForIsland() {
    foodFind.hidden = true;
    buildingType = 'research_hut';
    lastResearchOutput = undefined;
    expandedTech.clear();
    menuTrigger = null;
    menuHistory.length = 0;
    notes.length = 0;
    lastRevision = undefined;
    lastPopulation = undefined;
    lastClockVisualKey = undefined;
    lastSpeed = undefined;
    villagerPage = buildingSitePage = journalPage = eventPage = notesPage = 0;
    journalTab = 'landmarks';
    guideId = 'basics';
    confirmSaveWipe = false;
    lastQuestSignature = '';
    selection.replaceChildren();
    toasts.replaceChildren();
    element('overlays').querySelectorAll('input').forEach(input => { input.checked = false; });
    clearToasts();
    setMenu(null);
    setDebug(false);
    resources.forEach(syncResourceCounter);
    refreshQuestTracker();
  }

  function togglePause() {
    menuHistory.length = 0;
    setSpeed(state.time.paused ? state.time.speed : 0);
    if (state.time.paused) {
      menuTrigger = timePanel.querySelector('[data-act="speed"][data-arg="0"]');
      setMenu('pause');
    } else closeMenu();
  }

  const tooltips = bindSmartTooltips(document.querySelector('main'));
  return {
    inspect, notify, clearToasts, selectVillager, refreshStatus, refreshProfile, refreshQuestTracker, closeMenu, togglePause,
    showMemorial(id) { memorialId = id; setMenu('memorial'); },
    showBuilding(id) {
      const site = state.buildings.find(item => item.id === id);
      if (!site) return;
      menuHistory.length = 0;
      menuTrigger = null;
      activeSiteId = id;
      const feature = site.state === 'completed' && buildingFeatureMenus[site.type];
      if (feature) setMenu(feature, true, { siteId: id });
      else setMenu('building-detail');
    },
    researchProduced(amount, name) { lastResearchOutput = { amount, name, at: state.time.seconds }; },
    foodFound(amount, kind) {
      const label = { crab: 'Coastal crab', red: 'Red mushroom', brown: 'Brown mushroom' }[kind];
      foodFind.textContent = `${label} · +${amount} Food`;
      foodFind.hidden = false;
      foodFindUntil = state.time.seconds + 5;
      hudWindows.syncWidget('resources');
    },
    resetForIsland, syncMusic, syncVolume, duckMusic, syncDevLock,
    hudWindows, tooltips, setMenu, setDebug,
    openEventJournal,
    setDevPage(page) {
      devActionPage = Number(page) || 0;
      renderDevActions();
      setDevTab('actions');
    },
  };
}
