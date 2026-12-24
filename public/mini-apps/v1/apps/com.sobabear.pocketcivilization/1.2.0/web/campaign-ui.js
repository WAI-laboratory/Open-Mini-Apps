/**
 * Turn-based campaign screen: HUD, sheets, action button and turn playback.
 * app.js owns the world and passes every helper this module needs.
 */

import {
  INSPIRATION_DISCOUNT, NATIONS, WONDERS, WONDER_TYPES,
} from './engine/campaign-rules.js';
import { bonusText } from './campaign-text.js';

const ROMAN = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
const BUILDING_ICONS = {
  house: 'settlement',
  farm: 'grass',
  lumberCamp: 'forest',
  mine: 'mountain',
  storage: 'save',
  market: 'gift',
  workshop: 'technology',
  blacksmith: 'tools',
  barracks: 'humans',
  watchtower: 'eye',
  harbor: 'ocean',
  townHall: 'civ',
  castle: 'civ',
};

const TECH_ICONS = {
  agriculture: 'fertility',
  construction: 'tools',
  mining: 'mountain',
  transport: 'migration',
  trade: 'gift',
  medicine: 'medicine',
  military: 'military',
  governance: 'governance',
};

function roman(level) {
  return ROMAN[level] || String(level);
}

function signed(value, places = 1) {
  const v = Math.abs(value) < 0.05 ? 0 : value;
  return `${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(places)}`;
}

function qty(value) {
  const n = Number(value) || 0;
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(1).replace(/\.0$/, '');
}

function whole(value) {
  return String(Math.round(Number(value) || 0));
}

function missingQty(value) {
  const n = Number(value) || 0;
  if (n <= 0) return '0';
  return String(Math.max(1, Math.ceil(n - 1e-6)));
}

function outcomeKey(outcome) {
  return outcome ? `${outcome.result}:${outcome.kind}:${outcome.turn}` : null;
}

