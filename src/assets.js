export function createAssets(studios) {
  const { island, character, building, collectible, resource, wildlife, ui, events } = studios;
  const registry = new Map();
  function register(studio, definition, visual, aliases = []) {
    const asset = { ...definition, sourceFile: studio.sourceFile, svg: visual };
    for (const id of new Set([asset.id, ...aliases])) {
      if (registry.has(id)) throw new Error(`Duplicate asset identifier: ${id}`);
      registry.set(id, asset);
    }
    return asset;
  }

  for (const item of island.data.environmentAssets) {
    register(island, { ...item, anchor: { x: item.width / 2, y: item.height } },
      () => island.environmentSvg(item.id, 1));
  }
  const farmedBerryStages = [
    '<rect x="2" y="10" width="12" height="5" fill="#7c5636"/><rect x="3" y="11" width="10" height="3" fill="#9a6d45"/><rect x="5" y="12" width="2" height="1" fill="#5e3e24"/><rect x="9" y="12" width="2" height="1" fill="#5e3e24"/>',
    '<rect x="2" y="10" width="12" height="5" fill="#7c5636"/><rect x="3" y="11" width="10" height="3" fill="#9a6d45"/><rect x="6" y="7" width="4" height="4" fill="#3a6b35"/><rect x="5" y="8" width="6" height="3" fill="#5a9445"/><rect x="7" y="7" width="2" height="2" fill="#82bd5c"/>',
    '<rect x="2" y="10" width="12" height="5" fill="#7c5636"/><rect x="3" y="11" width="10" height="3" fill="#9a6d45"/><rect x="3" y="5" width="10" height="7" fill="#2d572c"/><rect x="4" y="4" width="8" height="7" fill="#467c3b"/><rect x="5" y="5" width="6" height="4" fill="#6ba34f"/>',
    '<rect x="2" y="10" width="12" height="5" fill="#7c5636"/><rect x="3" y="11" width="10" height="3" fill="#9a6d45"/><rect x="2" y="4" width="12" height="8" fill="#294f28"/><rect x="3" y="3" width="10" height="8" fill="#437838"/><rect x="4" y="4" width="8" height="5" fill="#689f4e"/><rect x="4" y="6" width="2" height="2" fill="#c9364e"/><rect x="8" y="5" width="2" height="2" fill="#d9445e"/><rect x="10" y="8" width="2" height="2" fill="#c9364e"/><rect x="6" y="8" width="2" height="2" fill="#e55a73"/>',
  ];
  farmedBerryStages.forEach((body, stage) => {
    const id = `crop_berry_${stage}`;
    if (!registry.has(id)) {
      register(island, { id, category: 'crop', width: 16, height: 16, anchor: { x: 8, y: 16 } },
        () => `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" shape-rendering="crispEdges">${body}</svg>`);
    }
  });
  for (const id of island.tiles) {
    register(island, { id, category: 'terrain', width: 16, height: 16, anchor: { x: 8, y: 16 } }, () => island.environmentSvg(id, 1));
  }
  for (const animation of island.data.animations) {
    const { id, width, height } = animation;
    register(island, { id, category: 'environment-animation', width, height, animations: { default: animation } },
      ({ frame = 0 } = {}) => island.effectSvg(id, frame));
    animation.frames.forEach((frameId, frame) => {
      if (registry.has(frameId)) return;
      register(island, { id: frameId, category: 'environment-frame', width, height },
        () => island.effectSvg(id, frame));
    });
  }

  const buildings = Object.keys(building.BD).map(type => {
    const states = Object.fromEntries(building.statesOf(type).map(state => {
      const metadata = building.meta(type, state);
      const { assetId, sprite, anchor, placement } = metadata;
      const asset = register(building, {
        id: `building:${assetId}`, category: 'building', width: sprite.width, height: sprite.height,
        anchor: { x: anchor.x, y: anchor.y - sprite.offset.y }, placement,
        footprint: metadata.footprint, metadata,
      }, () => building.sprite(type, state), registry.has(assetId) ? [] : [assetId]);
      return [state, asset];
    }));
    return { type, states, name: building.BD[type].n || type.replaceAll('_', ' ') };
  });

  if (!buildings.some(item => item.type === 'animal_pen')) {
    const penStates = ['ghost', 'foundation', 'p25', 'p50', 'p75', 'completed'];
    const penCollision = [];
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) penCollision.push([x, y]);
    const renderPenSvg = state => {
      const alpha = state === 'ghost' ? ' opacity="0.68"' : '';
      const grass = '<rect x="3" y="6" width="42" height="38" fill="#6f9c4e"/><rect x="5" y="8" width="38" height="34" fill="#82ae58"/><rect x="9" y="13" width="12" height="8" fill="#c9aa63"/><rect x="11" y="15" width="8" height="4" fill="#dfbe73"/>';
      const posts = '<rect x="2" y="4" width="4" height="8" fill="#3b2a22"/><rect x="3" y="5" width="2" height="6" fill="#9c6c3e"/><rect x="22" y="4" width="4" height="8" fill="#3b2a22"/><rect x="23" y="5" width="2" height="6" fill="#9c6c3e"/><rect x="42" y="4" width="4" height="8" fill="#3b2a22"/><rect x="43" y="5" width="2" height="6" fill="#9c6c3e"/><rect x="2" y="38" width="4" height="8" fill="#3b2a22"/><rect x="3" y="39" width="2" height="6" fill="#9c6c3e"/><rect x="42" y="38" width="4" height="8" fill="#3b2a22"/><rect x="43" y="39" width="2" height="6" fill="#9c6c3e"/>';
      const railsTop = '<rect x="4" y="6" width="40" height="3" fill="#3b2a22"/><rect x="4" y="7" width="40" height="1" fill="#b47e49"/>';
      const railsSides = '<rect x="2" y="8" width="4" height="34" fill="#3b2a22"/><rect x="3" y="9" width="2" height="32" fill="#9c6c3e"/><rect x="42" y="8" width="4" height="34" fill="#3b2a22"/><rect x="43" y="9" width="2" height="32" fill="#9c6c3e"/>';
      const gateBottom = '<rect x="4" y="40" width="14" height="4" fill="#3b2a22"/><rect x="5" y="41" width="12" height="2" fill="#b47e49"/><rect x="30" y="40" width="14" height="4" fill="#3b2a22"/><rect x="31" y="41" width="12" height="2" fill="#b47e49"/><rect x="18" y="41" width="12" height="3" fill="#6b4425"/><rect x="19" y="42" width="10" height="1" fill="#c79558"/>';
      const trough = '<rect x="29" y="13" width="10" height="5" fill="#3b2a22"/><rect x="30" y="14" width="8" height="3" fill="#6c4d34"/><rect x="31" y="15" width="6" height="1" fill="#77b6cf"/>';
      const parts = state === 'foundation' ? grass + posts
        : state === 'p25' ? grass + posts + railsTop
        : state === 'p50' ? grass + posts + railsTop + railsSides
        : state === 'p75' ? grass + posts + railsTop + railsSides + gateBottom
        : grass + trough + posts + railsTop + railsSides + gateBottom;
      return `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48" shape-rendering="crispEdges"><g${alpha}>${parts}</g></svg>`;
    };
    const states = Object.fromEntries(penStates.map(state => {
      const assetId = `animal_pen_${state}`;
      const metadata = {
        assetId, name: 'Animal Pen', footprint: { width: 3, height: 3 },
        sprite: { width: 48, height: 48, offset: { x: 0, y: 0 } },
        anchor: { x: 24, y: 48 },
        placement: { terrain: ['grass', 'dirt'] },
        collisionTiles: penCollision, walkableTiles: [],
        interactionPoints: [{ x: 1, y: 3, facing: 'up' }, { x: 0, y: 3, facing: 'up' }, { x: 2, y: 3, facing: 'up' }],
      };
      const asset = register(building, {
        id: `building:${assetId}`, category: 'building', width: 48, height: 48,
        anchor: { x: 24, y: 48 }, placement: metadata.placement,
        footprint: metadata.footprint, metadata,
      }, () => renderPenSvg(state), registry.has(assetId) ? [] : [assetId]);
      return [state, asset];
    }));
    buildings.push({ type: 'animal_pen', states, name: 'Animal Pen' });
  }

  const collectibles = collectible.COLLECTIBLES.map(item => {
    const animations = Object.fromEntries(collectible.animsOf(item.id).map(anim => [anim.k, {
      fps: anim.fps, frameCount: anim.frames.length, loop: anim.loop,
    }]));
    return register(collectible, {
      ...item, ...item.spriteSize, animations, states: ['normal', 'highlighted', 'undiscovered'], metadata: item,
    }, ({ state = 'normal', animation, frame = 0 } = {}) => {
      if (!animation) return collectible.renderCollectibleSVG(item.id, 1, { state });
      const frames = collectible.animsOf(item.id).find(anim => anim.k === animation).frames;
      return collectible.renderAnimationFrame(frames[frame], 1);
    }, [item.assetId]);
  });

  const resourceItems = resource.ITEMS.map(item => {
    const asset = register(resource, {
      ...item, ...item.spriteSize, anchor: { x: item.spriteSize.width / 2, y: item.spriteSize.height - 2 },
      metadata: item,
    }, ({ state = 'normal' } = {}) => state === 'collected'
      ? resource.renderInventorySlot(item.id, 1)
      : resource.renderResourceSVG(item.id, 1, { hl: state === 'highlighted' }), [item.assetId]);
    for (const state of item.states.filter(state => state !== 'normal')) {
      const size = state === 'collected' ? 4 : 0;
      register(resource, {
        ...asset, id: item.assetIds[state], width: asset.width + size, height: asset.height + size,
        anchor: { x: asset.anchor.x + size / 2, y: asset.anchor.y + size / 2 },
      }, () => asset.svg({ state }));
    }
    return asset;
  });

  const animals = wildlife.WILDLIFE.map(item => {
    const metadata = wildlife.getAnimalMetadata(item.key);
    const animations = Object.fromEntries(Object.entries(metadata.animations).map(([id, anim]) => [
      id, { ...anim, frameCount: anim.frames },
    ]));
    return register(wildlife, {
      ...item, ...item.spriteSize, metadata, animations, idle: wildlife.idleAnim(item.key),
    }, ({ animation = wildlife.idleAnim(item.key), frame = 0, direction = 'left' } = {}) =>
      wildlife.renderAnimalSVG(item.key, 1, animations[animation].reuse || animation, frame, direction));
  });

  const villager = register(character, {
    id: 'villager', category: 'character', width: 24, height: 32, anchor: { x: 12, y: 31 },
    states: character.STG, directions: character.DIRS,
    animations: Object.fromEntries(Object.entries(character.A).map(([id, anim]) => [
      id, { name: anim.n, frameCount: anim.f.length, fps: anim.fps, tool: anim.tool },
    ])),
    metadata: character.metadata,
  }, ({ config, infant, animation = 'idle', frame = 0, direction = 'front', shadow = true, rank = 0 } = {}) => {
    const normalized = character.createCharacter(config);
    const newborn = infant && character.createCharacter({ ...infant, lifeStage: 'baby' });
    return character.renderCharacterSVG(normalized, { an: animation, f: frame, dir: direction, s: 1, sh: Number(shadow), rank, infant: newborn });
  });

  const terrain = register(island, {
    id: 'island', category: 'map', width: island.data.meta.pixelWidth, height: island.data.meta.pixelHeight,
    metadata: island.data,
  }, island.terrainSvg);

  const uiAssets = [...Object.values(ui.UI_ICONS), ...Object.values(ui.UI_MARKERS)].map(item => {
    const { width, height } = item.native;
    return register(ui, { ...item, width, height, category: 'ui', metadata: item },
      () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" shape-rendering="crispEdges">${item.svg}</svg>`);
  });
  for (const [key, frame] of Object.entries(ui.frames)) {
    uiAssets.push(register(ui, { id: `frame_${key}`, category: 'ui', width: frame.n, height: frame.n, metadata: frame }, () => frame.svg));
  }

  const eventAssets = {};
  for (const key of ['mystery_crate', 'survivor_raft', 'driftwood_pile', 'carved_stone', 'lightning', 'lightning_impact']) {
    if (!events) break;
    const metadata = events.meta(key);
    const animations = Object.fromEntries(Object.entries(metadata.animations).map(([name, clip]) => [name, { ...clip, frameCount: clip.frames }]));
    eventAssets[key] = register(events, {
      id: `event_${key}`, name: metadata.name, ...metadata.sprite, anchor: metadata.anchor, animations, metadata,
    }, ({ animation = Object.keys(animations)[0], frame = 0 } = {}) => events.sprite(key, animation, frame));
  }

  return {
    registry, buildings, collectibles, collectibleRarities: collectible.RARITY_DEFINITIONS,
    resourceItems, resourceSources: resource.SRC, animals, villager, terrain, ui, uiAssets,
    effects: island.effects, eventAssets, canopySvg: island.canopySvg, validation: island.validation,
    generateVillager: character.generateRandomCharacter, characterAnimations: character.animsFor,
    characterFps: character.fps,
  };
}

export function describeInteraction(object, assets) {
  if (object.interaction?.job) {
    const { job: type, counter, ability = type, resourceId } = object.interaction;
    return { type, counter, ability, resourceId, positions: object.interactionPoints, waterTarget: object.waterTarget };
  }
  const fish = object.type === 'fishing_spot';
  const crop = object.type === 'crop';
  const sourceType = object.type === 'coconut' ? 'palm_tree' : object.type;
  const item = assets.resourceItems.find(candidate => {
    if (fish) return assets.resourceSources[candidate.sourceKey].waterBodies?.includes(object.waterBodyId);
    if (crop) {
      if (object.cropType === 'berry') return candidate.id === 'resource_berries' || candidate.art === 'berries';
      return candidate.sourceKey === 'farm' && candidate.art === object.cropType;
    }
    return candidate.sourceObject === sourceType && candidate.source.status === 'exists' && object.resource;
  });
  const counter = item?.resourceType === 'food' ? 'food'
    : ['wood', 'stone'].includes(object.resource?.type) ? object.resource.type : null;
  const type = !item ? 'inspect' : fish ? 'fish' : crop ? 'farm'
    : counter === 'wood' ? 'chop' : counter === 'stone' ? 'mine' : 'gather';
  return {
    type, resourceId: item?.id ?? null, counter, ability: type === 'inspect' ? null : type,
    positions: fish ? [{ ...object.standPosition, facing: object.facing }] : object.interactionPoints,
    waterTarget: object.waterTarget, sourceRequirements: object.requires,
  };
}