export function createCampaignUI(deps) {
  const {
    t, h, ic, number, bannerStyle, bannerGlyph,
    getWorld, getRenderer, flyTo, stopCameraFlight, showSheet, closeSheet, toast,
    saveNow, isReducedMotion, openNewCampaignSheet, eventText, syncViewInsets,
    isLead, playerKingdom, activeSettlements, activeKingdoms,
    ERA_NAMES, STAGE_KEYS, BUILDING_INFO, totalTech,
    seasonOf, yearOf,
    sciencePerTurn, goldPerTurn, researchOptions, setResearch,
    productionOptions, setProduction, productionStatus, buyProduction,
    pendingDecisions, completeTurn, diplomacyOptions, performDiplomacy,
    resolveOffer, victoryStatus, stepWorld, TURN_TICKS,
    UNIT_INFO, reachableTiles, pathPreview, moveUnit, setStance,
    citySite, suggestedSites, foundCity, attackPreview, attackTargets, attack,
    canExplore, cityProduction,
    isExplored, isVisible, growthStatus, militaryPower, maxMoves, wonderArt,
  } = deps;

  let ui = null;
  let stageEl = null;
  let topEl = null;
  let bottomEl = null;
  let active = false;
  let viewedSettlementId = 0;
  let activeTab = null;
  let notices = [];
  let noticesDismissed = false;
  let noticesExpanded = false;
  let noticesDirty = true;
  let currentTurn = null;
  let turnToken = 0;
  let outcomeShownKey = null;
  let warConfirmId = 0;
  let selectedUnitId = 0;
  let unitPathTarget = 0;
  let unitPathPreview = null;
  let unitAttack = null;
  let unitResultText = '';
  let unitPanelKey = '';
  let unitOverlayKey = '';
  let unitPathKey = '';
  const UNIT_ICONS = { scout: 'scout', warriors: 'warriors', settlers: 'settlers' };

  const tabs = [
    { id: 'cities', labelKey: 'campaign.cities', icon: 'settlement', open: () => openCityTab() },
    { id: 'research', labelKey: 'campaign.research', icon: 'technology', open: () => openResearch() },
    { id: 'diplomacy', labelKey: 'campaign.diplomacy', icon: 'alliance', open: () => openDiplomacy() },
    { id: 'victory', labelKey: 'campaign.victory', icon: 'bless', open: () => openVictory() },
  ];

  const tabsLabel = () => `${t('campaign.cities')} / ${t('campaign.research')} / ${t('campaign.diplomacy')} / ${t('campaign.victory')}`;

  function turnsLabel(count) {
    return count === 1 ? t('campaign.turnOne') : t('campaign.turns', { n: count });
  }

  function itemLabel(item) {
    return UNIT_INFO[item] ? t(`unit.${item}`) : t(`building.${item}`);
  }

  function kingdomThreatened(world, kingdom) {
    const turn = world?.campaign?.turn ?? 0;
    return Boolean(kingdom?.atWar) || Object.values(kingdom?.relations || {}).some((relation) => {
      if (!relation) return false;
      if (relation.state === 'war') return true;
      return relation.warningTurn != null && turn - relation.warningTurn <= 5;
    });
  }

  function goldReadyFor(world, kingdom, settlement) {
    const treasury = kingdom?.treasury || 0;
    const status = productionStatus(world, settlement.id);
    if (status?.item === 'wealth') return false;
    if (status && status.buyCost > 0 && treasury + 1e-9 >= status.buyCost) return true;
    if (!kingdomThreatened(world, kingdom)) return false;
    const warriors = productionOptions(world, settlement.id).find((option) => option.item === 'warriors');
    return Boolean(warriors && !warriors.blocked && warriors.buyCost > 0
      && treasury + 1e-9 >= warriors.buyCost);
  }

  function findKingdom(world, id) {
    return (world.kingdoms || []).find((kingdom) => kingdom && kingdom.id === Number(id)) || null;
  }

  function findUnit(world, id) {
    return (world.units || []).find((unit) => unit && unit.id === Number(id)) || null;
  }

  function isMet(world, kingdomId) {
    if (!world?.campaign) return true;
    if (kingdomId === world.campaign.kingdomId) return true;
    return Array.isArray(world.campaign.met) && world.campaign.met.includes(kingdomId);
  }

  function findSettlement(world, id) {
    const wanted = Number(id);
    return activeSettlements(world).find((settlement) => settlement.id === wanted) || null;
  }

  function playerSettlements(world, kingdom) {
    return activeSettlements(world).filter((settlement) => settlement.kingdomId === kingdom.id);
  }

  function viewedSettlement(world, kingdom) {
    if (!kingdom) return null;
    const list = playerSettlements(world, kingdom);
    if (!list.length) return null;
    let settlement = list.find((candidate) => candidate.id === viewedSettlementId);
    if (!settlement) {
      settlement = list.find((candidate) => candidate.capital) || list[0];
      viewedSettlementId = settlement.id;
    }
    return settlement;
  }

  function rowIcon(iconName, color) {
    const style = color ? `border-left-color:${color}` : '';
    return h('span', { class: 'pc-camp-row-icon', style }, ic(iconName, 18));
  }

  /* --------------------------------------------------------------- mount */

  function mount({ topRow, top, bottom, stage }) {
    stageEl = stage;
    topEl = top;
    bottomEl = bottom;

    const crest = h('span', { class: 'pc-banner pc-camp-crest' });
    const name = h('strong', { class: 'pc-camp-name' });
    const turnChip = h('span', { class: 'pc-camp-turn' });
    const identity = h('div', { class: 'pc-camp-identity', hidden: true },
      crest,
      h('span', { class: 'pc-camp-identity-text' }, name, turnChip),
    );
    const overlayButton = topRow.querySelector('.pc-overlay-btn');
    topRow.insertBefore(identity, overlayButton || null);

    const scienceValue = h('strong', { class: 'pc-camp-chip-value' }, '+0.0');
    const scienceButton = h('button', {
      type: 'button', class: 'pc-camp-chip', 'data-chip': 'science',
      onclick: () => openResearch(),
    },
      h('span', { class: 'pc-camp-chip-icon' }, ic('technology', 15)),
      h('span', { class: 'pc-camp-chip-label' }, t('campaign.science')),
      scienceValue,
    );
    const goldValue = h('strong', { class: 'pc-camp-chip-value' }, '0');
    const goldNet = h('span', { class: 'pc-camp-chip-net' }, '+0.0');
    const goldButton = h('button', {
      type: 'button', class: 'pc-camp-chip', 'data-chip': 'gold',
      onclick: () => openCities(),
    },
      h('span', { class: 'pc-camp-chip-icon' }, ic('dot', 15)),
      h('span', { class: 'pc-camp-chip-label' }, t('campaign.gold')),
      goldValue,
      goldNet,
    );
    const citiesValue = h('strong', { class: 'pc-camp-chip-value' }, '0');
    const citiesButton = h('button', {
      type: 'button', class: 'pc-camp-chip', 'data-chip': 'cities',
      onclick: () => openCities(),
    },
      h('span', { class: 'pc-camp-chip-icon' }, ic('settlement', 15)),
      h('span', { class: 'pc-camp-chip-label' }, t('campaign.cities')),
      citiesValue,
    );
    const status = h('div', { class: 'pc-camp-status', hidden: true },
      h('div', { class: 'pc-camp-resources' }, scienceButton, goldButton, citiesButton),
    );
    top.append(status);

    const hint = h('div', { class: 'pc-camp-hint', hidden: true });

    const tabButtons = new Map();
    const tabStatuses = new Map();
    const tabNames = new Map();
    const tabRow = h('div', { class: 'pc-camp-tabs', role: 'group', 'aria-label': tabsLabel() });
    for (const tab of tabs) {
      const tabName = h('span', { class: 'pc-camp-tab-name' }, t(tab.labelKey));
      const tabStatus = h('span', { class: 'pc-camp-tab-status' }, '');
      const button = h('button', {
        type: 'button', class: 'pc-camp-tab', 'data-tab': tab.id, 'aria-pressed': 'false',
        onclick: () => tab.open(),
      },
        h('span', { class: 'pc-camp-tab-top' },
          h('span', { class: 'pc-camp-tab-icon', 'aria-hidden': 'true' }, ic(tab.icon, 14)),
          tabName,
        ),
        tabStatus,
      );
      tabButtons.set(tab.id, button);
      tabStatuses.set(tab.id, tabStatus);
      tabNames.set(tab.id, tabName);
      tabRow.append(button);
    }

    const actionIcon = h('span', { class: 'pc-camp-action-icon', 'aria-hidden': 'true' });
    const actionLabel = h('span', {
      class: 'pc-camp-action-label', 'aria-live': 'polite', 'aria-atomic': 'true',
    }, '');
    const actionButton = h('button', {
      type: 'button', class: 'pc-camp-action', 'data-mode': 'next',
      'aria-label': '', onclick: () => triggerAction(),
    }, actionIcon, actionLabel);

    const noticesBox = h('div', { class: 'pc-camp-notices', hidden: true });
    // Reserved slot: package D mounts the unit panel here, directly above the action button.
    const unitSlot = h('div', { class: 'pc-camp-units', 'data-slot': 'units', hidden: true });
    const bottomBox = h('section', {
      class: 'pc-camp-bottom', hidden: true, 'aria-label': tabsLabel(),
    }, hint, noticesBox, tabRow, unitSlot, actionButton);
    bottom.append(bottomBox);

    ui = {
      crest, name, identity, turnChip,
      scienceButton, scienceValue, goldButton, goldValue, goldNet, citiesButton, citiesValue,
      status, hint, tabButtons, tabStatuses, tabNames, tabRow,
      unitSlot, actionButton, actionIcon, actionLabel, noticesBox, bottomBox,
    };
  }

  /* ---------------------------------------------------------- world state */

  function syncIdentity(kingdom) {
    if (!ui) return;
    if (!kingdom) {
      ui.name.textContent = '';
      return;
    }
    const style = bannerStyle(kingdom.banner, kingdom.color);
    if (ui.crest.getAttribute('style') !== style) ui.crest.setAttribute('style', style);
    const glyph = bannerGlyph(kingdom.banner);
    if (ui.crest.textContent !== glyph) ui.crest.textContent = glyph;
    if (ui.name.textContent !== kingdom.name) ui.name.textContent = kingdom.name;
  }

  function attach(world) {
    if (!ui) return;
    if (currentTurn) {
      const stale = currentTurn;
      currentTurn = null;
      turnToken += 1;
      try { stale.resolve?.(null); } catch { /* superseded turn */ }
    }
    active = Boolean(world && isLead(world));
    if (stageEl) stageEl.classList.toggle('pc-lead', active);
    if (typeof document !== 'undefined') document.body.classList.toggle('pc-lead-mode', active);
    activeTab = null;
    warConfirmId = 0;
    viewedSettlementId = 0;
    selectedUnitId = 0;
    unitPathTarget = 0;
    unitPathPreview = null;
    unitAttack = null;
    unitResultText = '';
    unitPanelKey = '';
    unitOverlayKey = '';
    getRenderer()?.setUnitOverlay?.(null);
    notices = [];
    noticesDismissed = false;
    noticesExpanded = false;
    noticesDirty = true;
    ui.identity.hidden = !active;
    ui.status.hidden = !active;
    ui.bottomBox.hidden = !active;
    if (!active) {
      updateTabs();
      ui.noticesBox.hidden = true;
      ui.noticesBox.replaceChildren();
      if (ui.bottomBox) ui.bottomBox.classList.remove('pc-unit-open');
      return;
    }
    const campaign = world.campaign;
    outcomeShownKey = outcomeKey(campaign?.outcome || null);
    syncIdentity(playerKingdom(world));
    update();
  }

  function update() {
    if (!ui || !active) return;
    const world = getWorld();
    if (!world || !isLead(world)) return;
    const kingdom = playerKingdom(world);
    if (!kingdom) return;
    const campaign = world.campaign;
    viewedSettlement(world, kingdom);
    syncIdentity(kingdom);
    updateTop(world, campaign, kingdom);
    updateAction(world, campaign, kingdom);
    updateTabStatuses(world, campaign, kingdom);
    updateTabs();
    updateHint(campaign);
    updateUnitState(world, campaign, kingdom);
    if (noticesDirty) updateNotices();
  }

  function updateTop(world, campaign, kingdom) {
    const year = yearOf(world.tick);
    const seasonKey = ['spring', 'summer', 'autumn', 'winter'][seasonOf(world.tick)];
    const turnText = t('campaign.turnLine', {
      turn: campaign.turn,
      season: t(`season.${seasonKey}`),
      year: t('worldYear', { year }),
    });
    if (ui.turnChip.textContent !== turnText) ui.turnChip.textContent = turnText;

    const science = signed(sciencePerTurn(world, kingdom));
    if (ui.scienceValue.textContent !== science) ui.scienceValue.textContent = science;
    const scienceAria = `${t('campaign.science')} ${science}`;
    if (ui.scienceButton.getAttribute('aria-label') !== scienceAria) ui.scienceButton.setAttribute('aria-label', scienceAria);

    const treasury = number(kingdom.treasury || 0);
    const net = goldPerTurn(world, kingdom);
    const netText = signed(net);
    if (ui.goldValue.textContent !== String(treasury)) ui.goldValue.textContent = String(treasury);
    if (ui.goldNet.textContent !== netText) ui.goldNet.textContent = netText;
    ui.goldNet.classList.toggle('negative', net < -0.05);
    const goldAria = `${t('campaign.gold')} ${treasury} ${netText}`;
    if (ui.goldButton.getAttribute('aria-label') !== goldAria) ui.goldButton.setAttribute('aria-label', goldAria);

    const cities = number(playerSettlements(world, kingdom).length);
    if (ui.citiesValue.textContent !== String(cities)) ui.citiesValue.textContent = String(cities);
    const citiesAria = `${t('campaign.cities')} ${cities}`;
    if (ui.citiesButton.getAttribute('aria-label') !== citiesAria) ui.citiesButton.setAttribute('aria-label', citiesAria);
  }

  function updateAction(world, campaign, kingdom) {
    let decision = null;
    let mode = 'next';
    let label = t('campaign.actionNext');
    if (currentTurn) {
      mode = 'running';
      label = t('campaign.actionRunning');
    } else {
      decision = pendingDecisions(world)[0] || null;
      if (!decision) {
        mode = 'next';
        label = t('campaign.actionNext');
      } else if (decision.type === 'offer') {
        mode = 'offer';
        label = t('campaign.actionOffer');
      } else if (decision.type === 'research') {
        mode = 'research';
        label = t('campaign.researchSelect');
      } else if (decision.type === 'production') {
        const settlement = findSettlement(world, decision.settlementId);
        if (settlement) {
          mode = 'production';
          label = t('campaign.actionProduction', { city: settlement.name });
        } else {
          decision = null;
        }
      } else if (decision.type === 'unit') {
        const unit = findUnit(world, decision.unitId);
        if (unit) {
          mode = 'unit';
          label = t('campaign.actionUnit', { unit: t(`unit.${unit.type}`) });
        } else {
          decision = null;
        }
      }
    }
    if (ui.actionLabel.textContent !== label) ui.actionLabel.textContent = label;
    if (ui.actionButton.dataset.mode !== mode) ui.actionButton.dataset.mode = mode;
    ui.actionButton.dataset.decision = decision ? decision.type : '';
    ui.actionButton.disabled = Boolean(currentTurn);
    ui.actionButton.setAttribute('aria-label', label);
    ui.actionButton.setAttribute('aria-busy', currentTurn ? 'true' : 'false');
    const decisionIcons = { offer: 'peace', research: 'technology', production: 'settlement' };
    let actionIconName = decisionIcons[mode] || '';
    if (mode === 'unit' && decision) {
      const unit = findUnit(world, decision.unitId);
      actionIconName = unit ? (UNIT_ICONS[unit.type] || 'military') : 'military';
    }
    if (ui.actionIcon.dataset.icon !== actionIconName) {
      ui.actionIcon.dataset.icon = actionIconName;
      if (actionIconName) ui.actionIcon.replaceChildren(ic(actionIconName, 19));
      else ui.actionIcon.replaceChildren();
    }
  }

  function updateTabStatuses(world, campaign, kingdom) {
    const settlement = viewedSettlement(world, kingdom);
    let cityText = '';
    let cityTitle = t('campaign.cities');
    let cityPending = false;
    if (settlement) {
      const status = productionStatus(world, settlement.id);
      if (status) {
        const item = itemLabel(status.item);
        const turns = status.turns != null ? turnsLabel(status.turns) : t('campaign.waiting');
        if (status.item === 'wealth') {
          const gold = Math.round(cityProduction(world, settlement) * 0.25);
          cityText = t('campaign.wealthTab', { gold });
          cityTitle = `${t('campaign.cities')} · ${t('campaign.wealthLabel', { gold })}`;
        } else {
          // The narrow tab shows the remaining turns only; the full order stays in title/aria.
          cityText = status.turns != null ? turnsLabel(status.turns) : t('campaign.waiting');
          cityTitle = `${t('campaign.cities')} · ${item} · ${turns}`;
        }
      } else {
        cityText = t('campaign.pick');
        cityTitle = `${t('campaign.cities')} · ${cityText}`;
        cityPending = true;
      }
    }
    setTabStatus('cities', cityText, cityPending, cityTitle);

    let researchText = t('campaign.pick');
    let researchPending = true;
    let researchTitle = `${t('campaign.research')} · ${researchText}`;
    if (campaign.research) {
      const option = researchOptions(world).find((candidate) => candidate.key === campaign.research);
      const level = option ? option.level : (kingdom.tech?.[campaign.research] || 0) + 1;
      const name = `${t(`tech.${campaign.research}`)} ${roman(level)}`;
      const turns = option && option.turns != null ? turnsLabel(option.turns) : '—';
      // Compact visible text is just the remaining turns; full title keeps tech and level.
      researchText = option && option.turns != null ? turnsLabel(option.turns) : '—';
      researchPending = false;
      researchTitle = `${t('campaign.research')} · ${name} · ${turns}`;
    } else if (!researchOptions(world).length) {
      researchText = t('campaign.done');
      researchPending = false;
      researchTitle = `${t('campaign.research')} · ${researchText}`;
    }
    setTabStatus('research', researchText, researchPending, researchTitle);

    const rivals = activeKingdoms(world).filter((kingdomEntry) => kingdomEntry.id !== kingdom.id && isMet(world, kingdomEntry.id));
    const wars = rivals.filter((rival) => (kingdom.relations?.[rival.id]?.state || 'peace') === 'war').length;
    const diplomacyText = wars > 0 ? t('campaign.warCount', { n: wars }) : t('campaign.peaceStatus');
    setTabStatus('diplomacy', diplomacyText, false, `${t('campaign.diplomacy')} · ${diplomacyText}`);

    // The same full ranking as the victory sheet, so the two never disagree.
    const rankIndex = (victoryStatus(world).ranking || []).findIndex((entry) => entry.kingdomId === kingdom.id);
    const rankText = rankIndex >= 0 ? t('campaign.rank', { n: rankIndex + 1 }) : '—';
    setTabStatus('victory', rankText, false, `${t('campaign.victory')} · ${rankText}`);
  }

  function setTabStatus(id, text, pending, ariaLabel) {
    const status = ui.tabStatuses.get(id);
    if (status.textContent !== text) status.textContent = text;
    status.classList.toggle('pending', Boolean(pending));
    const button = ui.tabButtons.get(id);
    if (button) {
      if (button.dataset.status !== text) button.dataset.status = text;
      button.setAttribute('aria-label', ariaLabel);
      button.title = ariaLabel;
    }
  }

  function updateTabs() {
    if (!ui) return;
    for (const [id, button] of ui.tabButtons.entries()) {
      const on = activeTab === id;
      button.classList.toggle('active', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function updateHint(campaign) {
    const show = campaign.turn === 1 && !campaign.outcome;
    ui.hint.hidden = !show;
    if (show) {
      const text = t('campaign.hintFirst');
      if (ui.hint.textContent !== text) ui.hint.textContent = text;
    }
  }

  function updateNotices() {
    if (!ui) return;
    noticesDirty = false;
    const visible = noticesDismissed ? [] : notices.filter(Boolean);
    if (!visible.length) {
      ui.noticesBox.hidden = true;
      ui.noticesBox.replaceChildren();
      return;
    }
    const shown = noticesExpanded ? visible : visible.slice(0, 3);
    const extra = visible.length - shown.length;
    const close = h('button', {
      type: 'button', class: 'pc-camp-notice-close',
      'aria-label': t('campaign.dismissReport'), title: t('campaign.dismissReport'),
      onclick: () => {
        noticesDismissed = true;
        noticesExpanded = false;
        noticesDirty = true;
        updateNotices();
      },
    }, ic('close', 16));
    const more = extra > 0 ? h('button', {
      type: 'button', class: 'pc-camp-notice-more', 'data-more': extra,
      'aria-label': t('campaign.moreNoticesLabel', { n: extra }),
      onclick: () => {
        noticesExpanded = true;
        noticesDirty = true;
        updateNotices();
      },
    }, t('campaign.moreNotices', { n: extra })) : null;
    const card = h('div', {
      class: 'pc-camp-notice-card', role: 'region', 'aria-label': t('campaign.turnReport'),
    },
      ...shown.map((event, index) => h('button', {
        type: 'button', class: 'pc-camp-notice', 'data-notice': index,
        onclick: () => visitEvent(event),
      },
        h('span', { class: `pc-camp-notice-dot ${event.category || 'world'}` }),
        h('span', { class: 'pc-camp-notice-text' }, eventText(event)),
      )),
      more,
      close,
    );
    ui.noticesBox.hidden = false;
    ui.noticesBox.replaceChildren(card);
  }

  function visitEvent(event) {
    if (!event || event.x == null || event.y == null) return;
    const renderer = getRenderer();
    const zoom = Math.max(renderer.camera.zoom || 0, renderer.minZoom() * 2.2, 8);
    flyTo(event.x, event.y, zoom);
  }

  function labelDetail(settlement) {
    const world = getWorld();
    if (!world || !isLead(world)) return null;
    if (!settlement || !settlement.alive) return null;
    if ((settlement.siege || 0) > 0) return t('campaign.siegeLabel', { pct: Math.round(settlement.siege) });
    if (settlement.kingdomId !== world.campaign.kingdomId) return null;
    const status = productionStatus(world, settlement.id);
    if (!status) return t('campaign.chooseProduction');
    if (status.item === 'wealth') {
      return t('campaign.wealthLabel', { gold: Math.round(cityProduction(world, settlement) * 0.25) });
    }
    const building = itemLabel(status.item);
    if (status.turns == null) return `${building} · ${t('campaign.waiting')}`;
    return `${building} · ${turnsLabel(status.turns)}`;
  }

  /* ---------------------------------------------------------------- units */

  function unitAtPoint(world, x, y) {
    const player = playerKingdom(world);
    let best = null;
    let bestDistance = Infinity;
    for (const unit of world.units || []) {
      if (!unit || !(unit.hp > 0)) continue;
      if (player && unit.kingdomId !== player.id && !isVisible(world, unit.x, unit.y)) continue;
      const dx = x - (unit.x + 0.5);
      const dy = y - (unit.y + 0.5);
      if (Math.abs(dx) > 0.72 || dy > 0.72 || dy < -1.15) continue;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = unit;
      }
    }
    return best;
  }

  function settlementAtPoint(world, x, y) {
    let best = null;
    let bestDistance = Infinity;
    for (const settlement of activeSettlements(world)) {
      if (!settlement.alive) continue;
      if (!isExplored(world, settlement.x, settlement.y)) continue;
      const dx = x - settlement.x;
      const dy = y - settlement.y;
      if (Math.abs(dx) > 1.65 || Math.abs(dy) > 1.45) continue;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = settlement;
      }
    }
    return best;
  }

  function clearUnitChoice() {
    unitPathTarget = 0;
    unitPathPreview = null;
    unitAttack = null;
  }

  function clearUnitSelection() {
    selectedUnitId = 0;
    clearUnitChoice();
    unitResultText = '';
    update();
  }

  function fitSettlerCamera(world, unit) {
    const renderer = getRenderer();
    if (!renderer || !unit || unit.type !== 'settlers') return;
    if (typeof stopCameraFlight === 'function') stopCameraFlight();
    const stageRect = stageEl?.getBoundingClientRect?.();
    const topRect = topEl?.getBoundingClientRect?.();
    const bottomRect = bottomEl?.getBoundingClientRect?.();
    const cardRect = ui?.unitSlot && !ui.unitSlot.hidden ? ui.unitSlot.getBoundingClientRect() : null;
    let mapTop = 0;
    let mapBottom = renderer.height;
    if (stageRect && topRect) mapTop = Math.max(0, topRect.bottom - stageRect.top);
    if (stageRect) {
      let bottomPage = bottomRect ? bottomRect.top : stageRect.bottom;
      if (cardRect && cardRect.height > 0) bottomPage = Math.min(bottomPage, cardRect.top);
      mapBottom = Math.min(renderer.height, bottomPage - stageRect.top);
    }
    const site = suggestedSites(world, unit.id, 1)[0] || null;
    const points = [{ x: unit.x + 0.5, y: unit.y + 0.5 }];
    if (site) points.push({ x: site.x + 0.5, y: site.y + 0.5 });
    const width = renderer.width;
    const height = renderer.height;
    const pad = 16;
    const targetTop = mapTop + pad;
    const targetBottom = Math.max(targetTop + 1, mapBottom - pad);
    const inView = points.every((p) => {
      const screen = renderer.worldToScreen(p.x, p.y);
      return screen.x >= pad && screen.x <= width - pad && screen.y >= targetTop && screen.y <= targetBottom;
    });
    if (inView) return;
    const minX = Math.min(...points.map((p) => p.x));
    const maxX = Math.max(...points.map((p) => p.x));
    const minY = Math.min(...points.map((p) => p.y));
    const maxY = Math.max(...points.map((p) => p.y));
    const dx = Math.max(1, maxX - minX);
    const dy = Math.max(1, maxY - minY);
    const usableWidth = Math.max(20, width - pad * 2);
    const usableHeight = Math.max(20, targetBottom - targetTop);
    const maxZoom = typeof renderer.maxZoom === 'function' ? renderer.maxZoom() : 28;
    const minZoom = typeof renderer.minZoom === 'function' ? renderer.minZoom() : 1;
    const zoom = Math.max(minZoom * 0.85, Math.min(maxZoom,
      usableWidth / dx,
      usableHeight / dy,
    ));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const screenCenterY = height / 2 + (Number(renderer.viewOffsetY) || 0);
    const targetCenterY = (targetTop + targetBottom) / 2;
    const cameraY = midY - (targetCenterY - screenCenterY) / zoom;
    renderer.centerOn(midX, cameraY, zoom);
  }

  function selectUnit(unitId, { focus = false } = {}) {
    const world = getWorld();
    if (!world || !isLead(world)) return;
    const unit = findUnit(world, unitId);
    const player = playerKingdom(world);
    if (!unit || !player || unit.kingdomId !== player.id) return;
    if (selectedUnitId !== unit.id) unitResultText = '';
    selectedUnitId = unit.id;
    clearUnitChoice();
    if (focus && unit.type !== 'settlers') flyTo(unit.x + 0.5, unit.y + 0.5);
    updateOverlayForUnit(world, unit);
    update();
    if (unit.type === 'settlers') {
      fitSettlerCamera(world, unit);
    }
  }

  function moveSelectedUnit(world, unit, tileIndexValue) {
    const beforeX = unit.x;
    const beforeY = unit.y;
    const result = moveUnit(world, unit.id, tileIndexValue);
    if (!result.ok) {
      toast(t('campaign.cannotDo'));
      clearUnitChoice();
      return false;
    }
    if (unit.x !== beforeX || unit.y !== beforeY) {
      const renderer = getRenderer();
      const reduced = isReducedMotion();
      renderer?.animateUnit?.(
        unit.id, beforeX, beforeY, unit.x, unit.y,
        reduced ? 0 : Math.min(380, 160 + Math.hypot(unit.x - beforeX, unit.y - beforeY) * 45),
      );
    }
    clearUnitChoice();
    updateOverlayForUnit(world, unit);
    update();
    return true;
  }

  function setUnitStance(stance) {
    const world = getWorld();
    const unit = findUnit(world, selectedUnitId);
    if (!world || !unit) return;
    setStance(world, unit.id, stance);
    clearUnitSelection();
  }

  function foundSelectedCity() {
    const world = getWorld();
    const unit = findUnit(world, selectedUnitId);
    if (!world || !unit || unit.type !== 'settlers') return;
    const result = foundCity(world, unit.id);
    if (!result.ok) {
      toast(t('campaign.cannotDo'));
      update();
      return;
    }
    const settlement = world.maps?.settlements?.get?.(result.settlementId)
      || (world.settlements || []).find((entry) => entry && entry.id === result.settlementId);
    if (settlement) toast(t('campaign.cityFounded', { city: settlement.name }));
    selectedUnitId = 0;
    clearUnitChoice();
    unitResultText = '';
    getRenderer()?.invalidateAll?.();
    update();
  }

  function confirmUnitAttack() {
    const world = getWorld();
    const unit = findUnit(world, selectedUnitId);
    if (!world || !unit || !unitAttack) return;
    const target = unitAttack.target;
    const result = attack(world, unit.id, target);
    if (!result.ok) {
      toast(t('campaign.cannotDo'));
      unitAttack = null;
      update();
      return;
    }
    const text = t('campaign.attackResult', { enemy: result.damageToTarget, unit: result.damageToUnit });
    unitResultText = result.captured ? `${text} · ${t('campaign.capturedCity')}` : text;
    toast(unitResultText);
    unitAttack = null;
    clearUnitChoice();
    getRenderer()?.invalidateAll?.();
    update();
  }

  function unitOverlayData(world, unit) {
    if (!unit) return null;
    const reachable = unit.moves > 0 ? reachableTiles(world, unit.id) : new Map();
    const sites = unit.type === 'settlers' ? suggestedSites(world, unit.id, 3) : [];
    return {
      selectedUnitId: unit.id,
      reachable,
      path: unitPathPreview?.path || [],
      previewTarget: unitAttack?.target || null,
      attackTargets: attackTargets(world, unit.id),
      suggestedSites: sites,
    };
  }

  function updateOverlayForUnit(world, unit) {
    const renderer = getRenderer();
    if (!renderer) return;
    if (!unit) {
      unitOverlayKey = 'none';
      renderer.setUnitOverlay(null);
      return;
    }
    const key = [
      unit.id, unit.x, unit.y, Math.round(unit.moves * 10), Math.round(unit.hp),
      world.fogRevision || 0, world.campaign?.turn || 0, world.tick,
      unitPathTarget, (unitPathPreview?.path || []).join(','),
      unitAttack ? `${unitAttack.target.type}:${unitAttack.target.id}` : '',
      (world.units || []).length,
    ].join('|');
    if (key === unitOverlayKey) return;
    unitOverlayKey = key;
    renderer.setUnitOverlay(unitOverlayData(world, unit));
  }

  function updateUnitState(world, campaign, kingdom) {
    let unit = selectedUnitId ? findUnit(world, selectedUnitId) : null;
    if (unit && (unit.kingdomId !== kingdom.id || !(unit.hp > 0))) unit = null;
    if (!unit && selectedUnitId) {
      selectedUnitId = 0;
      clearUnitChoice();
      unitResultText = '';
    }
    if (unit && unitPathTarget) {
      const pathKey = `${unit.id}|${unit.x}|${unit.y}|${unitPathTarget}|${world.size}`;
      if (pathKey !== unitPathKey || !unitPathPreview) {
        const preview = pathPreview(world, unit.id, unitPathTarget);
        unitPathKey = pathKey;
        if (!preview) {
          unitPathTarget = 0;
          unitPathPreview = null;
        } else {
          unitPathPreview = preview;
        }
      }
    } else {
      unitPathPreview = null;
      unitPathKey = '';
    }
    if (unit && unitAttack) {
      const preview = attackPreview(world, unit.id, unitAttack.target);
      if (!preview) unitAttack = null;
      else unitAttack.preview = preview;
    }
    if (currentTurn && unit) unit = null;
    updateOverlayForUnit(world, currentTurn ? null : unit);
    updateUnitPanel(world, unit);
  }

  function updateUnitPanel(world, unit) {
    if (!ui?.unitSlot) return;
    if (ui.bottomBox) ui.bottomBox.classList.toggle('pc-unit-open', Boolean(unit));
    if (!unit) {
      if (!ui.unitSlot.hidden) {
        ui.unitSlot.hidden = true;
        ui.unitSlot.replaceChildren();
        syncViewInsets?.();
      }
      unitPanelKey = '';
      return;
    }
    const info = UNIT_INFO[unit.type] || UNIT_INFO.warriors;
    const site = unit.type === 'settlers' ? citySite(world, unit.x, unit.y) : null;
    const suggested = unit.type === 'settlers' ? suggestedSites(world, unit.id, 1) : [];
    const scoutCanExplore = unit.type === 'scout' ? canExplore(world, unit.id) : true;
    const preview = unitAttack?.preview || (unitAttack ? attackPreview(world, unit.id, unitAttack.target) : null);
    const key = [
      unit.id, unit.type, Math.round(unit.hp), Math.round(unit.moves * 10), unit.goal ?? '',
      unitPathPreview ? unitPathPreview.turns : '', unitPathTarget,
      preview ? `${preview.damageToTarget}:${preview.damageToUnit}:${preview.captures ? 1 : 0}` : '',
      unitAttack ? `${unitAttack.target.type}:${unitAttack.target.id}` : '',
      unitResultText, site ? `${site.ok ? 1 : 0}:${site.reason || ''}` : '', scoutCanExplore ? 1 : 0,
      suggested.length,
    ].join('|');
    if (key === unitPanelKey && !ui.unitSlot.hidden) return;
    unitPanelKey = key;
    const hp = Math.max(0, Math.round(unit.hp));
    const moves = Math.max(0, Math.floor(unit.moves + 0.001));
    const card = h('div', { class: 'pc-camp-unit-card', 'data-unit': unit.id, 'data-type': unit.type });
    const close = h('button', {
      type: 'button', class: 'pc-camp-unit-close', 'data-unit-action': 'deselect',
      'aria-label': t('close'), title: t('close'),
      onclick: () => clearUnitSelection(),
    }, ic('close', 15));
    card.append(h('div', { class: 'pc-camp-unit-head' },
      h('span', { class: 'pc-camp-unit-icon' }, ic(UNIT_ICONS[unit.type] || 'military', 18)),
      h('span', { class: 'pc-camp-unit-title' },
        h('strong', { class: 'pc-camp-unit-name' }, t(`unit.${unit.type}`)),
        h('small', { class: 'pc-camp-unit-stats' }, t('campaign.unitStats', {
          hp, maxHp: info.hp, moves, maxMoves: maxMoves(world, unit),
        })),
      ),
      close,
    ));
    if (unitPathPreview) {
      card.append(h('div', { class: 'pc-camp-unit-path' },
        h('strong', {}, t('campaign.pathTurns', { n: unitPathPreview.turns })),
        h('span', {}, t('campaign.pathConfirm')),
        h('button', {
          type: 'button', class: 'pc-camp-unit-btn pc-camp-unit-depart', 'data-unit-action': 'depart',
          onclick: () => {
            if (unitPathTarget) moveSelectedUnit(world, unit, unitPathTarget);
          },
        }, t('campaign.depart')),
      ));
    } else if (unit.type === 'settlers') {
      // Reserve the route row height so the camera fit before the first tap
      // already leaves room for the larger card after a route is previewed.
      card.append(h('div', { class: 'pc-camp-unit-path reserve', 'aria-hidden': 'true' }));
    }
    if (unitAttack && preview) {
      card.append(h('div', { class: 'pc-camp-unit-attack' },
        h('p', { class: 'pc-camp-unit-preview' }, t('campaign.attackPreview', {
          enemy: preview.damageToTarget, unit: preview.damageToUnit,
        })),
        preview.captures ? h('p', { class: 'pc-camp-unit-capture' }, t('campaign.attackCapture')) : null,
        h('button', {
          type: 'button', class: 'pc-camp-unit-btn primary', 'data-unit-action': 'attack',
          onclick: () => confirmUnitAttack(),
        }, t('campaign.attack')),
      ));
    }
    if (unitResultText) {
      card.append(h('div', { class: 'pc-camp-unit-result', role: 'status' }, unitResultText));
    }
    const actions = h('div', { class: 'pc-camp-unit-actions' });
    if (unit.type === 'settlers') {
      actions.append(h('button', {
        type: 'button', class: 'pc-camp-unit-btn primary', 'data-unit-action': 'found',
        disabled: !site?.ok,
        onclick: () => foundSelectedCity(),
      }, t('campaign.foundCity')));
      if (site && !site.ok) {
        card.append(h('p', {
          class: `pc-camp-unit-reason${site.reason === 'own' ? ' guidance' : ''}`,
        }, t(`campaign.siteReason.${site.reason || 'water'}`)));
      }
      if (suggested.length === 0) {
        card.append(h('p', { class: 'pc-camp-unit-nosites', role: 'status' }, t('campaign.noSuggestedSites')));
      }
    } else if (unit.type === 'scout') {
      actions.append(h('button', {
        type: 'button', class: 'pc-camp-unit-btn primary', 'data-unit-action': 'explore',
        disabled: !scoutCanExplore,
        onclick: () => setUnitStance('exploring'),
      }, t('campaign.autoExplore')));
      if (!scoutCanExplore) {
        card.append(h('p', { class: 'pc-camp-unit-reason' }, t('campaign.noExploration')));
      }
    } else if (unit.type === 'warriors') {
      actions.append(h('button', {
        type: 'button', class: 'pc-camp-unit-btn primary', 'data-unit-action': 'fortify',
        onclick: () => setUnitStance('fortified'),
      }, t('campaign.fortify')));
    }
    actions.append(h('button', {
      type: 'button', class: 'pc-camp-unit-btn', 'data-unit-action': 'skip',
      onclick: () => setUnitStance('skipped'),
    }, t('campaign.skipTurn')));
    card.append(actions);
    ui.unitSlot.hidden = false;
    ui.unitSlot.replaceChildren(card);
    syncViewInsets?.();
  }

  function handleMapTap(x, y) {
    const world = getWorld();
    if (!world || !isLead(world)) return false;
    if (currentTurn) return true;
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= world.size || y >= world.size) return true;
    const player = playerKingdom(world);
    if (!player) return false;
    const tx = Math.max(0, Math.min(world.size - 1, Math.floor(x)));
    const ty = Math.max(0, Math.min(world.size - 1, Math.floor(y)));
    const tileIndex = ty * world.size + tx;
    const tappedUnit = unitAtPoint(world, x, y);
    if (tappedUnit) {
      if (tappedUnit.kingdomId === player.id) {
        if (selectedUnitId !== tappedUnit.id) selectUnit(tappedUnit.id);
        return true;
      }
      if (selectedUnitId) {
        const preview = attackPreview(world, selectedUnitId, { type: 'unit', id: tappedUnit.id });
        if (preview) {
          unitAttack = { target: { type: 'unit', id: tappedUnit.id }, preview };
          unitPathTarget = 0;
          unitPathPreview = null;
          update();
          return true;
        }
        const relation = player.relations?.[tappedUnit.kingdomId];
        if ((relation?.state || 'peace') === 'war' && isVisible(world, tappedUnit.x, tappedUnit.y)) {
          toast(t('campaign.outOfRange'));
          return true;
        }
      }
      if (!isVisible(world, tappedUnit.x, tappedUnit.y)) return true;
      toast(t('campaign.cannotDo'));
      return true;
    }
    const settlement = settlementAtPoint(world, x, y);
    const selected = selectedUnitId ? findUnit(world, selectedUnitId) : null;
    if (selected && selected.kingdomId === player.id) {
      if (settlement && settlement.kingdomId !== player.id) {
        const relation = player.relations?.[settlement.kingdomId];
        const state = relation?.state || 'peace';
        if (state === 'war') {
          const preview = attackPreview(world, selected.id, { type: 'settlement', id: settlement.id });
          if (preview) {
            unitAttack = { target: { type: 'settlement', id: settlement.id }, preview };
            unitPathTarget = 0;
            unitPathPreview = null;
            update();
          } else {
            toast(t('campaign.outOfRange'));
          }
          return true;
        }
        if (isMet(world, settlement.kingdomId)) {
          clearUnitChoice();
          openDiplomacy();
          return true;
        }
        return true;
      }
      const reachable = selected.moves > 0 ? reachableTiles(world, selected.id) : new Map();
      if (reachable.has(tileIndex)) {
        moveSelectedUnit(world, selected, tileIndex);
        return true;
      }
      const preview = pathPreview(world, selected.id, tileIndex);
      if (preview) {
        if (unitPathTarget === tileIndex) {
          moveSelectedUnit(world, selected, tileIndex);
        } else {
          unitPathTarget = tileIndex;
          unitPathPreview = preview;
          unitAttack = null;
          update();
        }
        return true;
      }
      clearUnitSelection();
      return true;
    }
    if (settlement) {
      if (!isExplored(world, settlement.x, settlement.y)) return true;
      if (settlement.kingdomId === player.id) {
        viewedSettlementId = settlement.id;
        openProduction(settlement.id);
        return true;
      }
      if (!isMet(world, settlement.kingdomId)) return true;
      const state = player.relations?.[settlement.kingdomId]?.state || 'peace';
      if (state !== 'war') {
        openDiplomacy();
        return true;
      }
      return true;
    }
    if (!isExplored(world, tx, ty)) return true;
    return false;
  }

  /* -------------------------------------------------------------- actions */

  function triggerAction() {
    if (currentTurn) return;
    const world = getWorld();
    if (!world || !isLead(world)) return;
    const first = pendingDecisions(world)[0] || null;
    if (!first) {
      endTurn();
      return;
    }
    if (first.type === 'research') {
      openResearch();
      return;
    }
    if (first.type === 'offer') {
      openOffer(first.offerId);
      return;
    }
    if (first.type === 'production') {
      const settlement = findSettlement(world, first.settlementId);
      if (!settlement) return;
      viewedSettlementId = settlement.id;
      flyTo(settlement.x, settlement.y);
      update();
      openProduction(settlement.id);
      return;
    }
    if (first.type === 'unit') {
      const unit = findUnit(world, first.unitId);
      if (!unit) {
        update();
        return;
      }
      selectUnit(unit.id, { focus: true });
    }
  }

  function endTurn() {
    const world = getWorld();
    if (!world || !isLead(world)) return Promise.resolve(null);
    if (currentTurn) return currentTurn.promise;
    selectedUnitId = 0;
    unitPathTarget = 0;
    unitPathPreview = null;
    unitAttack = null;
    unitResultText = '';
    unitOverlayKey = '';
    getRenderer()?.setUnitOverlay?.(null);
    notices = [];
    noticesDismissed = false;
    noticesExpanded = false;
    noticesDirty = true;
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    const turn = {
      token: ++turnToken,
      world,
      done: 0,
      resolve,
      promise,
    };
    currentTurn = turn;
    update();
    if (isReducedMotion()) {
      Promise.resolve().then(() => {
        if (currentTurn !== turn) return;
        while (turn.done < TURN_TICKS) {
          stepWorld(world);
          turn.done += 1;
        }
        finishTurn(turn);
      });
    } else {
      const start = performance.now();
      const duration = 1000;
      const stepFrame = () => {
        if (currentTurn !== turn) return;
        const budgetStart = performance.now();
        while (turn.done < TURN_TICKS) {
          if (turn.done / TURN_TICKS > (performance.now() - start) / duration) break;
          stepWorld(world);
          turn.done += 1;
          if (performance.now() - budgetStart > 11) break;
        }
        if (turn.done < TURN_TICKS) requestAnimationFrame(stepFrame);
        else finishTurn(turn);
      };
      requestAnimationFrame(stepFrame);
    }
    return promise;
  }

  function finishTurn(turn) {
    if (currentTurn !== turn) return;
    currentTurn = null;
    const world = getWorld();
    if (!world || !isLead(world)) {
      try { turn.resolve(null); } catch { /* stale */ }
      return;
    }
    const result = completeTurn(world);
    if (result) {
      notices = Array.isArray(result.items) ? result.items.slice() : [];
      noticesDismissed = false;
      noticesExpanded = false;
      noticesDirty = true;
    }
    selectedUnitId = 0;
    unitPathTarget = 0;
    unitPathPreview = null;
    unitAttack = null;
    unitResultText = '';
    unitOverlayKey = '';
    getRenderer()?.setUnitOverlay?.(null);
    update();
    if (result) handleOutcome(world, result);
    const resolve = turn.resolve;
    let saving = Promise.resolve();
    try {
      if (typeof saveNow === 'function') saving = Promise.resolve(saveNow(true)).catch(() => undefined);
    } catch {
      saving = Promise.resolve();
    }
    saving.then(() => resolve(result));
  }

  function finishImmediately() {
    if (!currentTurn) return;
    const turn = currentTurn;
    const world = getWorld();
    if (!world || world !== turn.world || !isLead(world)) {
      currentTurn = null;
      return;
    }
    while (turn.done < TURN_TICKS) {
      stepWorld(world);
      turn.done += 1;
    }
    finishTurn(turn);
  }

  function handleOutcome(world, result) {
    const outcome = world.campaign?.outcome || result?.outcome || null;
    if (!outcome) {
      const wonder = (result?.items || []).find((event) => event.key === 'wonder' && event.kingdomId === world.campaign.kingdomId);
      if (wonder) openWonderSheet(wonder.params.building, wonder.params.settlement);
      return;
    }
    const key = outcomeKey(outcome);
    if (!key || key === outcomeShownKey) return;
    outcomeShownKey = key;
    openOutcomeSheet(outcome);
  }

  /* --------------------------------------------------------------- sheets */

  function openSheetWithTab(tabId, options) {
    activeTab = tabId;
    const sheet = showSheet({
      ...options,
      onClose: () => {
        if (activeTab === tabId) {
          activeTab = null;
          updateTabs();
        }
        if (options.onClose) options.onClose();
      },
    });
    updateTabs();
    return sheet;
  }

  function repaintSheet(sheet) {
    if (!sheet) return;
    const scroll = sheet.bodyNode.scrollTop;
    sheet.paintBody();
    sheet.bodyNode.scrollTop = scroll;
  }

  /** After finishing with gold: back to the map, or the reward card for a wonder. */
  function boughtItem(item, settlement) {
    closeSheet();
    update();
    if (WONDERS[item]) openWonderSheet(item, settlement.name);
  }

  function openWonderSheet(type, cityName) {
    const world = getWorld();
    if (!world || !WONDERS[type]) return;
    activeTab = null;
    updateTabs();
    showSheet({
      title: t(`building.${type}`),
      subtitle: playerKingdom(world)?.name || '',
      body: h('div', { class: 'pc-camp-sheet pc-camp-wonder' },
        wonderArt(type),
        h('p', { class: 'pc-camp-outcome-message' }, t('campaign.wonderDone', { city: cityName })),
        h('p', { class: 'pc-camp-wonder-bonus' }, bonusText(t, WONDERS[type])),
      ),
      iconName: 'bless',
      actions: [h('button', { type: 'button', class: 'pc-button primary', onclick: () => closeSheet() }, t('campaign.outcomeContinue'))],
    });
  }

  /** Who holds each wonder. A rival the player has not met stays unnamed. */
  function wonderRows(world) {
    return WONDER_TYPES.map((type) => {
      const city = world.maps.settlements.get(world.campaign.wonders[type]);
      const owner = findKingdom(world, city?.kingdomId);
      const mine = owner?.id === world.campaign.kingdomId;
      let status = t('campaign.wonderOpen');
      if (world.campaign.wonders[type]) status = owner && (mine || isMet(world, owner.id)) ? owner.name : t('campaign.wonderFar');
      return h('div', { class: `pc-camp-wonder-row${mine ? ' you' : ''}`, 'data-wonder': type },
        wonderArt(type),
        h('span', { class: 'pc-camp-row-main' },
          h('strong', {}, t(`building.${type}`)),
          h('small', {}, bonusText(t, WONDERS[type]))),
        h('span', { class: `pc-camp-badge${mine ? ' cur' : ''}` }, status));
    });
  }

  function openCityTab() {
    const world = getWorld();
    if (!world || !isLead(world)) return;
    const kingdom = playerKingdom(world);
    if (!kingdom) return;
    const list = playerSettlements(world, kingdom);
    if (list.length === 1) {
      viewedSettlementId = list[0].id;
      openProduction(list[0].id);
      return;
    }
    openCities();
  }

  function openCities() {
    const world = getWorld();
    if (!world || !isLead(world)) return;
    const kingdom = playerKingdom(world);
    if (!kingdom) return;
    const build = () => {
      const list = playerSettlements(world, kingdom)
        .slice()
        .sort((a, b) => Number(Boolean(b.capital)) - Number(Boolean(a.capital)) || a.id - b.id);
      const gold = number(kingdom.treasury || 0);
      const net = signed(goldPerTurn(world, kingdom));
      const rows = list.map((settlement) => {
        const status = productionStatus(world, settlement.id);
        const goldReady = goldReadyFor(world, kingdom, settlement);
        let summary = t('campaign.chooseProduction');
        if (status) {
          const item = itemLabel(status.item);
          const turns = status.turns != null ? turnsLabel(status.turns) : t('campaign.waiting');
          summary = status.item === 'wealth'
            ? t('campaign.wealthLabel', { gold: Math.round(cityProduction(world, settlement) * 0.25) })
            : `${item} · ${turns}`;
        }
        return h('button', {
          type: 'button',
          class: `pc-camp-row pc-camp-city-row${settlement.id === viewedSettlementId ? ' current' : ''}`,
          'data-city': settlement.id,
          onclick: () => {
            viewedSettlementId = settlement.id;
            flyTo(settlement.x, settlement.y);
            closeSheet();
            openProduction(settlement.id);
          },
        },
          rowIcon('settlement', kingdom.color),
          h('span', { class: 'pc-camp-row-main' },
            h('span', { class: 'pc-camp-row-head' },
              h('strong', { class: 'pc-camp-row-title' }, settlement.name),
              settlement.capital ? h('span', { class: 'pc-camp-badge' }, t('inspector.capitalBadge')) : null,
              settlement.id === viewedSettlementId ? h('span', { class: 'pc-camp-badge cur' }, t('campaign.viewing')) : null,
              goldReady ? h('span', { class: 'pc-camp-badge pc-camp-gold-ready' }, t('campaign.goldReady')) : null,
            ),
            h('span', { class: 'pc-camp-row-effect' },
              `${t('inspector.populationLabel')} ${whole(settlement.population)} · ${t(`stage.${STAGE_KEYS[settlement.stage] || 'camp'}`)}`),
            h('span', { class: 'pc-camp-row-meta' },
              h('span', { class: 'pc-camp-turns' }, summary),
              h('span', { class: 'pc-camp-change' }, t('campaign.changeProduction')),
            ),
          ),
        );
      });
      return h('div', { class: 'pc-camp-sheet pc-camp-cities-sheet' },
        h('p', { class: 'pc-camp-sheet-lead' }, t('campaign.goldLine', { gold, net })),
        h('div', { class: 'pc-camp-list' }, ...rows),
      );
    };
    openSheetWithTab('cities', {
      title: t('campaign.cities'),
      subtitle: kingdom.name,
      body: build,
      iconName: 'settlement',
      tall: true,
    });
  }

  function openResearch() {
    const world = getWorld();
    if (!world || !isLead(world)) return;
    const kingdom = playerKingdom(world);
    if (!kingdom) return;
    const build = () => {
      const options = researchOptions(world);
      const rate = signed(sciencePerTurn(world, kingdom));
      const lead = h('p', { class: 'pc-camp-sheet-lead' },
        t('campaign.scienceRate', { value: rate }));
      if (!options.length) {
        return h('div', { class: 'pc-camp-sheet pc-camp-research-sheet' },
          lead,
          h('p', { class: 'pc-camp-sheet-lead' }, t('campaign.allResearched')),
        );
      }
      const rows = options.map((option) => {
        const current = world.campaign.research === option.key;
        const title = `${t(`tech.${option.key}`)} ${roman(option.level)}`;
        const unlocks = (option.unlocks || []).map((key) => t(`building.${key}`));
        const turns = option.turns != null ? turnsLabel(option.turns) : '—';
        return h('button', {
          type: 'button',
          class: `pc-camp-row pc-camp-research-row${current ? ' current' : ''}`,
          'data-tech': option.key,
          onclick: () => {
            if (!setResearch(world, option.key)) return;
            closeSheet();
            update();
          },
        },
          rowIcon(TECH_ICONS[option.key] || 'technology', null),
          h('span', { class: 'pc-camp-row-main' },
            h('span', { class: 'pc-camp-row-head' },
              h('strong', { class: 'pc-camp-row-title' }, title),
              option.recommended ? h('span', { class: 'pc-camp-badge rec' }, t('campaign.recommended')) : null,
              current ? h('span', { class: 'pc-camp-badge cur' }, t('campaign.researching')) : null,
            ),
            h('span', { class: 'pc-camp-row-effect' }, t(`campaign.techHint.${option.key}`)),
            option.inspiration ? h('span', { class: `pc-camp-inspiration${option.inspiration.ready ? ' ready' : ''}` },
              option.inspiration.ready
                ? t('campaign.inspirationReady', { n: Math.round(INSPIRATION_DISCOUNT * 100) })
                : t('campaign.inspirationGoal', {
                  goal: t(`campaign.goal.${option.inspiration.metric}`),
                  value: number(option.inspiration.value),
                  total: number(option.inspiration.goal),
                  n: Math.round(INSPIRATION_DISCOUNT * 100),
                })) : null,
            h('span', { class: 'pc-camp-row-meta' },
              unlocks.length ? h('span', { class: 'pc-camp-unlocks' },
                t('campaign.unlocks', { list: unlocks.join(', ') })) : null,
              h('span', { class: 'pc-camp-turns' }, turns),
            ),
          ),
        );
      });
      return h('div', { class: 'pc-camp-sheet pc-camp-research-sheet' },
        lead,
        h('div', { class: 'pc-camp-list' }, ...rows),
      );
    };
    openSheetWithTab('research', {
      title: t('campaign.research'),
      subtitle: kingdom.name,
      body: build,
      iconName: 'technology',
      tall: true,
    });
  }

  function blockedReason(world, kingdom, option, info) {
    if (option.blocked === 'tech') {
      const missing = Object.entries(info?.tech || {})
        .filter(([key, level]) => (kingdom.tech?.[key] || 0) < level)
        .map(([key, level]) => `${t(`tech.${key}`)} ${roman(level)}`);
      return t('campaign.requiresTech', { tech: missing.join(' · ') });
    }
    if (option.blocked === 'stage') {
      const stageKey = STAGE_KEYS[option.needs] || 'hamlet';
      return t('campaign.requiresStage', { stage: t(`stage.${stageKey}`) });
    }
    if (option.blocked === 'elsewhere') return t('campaign.builtElsewhere');
    if (option.blocked === 'coast') return t('campaign.requiresCoast');
    if (option.blocked === 'site') return t('campaign.requiresSite');
    if (option.blocked === 'population') return t('campaign.requiresPopulation', { n: option.needs || info?.minPopulation || 14 });
    return '';
  }

  function openProduction(settlementId) {
    const world = getWorld();
    if (!world || !isLead(world)) return;
    const kingdom = playerKingdom(world);
    const settlement = findSettlement(world, settlementId);
    if (!kingdom || !settlement) {
      openCities();
      return;
    }
    viewedSettlementId = settlement.id;
    update();
    const build = () => {
      const status = productionStatus(world, settlement.id);
      const entry = world.campaign.production[settlement.id];
      const allOptions = productionOptions(world, settlement.id);
      const reaskOption = !status && entry?.reask ? allOptions.find((option) => option.item === entry.reask) : null;
      const currentItem = status ? entry.item : (entry?.item || (reaskOption ? reaskOption.item : null));
      const summaryResources = ['food', 'wood', 'stone', 'iron']
        .map((key) => `${t(`resource.${key}`)} ${whole(settlement.resources?.[key] || 0)}`)
        .join(' · ');
      const growth = growthStatus(world, settlement);
      const summary = h('div', { class: 'pc-camp-city-summary' },
        h('span', {}, `${t('inspector.populationLabel')} ${whole(settlement.population)}`),
        h('span', {}, summaryResources),
        growth ? h('span', { class: `pc-camp-growth${growth.blocked ? ' blocked' : ''}` },
          growth.blocked === 'homes' ? t('campaign.growthHomes')
            : growth.blocked ? t('campaign.growthUnrest') : t('campaign.growth', { goal: whole(growth.goal) })) : null,
        goldReadyFor(world, kingdom, settlement)
          ? h('span', { class: 'pc-camp-gold-ready' }, t('campaign.goldReady'))
          : null,
      );
      let currentBox = null;
      if (status && status.item === 'wealth') {
        currentBox = h('div', { class: 'pc-camp-current wealth' },
          h('div', { class: 'pc-camp-current-head' },
            h('strong', {}, itemLabel('wealth')),
            h('span', { class: 'pc-camp-badge cur' }, t('campaign.ongoing')),
            h('span', { class: 'pc-camp-turns' }, t('campaign.wealthRate', {
              gold: Math.round(cityProduction(world, settlement) * 0.25),
            })),
          ),
        );
      } else if (status) {
        const pct = status.work > 0
          ? Math.max(0, Math.min(100, ((status.progress || 0) / status.work) * 100))
          : 100;
        const missingText = Object.entries(status.missing || {})
          .map(([key, value]) => t('campaign.shortage', { resource: t(`resource.${key}`), amount: missingQty(value) }))
          .join(' · ');
        const canBuy = (kingdom.treasury || 0) + 1e-9 >= status.buyCost;
        const buy = h('button', {
          type: 'button', class: 'pc-camp-buy', 'data-buy': settlement.id,
          disabled: !canBuy,
          onclick: () => {
            const result = buyProduction(world, settlement.id);
            if (!result.ok) {
              toast(result.reason === 'gold' ? t('campaign.goldShort') : t('campaign.cannotDo'));
              return;
            }
            boughtItem(status.item, settlement);
          },
        }, t('campaign.buyNow', { gold: number(status.buyCost) }));
        currentBox = h('div', { class: 'pc-camp-current' },
          h('div', { class: 'pc-camp-current-head' },
            h('strong', {}, itemLabel(status.item)),
            h('span', { class: 'pc-camp-badge cur' }, t('campaign.inProgress')),
            h('span', { class: 'pc-camp-turns' },
              status.turns != null ? turnsLabel(status.turns) : t('campaign.waiting')),
          ),
          h('div', {
            class: 'pc-camp-bar', role: 'progressbar',
            'aria-valuemin': '0', 'aria-valuemax': String(status.work || 1),
            'aria-valuenow': String(Math.round(status.progress || 0)),
          }, h('span', { style: `width:${pct}%` })),
          missingText ? h('div', { class: 'pc-camp-missing' }, missingText) : null,
          buy,
          !canBuy ? h('div', { class: 'pc-camp-buy-note' }, t('campaign.goldShort')) : null,
        );
      } else if (reaskOption) {
        const missingText = Object.entries(reaskOption.missing || {})
          .map(([key, value]) => t('campaign.shortage', { resource: t(`resource.${key}`), amount: missingQty(value) }))
          .join(' · ');
        const canBuy = (kingdom.treasury || 0) + 1e-9 >= reaskOption.buyCost;
        const buy = h('button', {
          type: 'button', class: 'pc-camp-buy', 'data-buy': settlement.id,
          disabled: !canBuy,
          onclick: () => {
            const result = buyProduction(world, settlement.id);
            if (!result.ok) {
              toast(result.reason === 'gold' ? t('campaign.goldShort') : t('campaign.cannotDo'));
              return;
            }
            closeSheet();
            update();
          },
        }, t('campaign.buyNow', { gold: number(reaskOption.buyCost) }));
        currentBox = h('div', { class: 'pc-camp-current stalled', 'data-reask': reaskOption.item },
          h('div', { class: 'pc-camp-current-head' },
            h('strong', {}, itemLabel(reaskOption.item)),
            h('span', { class: 'pc-camp-badge cur' }, t('campaign.stalled')),
            h('span', { class: 'pc-camp-turns' }, t('campaign.waiting')),
          ),
          missingText ? h('div', { class: 'pc-camp-missing' }, missingText) : null,
          buy,
          !canBuy ? h('div', { class: 'pc-camp-buy-note' }, t('campaign.goldShort')) : null,
        );
      }
      const options = [...allOptions]
        .filter((option) => option.item !== currentItem)
        .sort((a, b) => Number(Boolean(a.blocked)) - Number(Boolean(b.blocked)));
      const rowFor = (option) => {
        const isUnit = option.kind === 'unit';
        const info = isUnit ? (UNIT_INFO[option.item] || {}) : (BUILDING_INFO[option.item] || {});
        const blocked = Boolean(option.blocked);
        const costText = Object.entries(option.cost || {})
          .map(([key, value]) => `${t(`resource.${key}`)} ${whole(value)}`)
          .join(' · ');
        const missingText = Object.entries(option.missing || {})
          .map(([key, value]) => t('campaign.shortage', { resource: t(`resource.${key}`), amount: missingQty(value) }))
          .join(' · ');
        let turnsText = '';
        if (!blocked && option.item === 'wealth') {
          turnsText = t('campaign.wealthRate', { gold: Math.round(cityProduction(world, settlement) * 0.25) });
        } else if (!blocked) {
          turnsText = option.turns != null ? turnsLabel(option.turns) : t('campaign.waiting');
        }
        const blockedText = blocked ? blockedReason(world, kingdom, option, info) : '';
        const label = isUnit ? t(`unit.${option.item}`) : t(`building.${option.item}`);
        const wonder = option.kind === 'wonder';
        const hint = wonder ? bonusText(t, WONDERS[option.item]) : isUnit ? t(`unitHint.${option.item}`) : t(`buildingHint.${option.item}`);
        const buyOption = !blocked && option.kind !== 'wealth'
          && Object.keys(option.missing || {}).length > 0
          && option.buyCost > 0
          && (kingdom.treasury || 0) + 1e-9 >= option.buyCost;
        const rowButton = h('button', {
          type: 'button',
          class: `pc-camp-row pc-camp-prod-row${blocked ? ' blocked' : ''}`,
          'data-item': option.item,
          'data-kind': option.kind || 'building',
          disabled: blocked,
          onclick: () => {
            if (blocked) return;
            if (!setProduction(world, settlement.id, option.item)) return;
            closeSheet();
            update();
          },
        },
          wonder ? wonderArt(option.item) : rowIcon(isUnit ? (UNIT_ICONS[option.item] || 'military') : (BUILDING_ICONS[option.item] || 'settlement'), info.color),
          h('span', { class: 'pc-camp-row-main' },
            h('span', { class: 'pc-camp-row-head' },
              h('strong', { class: 'pc-camp-row-title' }, label),
              option.recommended && !blocked ? h('span', { class: 'pc-camp-badge rec' }, t('campaign.recommended')) : null,
            ),
            h('span', { class: 'pc-camp-row-effect' }, hint),
            h('span', { class: 'pc-camp-row-meta' },
              costText ? h('span', { class: 'pc-camp-cost' }, costText) : null,
              turnsText ? h('span', { class: 'pc-camp-turns' }, turnsText) : null,
              missingText ? h('span', { class: 'pc-camp-missing' }, missingText) : null,
              blockedText ? h('span', { class: 'pc-camp-blocked' }, blockedText) : null,
            ),
          ),
        );
        if (!buyOption) return rowButton;
        return h('div', { class: 'pc-camp-prod', 'data-prod-item': option.item },
          rowButton,
          h('button', {
            type: 'button', class: 'pc-camp-row-buy',
            'data-buy-item': option.item, 'data-buy-settlement': settlement.id,
            onclick: () => {
              if (!setProduction(world, settlement.id, option.item)) {
                toast(t('campaign.cannotDo'));
                return;
              }
              const result = buyProduction(world, settlement.id);
              if (!result.ok) {
                toast(result.reason === 'gold' ? t('campaign.goldShort') : t('campaign.cannotDo'));
                return;
              }
              boughtItem(option.item, settlement);
            },
          }, t('campaign.buyNow', { gold: number(option.buyCost) })),
        );
      };
      const unitOptions = options.filter((option) => option.kind === 'unit').sort((a, b) => Number(Boolean(a.blocked)) - Number(Boolean(b.blocked)));
      const wonderOptions = options.filter((option) => option.kind === 'wonder');
      const buildingOptions = options.filter((option) => option.kind !== 'unit' && option.kind !== 'wonder').sort((a, b) => Number(Boolean(a.blocked)) - Number(Boolean(b.blocked)));
      const list = h('div', { class: 'pc-camp-list pc-camp-production-list' });
      if (unitOptions.length) {
        list.append(h('h3', { class: 'pc-camp-sheet-h pc-camp-group-h', 'data-group': 'units' }, t('campaign.unitsGroup')));
        for (const option of unitOptions) list.append(rowFor(option));
      }
      if (buildingOptions.length) {
        list.append(h('h3', { class: 'pc-camp-sheet-h pc-camp-group-h', 'data-group': 'buildings' }, t('campaign.buildingsGroup')));
        for (const option of buildingOptions) list.append(rowFor(option));
      }
      if (wonderOptions.length) {
        list.append(
          h('h3', { class: 'pc-camp-sheet-h pc-camp-group-h', 'data-group': 'wonders' }, t('campaign.wondersGroup')),
          h('p', { class: 'pc-camp-sheet-lead' }, t('campaign.wondersHint')),
        );
        for (const option of wonderOptions) list.append(rowFor(option));
      }
      return h('div', { class: 'pc-camp-sheet pc-camp-production-sheet' },
        summary,
        currentBox,
        list,
      );
    };
    openSheetWithTab('cities', {
      title: settlement.name,
      subtitle: `${t('campaign.production')} · ${t(`stage.${STAGE_KEYS[settlement.stage] || 'camp'}`)}${settlement.capital ? ` · ${t('inspector.capitalBadge')}` : ''}`,
      body: build,
      iconName: 'settlement',
      tall: true,
    });
  }

  function openDiplomacy() {
    const world = getWorld();
    if (!world || !isLead(world)) return;
    const player = playerKingdom(world);
    if (!player) return;
    warConfirmId = 0;
    let sheet = null;
    const repaint = () => repaintSheet(sheet);
    const doDiplomacy = (other, action) => {
      if (action === 'war' && warConfirmId !== other.id) {
        warConfirmId = other.id;
        repaint();
        return;
      }
      const result = performDiplomacy(world, other.id, action);
      if (!result.ok) {
        const reason = result.reason ? t(`campaign.reason.${result.reason}`) : t('campaign.cannotDo');
        toast(reason);
        repaint();
        return;
      }
      warConfirmId = 0;
      toast(t(`campaign.diplomacyResult.${action}`, { kingdom: other.name }));
      update();
      repaint();
    };
    const reasonText = (option, id, score) => {
      if (option.reason === 'score') {
        const need = id === 'alliance' ? 40 : 0;
        return t('campaign.needRelation', { need, now: Math.round(score) });
      }
      if (option.reason === 'market') return t('campaign.reason.market');
      return option.reason ? t(`campaign.reason.${option.reason}`) : '';
    };
    const traitLine = (kingdomId) => {
      const nation = NATIONS[world.campaign.nations?.[kingdomId]];
      return nation ? h('small', { class: 'pc-camp-trait' }, bonusText(t, nation.bonus)) : null;
    };
    const ownCard = () => NATIONS[world.campaign.nations?.[player.id]] && h('div', { class: 'pc-camp-own' },
      h('div', { class: 'pc-camp-rival-head' },
        h('span', { class: 'pc-banner pc-camp-rival-banner', style: bannerStyle(player.banner, player.color) }, bannerGlyph(player.banner)),
        h('div', { class: 'pc-camp-rival-text' },
          h('strong', {}, player.name),
          h('small', {}, t(`era.${ERA_NAMES[player.era] || ERA_NAMES[0]}`)),
          traitLine(player.id),
        ),
        h('span', { class: 'pc-camp-tag' }, t('campaign.yourCiv')),
      ),
    );
    const rivalCard = (other) => {
      const relation = player.relations?.[other.id] || { score: 0, state: 'peace', trade: false };
      const state = relation.state || 'peace';
      let relationText = t(`campaign.relation.${state === 'war' ? 'war' : state === 'alliance' ? 'alliance' : 'peace'}`);
      if (state !== 'war' && relation.trade) relationText += ` · ${t('campaign.relation.trade')}`;
      const rawScore = Number(relation.score) || 0;
      const score = Math.round(rawScore);
      const scoreText = `${score > 0 ? '+' : ''}${score}`;
      const options = diplomacyOptions(world, other.id);
      const byId = new Map(options.map((option) => [option.id, option]));
      const actions = [];
      for (const id of ['gift', 'trade', 'alliance', 'peace', 'war']) {
        const option = byId.get(id);
        if (!option) continue;
        if (option.reason === 'already' || option.reason === 'atWar') continue;
        if (id === 'war' && warConfirmId === other.id && option.enabled) {
          actions.push(h('div', { class: 'pc-camp-dip-confirm' },
            h('p', {}, t('campaign.confirmWar', { kingdom: other.name })),
            h('div', { class: 'pc-camp-confirm-row' },
              h('button', {
                type: 'button', class: 'pc-camp-small-btn', 'data-dip-action': 'cancel',
                onclick: () => { warConfirmId = 0; repaint(); },
              }, t('cancel')),
              h('button', {
                type: 'button', class: 'pc-camp-small-btn danger',
                'data-dip-action': 'war', 'data-confirm': 'true',
                onclick: () => doDiplomacy(other, 'war'),
              }, t('campaign.action.war')),
            ),
          ));
          continue;
        }
        const label = t(`campaign.action.${id}`);
        const reason = option.enabled ? '' : reasonText(option, id, rawScore);
        actions.push(h('button', {
          type: 'button',
          class: `pc-camp-dip-btn pc-camp-dip-${id}${option.enabled ? ' enabled' : ''}`,
          'data-dip-action': id,
          disabled: !option.enabled,
          onclick: () => {
            if (id === 'war' && warConfirmId !== other.id) {
              warConfirmId = other.id;
              repaint();
              return;
            }
            doDiplomacy(other, id);
          },
        },
          h('strong', {}, label),
          !option.enabled ? h('small', {}, reason) : null,
        ));
      }
      const style = bannerStyle(other.banner, other.color);
      const temper = world.campaign.tempers?.[other.id];
      return h('div', { class: 'pc-camp-rival', 'data-kingdom': other.id },
        h('div', { class: 'pc-camp-rival-head' },
          h('span', { class: 'pc-banner pc-camp-rival-banner', style }, bannerGlyph(other.banner)),
          h('div', { class: 'pc-camp-rival-text' },
            h('strong', {}, other.name),
            h('small', {}, `${t(`era.${ERA_NAMES[other.era] || ERA_NAMES[0]}`)} · ${t('campaign.relationScore', { score: scoreText })}`),
            traitLine(other.id),
            h('small', {}, [
              temper ? t(`campaign.temper.${temper}`) : '',
              t('campaign.power', { mine: whole(militaryPower(world, player)), theirs: whole(militaryPower(world, other)) }),
            ].filter(Boolean).join(' · ')),
          ),
          h('span', { class: `pc-camp-tag relation ${state}` }, relationText),
        ),
        h('div', { class: 'pc-camp-dip-actions' }, ...actions),
      );
    };
    const build = () => {
      const offers = (Array.isArray(world.campaign.offers) ? world.campaign.offers.slice() : [])
        .filter((offer) => isMet(world, offer.kingdomId));
      const rivals = activeKingdoms(world).filter((kingdom) => kingdom.id !== player.id && isMet(world, kingdom.id));
      const children = [];
      if (offers.length) {
        children.push(h('div', { class: 'pc-camp-offers' },
          h('h3', { class: 'pc-camp-sheet-h' }, t('campaign.offers')),
          ...offers.map((offer) => {
            const other = findKingdom(world, offer.kingdomId);
            const name = other?.name || '';
            return h('div', { class: 'pc-camp-offer' },
              h('p', {}, t(`campaign.offerMessage.${offer.kind}`, { kingdom: name })),
              h('div', { class: 'pc-camp-confirm-row' },
                h('button', {
                  type: 'button', class: 'pc-camp-small-btn', 'data-offer': offer.id, 'data-accept': 'false',
                  onclick: () => {
                    const result = resolveOffer(world, offer.id, false);
                    if (result.ok) toast(t('campaign.offerDeclined'));
                    update();
                    repaint();
                  },
                }, t('campaign.decline')),
                h('button', {
                  type: 'button', class: 'pc-camp-small-btn primary', 'data-offer': offer.id, 'data-accept': 'true',
                  onclick: () => {
                    const result = resolveOffer(world, offer.id, true);
                    if (result.ok) toast(t('campaign.offerAccepted', { kingdom: name }));
                    update();
                    repaint();
                  },
                }, t('campaign.accept')),
              ),
            );
          }),
        ));
      }
      const own = ownCard();
      if (own) children.push(own);
      if (!rivals.length) children.push(h('p', { class: 'pc-camp-sheet-lead' }, t('campaign.noKnownRivals')));
      for (const other of rivals) children.push(rivalCard(other));
      return h('div', { class: 'pc-camp-sheet pc-camp-diplomacy-sheet' }, ...children);
    };
    sheet = openSheetWithTab('diplomacy', {
      title: t('campaign.diplomacy'),
      subtitle: player.name,
      body: build,
      iconName: 'civ',
      tall: true,
    });
  }

  function openOffer(offerId) {
    const world = getWorld();
    if (!world || !isLead(world)) return;
    const offer = (world.campaign.offers || []).find((candidate) => candidate.id === Number(offerId));
    if (!offer) {
      update();
      return;
    }
    const other = findKingdom(world, offer.kingdomId);
    const name = other?.name || '';
    const style = other ? bannerStyle(other.banner, other.color) : '';
    const body = h('div', { class: 'pc-camp-sheet pc-camp-offer-sheet' },
      other ? h('div', { class: 'pc-camp-rival-head' },
        h('span', { class: 'pc-banner pc-camp-rival-banner', style }, bannerGlyph(other.banner)),
        h('div', { class: 'pc-camp-rival-text' },
          h('strong', {}, other.name),
          h('small', {}, t(`era.${ERA_NAMES[other.era] || ERA_NAMES[0]}`)),
        ),
      ) : null,
      h('p', { class: 'pc-camp-offer-text' }, t(`campaign.offerMessage.${offer.kind}`, { kingdom: name })),
      h('div', { class: 'pc-camp-confirm-row' },
        h('button', {
          type: 'button', class: 'pc-camp-small-btn', 'data-offer': offer.id, 'data-accept': 'false',
          onclick: () => {
            const result = resolveOffer(world, offer.id, false);
            if (result.ok) {
              toast(t('campaign.offerDeclined'));
              closeSheet();
            } else {
              toast(t('campaign.cannotDo'));
            }
            update();
          },
        }, t('campaign.decline')),
        h('button', {
          type: 'button', class: 'pc-camp-small-btn primary', 'data-offer': offer.id, 'data-accept': 'true',
          onclick: () => {
            const result = resolveOffer(world, offer.id, true);
            if (result.ok) {
              toast(t('campaign.offerAccepted', { kingdom: name }));
              closeSheet();
            } else {
              toast(t('campaign.cannotDo'));
            }
            update();
          },
        }, t('campaign.accept')),
      ),
    );
    openSheetWithTab('diplomacy', {
      title: t('campaign.offerTitle'),
      subtitle: name,
      body,
      iconName: 'peace',
      tall: false,
    });
  }

  function rankingList(world, ranking, playerId, limit = 0) {
    const entries = limit > 0 ? ranking.slice(0, limit) : ranking;
    return h('div', { class: 'pc-camp-ranking' },
      ...entries.map((entry, index) => {
        const kingdom = findKingdom(world, entry.kingdomId) || world.maps?.kingdoms?.get?.(entry.kingdomId) || null;
        const isPlayer = entry.kingdomId === playerId;
        const known = isPlayer || isMet(world, entry.kingdomId);
        if (!known) {
          return h('div', { class: 'pc-camp-rank unmet', 'data-unmet': 'true' },
            h('span', { class: 'pc-camp-rank-num' }, String(index + 1)),
            h('span', { class: 'pc-camp-rank-banner placeholder' }, '?'),
            h('span', { class: 'pc-camp-rank-main' },
              h('span', { class: 'pc-camp-rank-name' }, h('strong', {}, t('campaign.unmetCiv'))),
              h('small', {}, t('campaign.unmetHint')),
            ),
            h('strong', { class: 'pc-camp-rank-score' }, '?'),
          );
        }
        const style = kingdom ? bannerStyle(kingdom.banner, kingdom.color) : '';
        return h('div', { class: `pc-camp-rank${isPlayer ? ' you' : ''}`, 'data-kingdom': entry.kingdomId },
          h('span', { class: 'pc-camp-rank-num' }, String(index + 1)),
          kingdom
            ? h('span', { class: 'pc-banner pc-camp-rank-banner', style }, bannerGlyph(kingdom.banner))
            : h('span', { class: 'pc-camp-rank-banner placeholder' }, '?'),
          h('span', { class: 'pc-camp-rank-main' },
            h('span', { class: 'pc-camp-rank-name' },
              h('strong', {}, kingdom?.name || '—'),
              isPlayer ? h('span', { class: 'pc-camp-badge cur' }, t('campaign.victoryYou')) : null,
            ),
            h('small', {}, t('campaign.victoryStats', {
              population: number(entry.population),
              cities: number(entry.cities),
              tech: number(entry.tech),
              territory: number(entry.territory),
            }) + (entry.wonders ? ` · ${t('campaign.wonderCount', { n: entry.wonders })}` : '')),
          ),
          h('strong', { class: 'pc-camp-rank-score' }, number(entry.score)),
        );
      }),
    );
  }

  function victoryBar(kind, title, detail, ratio) {
    const pct = Math.max(0, Math.min(100, (ratio || 0) * 100));
    return h('div', { class: `pc-camp-vbar ${kind}` },
      h('div', { class: 'pc-camp-vbar-head' },
        h('strong', {}, title),
        h('span', {}, detail),
      ),
      h('div', { class: 'pc-camp-vbar-track' },
        h('span', { class: 'pc-camp-vbar-fill', style: `width:${pct}%` }),
      ),
    );
  }

  function openVictory() {
    const world = getWorld();
    if (!world || !isLead(world)) return;
    const kingdom = playerKingdom(world);
    if (!kingdom) return;
    const build = () => {
      const status = victoryStatus(world);
      const tech = totalTech(kingdom);
      const domTotal = status.domination.total || 0;
      const domHeld = status.domination.held || 0;
      return h('div', { class: 'pc-camp-sheet pc-camp-victory-sheet' },
        h('div', { class: 'pc-camp-victory-list' },
          victoryBar('domination', t('campaign.victoryDomination'),
            t('campaign.victoryCapitals', { held: domHeld, total: domTotal }),
            domTotal ? domHeld / domTotal : 0),
          victoryBar('science', t('campaign.victoryScience'),
            t('campaign.victoryTech', { tech, target: status.scienceTarget }),
            status.scienceTarget ? tech / status.scienceTarget : 0),
          victoryBar('score', t('campaign.victoryScore'),
            t('campaign.victoryTurn', { turn: status.turn, lastTurn: status.lastTurn }),
            status.lastTurn ? status.turn / status.lastTurn : 0),
        ),
        h('h3', { class: 'pc-camp-sheet-h' }, t('campaign.victoryRanking')),
        rankingList(world, status.ranking, kingdom.id),
        NATIONS[world.campaign.nations?.[kingdom.id]] ? [
          h('h3', { class: 'pc-camp-sheet-h' }, t('campaign.wondersGroup')),
          ...wonderRows(world),
        ] : null,
      );
    };
    openSheetWithTab('victory', {
      title: t('campaign.victory'),
      subtitle: `${kingdom.name} · ${t(`era.${ERA_NAMES[kingdom.era || 0] || ERA_NAMES[0]}`)}`,
      body: build,
      iconName: 'bless',
      tall: true,
    });
  }

  function openOutcomeSheet(outcome) {
    const world = getWorld();
    if (!world) return;
    const kingdom = playerKingdom(world);
    const status = victoryStatus(world);
    const victory = outcome.result === 'victory';
    let kindKey = 'scoreWin';
    if (outcome.kind === 'domination') kindKey = 'domination';
    else if (outcome.kind === 'conquered') kindKey = 'conquered';
    else if (outcome.kind === 'science') kindKey = victory ? 'scienceWin' : 'scienceLose';
    else if (outcome.kind === 'score') kindKey = victory ? 'scoreWin' : 'scoreLose';
    const style = kingdom ? bannerStyle(kingdom.banner, kingdom.color) : '';
    activeTab = null;
    updateTabs();
    const body = h('div', { class: 'pc-camp-sheet pc-camp-outcome' },
      kingdom ? h('span', { class: 'pc-banner pc-camp-outcome-crest', style }, bannerGlyph(kingdom.banner)) : null,
      h('p', { class: 'pc-camp-outcome-message' }, t(`campaign.outcomeMessage.${kindKey}`)),
      h('p', { class: 'pc-camp-outcome-turn' }, t('campaign.outcomeTurn', { turn: outcome.turn })),
      rankingList(world, status.ranking, kingdom?.id, 3),
    );
    showSheet({
      title: t(`campaign.outcomeTitle.${victory ? 'victory' : 'defeat'}`),
      subtitle: kingdom?.name || '',
      body,
      iconName: victory ? 'bless' : 'rebellion',
      tall: false,
      actions: [
        h('button', {
          type: 'button', class: 'pc-button secondary', 'data-outcome': 'new',
          onclick: () => { closeSheet(); openNewCampaignSheet(); },
        }, t('campaign.outcomeNewGame')),
        h('button', {
          type: 'button', class: 'pc-button primary', 'data-outcome': 'continue',
          onclick: () => { closeSheet(); update(); },
        }, t('campaign.outcomeContinue')),
      ],
    });
  }

  return {
    mount,
    attach,
    update,
    labelDetail,
    endTurn,
    decisions: () => pendingDecisions(getWorld()),
    triggerAction,
    handleMapTap,
    selectUnit,
    clearUnitSelection,
    finishImmediately,
    openCities,
    openResearch,
    openProduction,
    openDiplomacy,
    openVictory,
    openOutcomeSheet,
  };
}
