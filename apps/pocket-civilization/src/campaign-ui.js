/**
 * Turn-based campaign screen: HUD, sheets, action button and turn playback.
 * app.js owns the world and passes every helper this module needs.
 */

import {
  INSPIRATION_DISCOUNT, NATIONS, WONDERS, WONDER_TYPES,
} from './engine/campaign-rules.js';
import { bonusText } from './campaign-text.js';
import { cityOfUnit } from './engine/units.js';

const ROMAN = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
/** Map drawing shown for each technology: something it builds or improves. */
const TECH_ART = {
  agriculture: 'farm',
  construction: 'workshop',
  mining: 'mine',
  transport: 'scout',
  trade: 'market',
  medicine: 'house',
  military: 'warriors',
  governance: 'townHall',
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
    isExplored, isVisible, growthStatus, militaryPower, maxMoves, wonderArt, itemArt, openCityInfo, guide,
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
  let unitPathSince = 0;
  let guideStep = '';
  let blockedOpen = false;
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

  /** One choice in a sheet: drawing, name, one line of effect, and the result at the right. */
  function choiceRow({ className = '', art, title, badge = null, effect, lines = [], side, onclick, ...attributes }) {
    return h('button', { type: 'button', class: `pc-camp-row ${className}`, onclick, ...attributes },
      art,
      h('span', { class: 'pc-camp-row-main' },
        h('span', { class: 'pc-camp-row-head' }, h('strong', { class: 'pc-camp-row-title' }, title), badge),
        h('span', { class: 'pc-camp-row-effect' }, effect),
        ...lines,
      ),
      side ? h('span', { class: 'pc-camp-turns' }, side) : null,
    );
  }

  function recommendedBadge() {
    return h('span', { class: 'pc-camp-badge rec' }, t('campaign.recommended'));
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

    const guideText = h('p', {});
    const guideBox = h('div', { class: 'pc-camp-guide', hidden: true, role: 'status' },
      guideText,
      h('button', {
        type: 'button', class: 'pc-camp-guide-off',
        onclick: () => { guide.stop(); update(); },
      }, t('campaign.guideOff')),
    );
    const saveError = h('div', { class: 'pc-camp-save-error', hidden: true, role: 'alert' });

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
    const unitSlot = h('div', { class: 'pc-camp-units', 'data-slot': 'units', hidden: true });
    const floatBox = h('div', { class: 'pc-camp-float' }, saveError, noticesBox, guideBox, unitSlot);
    const bottomBox = h('section', {
      class: 'pc-camp-bottom', hidden: true, 'aria-label': tabsLabel(),
    },
      floatBox, tabRow, actionButton);
    bottom.append(bottomBox);

    ui = {
      crest, name, identity, turnChip,
      scienceButton, scienceValue, goldButton, goldValue, goldNet, citiesButton, citiesValue,
      status, guideBox, guideText, saveError, tabButtons, tabStatuses, tabNames, tabRow,
      unitSlot, actionButton, actionIcon, actionLabel, noticesBox, floatBox, bottomBox,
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
    updateUnitState(world, campaign, kingdom);
    updateAction(world);
    updateTabStatuses(world, campaign, kingdom);
    updateTabs();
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
    if (ui.turnChip.textContent !== turnText) {
      ui.turnChip.textContent = turnText;
      ui.turnChip.classList.remove('changed');
      void ui.turnChip.offsetWidth; // restarts the short highlight
      ui.turnChip.classList.add('changed');
    }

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

  function isWaiting(unit) {
    return unit.stance === 'ready' && unit.moves > 0 && unit.goal === null;
  }

  /** What the big button does for a unit, or null when it already follows an order. */
  function unitOrder(world, unit) {
    if (unit.id === selectedUnitId) {
      if (unitAttack) return { id: 'attack', label: t('campaign.attackNow'), run: () => confirmUnitAttack() };
      if (unitPathPreview) {
        return {
          id: 'depart',
          label: t('campaign.moveHere', { turns: turnsLabel(unitPathPreview.turns) }),
          run: () => moveSelectedUnit(world, unit, unitPathTarget),
        };
      }
    }
    if (unit.type === 'settlers' && citySite(world, unit.x, unit.y).ok) {
      return { id: 'found', label: t('campaign.foundCity'), run: () => foundCityWith(unit) };
    }
    if (unit.type === 'settlers' && unit.goal === null) {
      const site = suggestedSites(world, unit.id, 1)[0];
      if (site) return { id: 'site', label: t('campaign.showSite'), run: () => previewSite(world, unit, site) };
    }
    if (unit.type === 'scout' && unit.stance !== 'exploring' && canExplore(world, unit.id)) {
      return { id: 'explore', label: t('campaign.orderExplore'), run: () => giveStance(unit, 'exploring') };
    }
    if (unit.type === 'warriors' && unit.stance !== 'fortified') {
      return { id: 'fortify', label: t('campaign.orderFortify'), run: () => giveStance(unit, 'fortified') };
    }
    if (isWaiting(unit)) return { id: 'skip', label: t('campaign.orderSkip', { unit: t(`unit.${unit.type}`) }), run: () => giveStance(unit, 'skipped') };
    return null;
  }

  /** The one thing the big button does now. Its label always names what a press will do. */
  function nextAction(world) {
    if (currentTurn) return { mode: 'running', label: t('campaign.actionRunning'), icon: '' };
    const first = pendingDecisions(world)[0] || null;
    const decision = first?.type || '';
    const forUnit = (unit) => {
      const order = unit && unitOrder(world, unit);
      return order && { ...order, mode: 'unit', decision: 'unit', icon: UNIT_ICONS[unit.type] || 'military' };
    };
    const selected = forUnit(selectedUnitId ? findUnit(world, selectedUnitId) : null);
    if (selected) return selected;
    if (decision === 'offer') {
      return { mode: 'offer', decision, label: t('campaign.actionOffer'), icon: 'peace', run: () => openOffer(first.offerId) };
    }
    if (decision === 'research') {
      return { mode: 'research', decision, label: t('campaign.researchSelect'), icon: 'technology', run: () => openResearch() };
    }
    const city = decision === 'production' ? findSettlement(world, first.settlementId) : null;
    if (city) {
      return {
        mode: 'production', decision, icon: 'settlement',
        label: t('campaign.actionProduction', { city: city.name }),
        run: () => {
          viewedSettlementId = city.id;
          flyTo(city.x, city.y);
          openProduction(city.id);
        },
      };
    }
    const waiting = forUnit(decision === 'unit' ? findUnit(world, first.unitId) : null);
    if (waiting) return waiting;
    return { mode: 'next', decision: '', label: t('campaign.actionNext'), icon: '', run: () => endTurn() };
  }

  function updateAction(world) {
    const action = nextAction(world);
    const button = ui.actionButton;
    if (ui.actionLabel.textContent !== action.label) ui.actionLabel.textContent = action.label;
    if (button.dataset.mode !== action.mode) button.dataset.mode = action.mode;
    button.dataset.decision = action.decision || '';
    button.dataset.order = action.id || '';
    button.disabled = Boolean(currentTurn);
    button.setAttribute('aria-label', action.label);
    button.setAttribute('aria-busy', currentTurn ? 'true' : 'false');
    if (ui.actionIcon.dataset.icon !== action.icon) {
      ui.actionIcon.dataset.icon = action.icon;
      ui.actionIcon.replaceChildren(...(action.icon ? [ic(action.icon, 20)] : []));
    }
    updateGuide(world, action);
  }

  /** First-turn help: one line above the button, once per step, gone after the step is done. */
  function updateGuide(world, action) {
    const step = { research: 'research', production: 'production', explore: 'scout', next: 'next', site: 'settlers' }[action.id || action.mode] || '';
    if (guideStep && step !== guideStep && action.mode !== 'running') guide.done(guideStep);
    if (action.mode !== 'running') guideStep = step && guide.wants(step) ? step : '';
    const show = Boolean(guideStep) && !currentTurn && !world.campaign.outcome;
    ui.guideBox.hidden = !show;
    ui.actionButton.classList.toggle('guided', show);
    if (show) {
      const text = t(`campaign.guide.${guideStep}`);
      if (ui.guideText.textContent !== text) ui.guideText.textContent = text;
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

  function showSaveError(reason) {
    ui.saveError.hidden = !reason;
    ui.saveError.replaceChildren(...(reason ? [
      h('p', {}, t(reason === 'QuotaExceededError' ? 'campaign.saveFailedSpace' : 'campaign.saveFailed')),
      h('button', { type: 'button', class: 'pc-camp-small-btn', 'data-save-again': 'true', onclick: () => save() }, t('campaign.saveAgain')),
    ] : []));
  }

  /** Saves after a turn. A failure stays on screen until a later save works. */
  function save() {
    return Promise.resolve(saveNow()).then((error) => showSaveError(error?.name || (error ? 'error' : '')));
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
      if (Math.abs(dx) > 0.72 || dy > 0.72 || dy < -1.15 || (unit.id !== selectedUnitId && cityOfUnit(world, unit))) continue;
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

  /** Any part of a city counts: its center, a building or resident, or the ground around it. */
  function cityAround(world, x, y) {
    const object = getRenderer()?.pickObject?.(x, y);
    const homeId = object?.type === 'building' ? world.maps.buildings.get(object.id)?.settlementId
      : object?.type === 'human' ? world.maps.humans.get(object.id)?.homeId : 0;
    const near = findSettlement(world, homeId) || activeSettlements(world)
      .filter((city) => Math.hypot(city.x - x, city.y - y) <= 3.1)
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
    return near && isExplored(world, near.x, near.y) ? near : null;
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
    const cardRect = ui?.floatBox?.getBoundingClientRect() || null;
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

  function giveStance(unit, stance) {
    setStance(getWorld(), unit.id, stance);
    if (selectedUnitId !== unit.id) flyTo(unit.x + 0.5, unit.y + 0.5);
    if (stance === 'exploring') toast(t('campaign.exploreStarted'));
    clearUnitSelection();
  }

  /** Shows a route without moving. A second tap on the same tile, or the big button, departs. */
  function previewMove(tileIndexValue, preview) {
    unitPathTarget = tileIndexValue;
    unitPathPreview = preview;
    unitPathSince = performance.now();
    unitAttack = null;
    unitResultText = '';
    update();
  }

  function previewSite(world, unit, site) {
    if (selectedUnitId !== unit.id) selectUnit(unit.id);
    const tileIndexValue = site.y * world.size + site.x;
    const preview = pathPreview(world, unit.id, tileIndexValue);
    if (preview) previewMove(tileIndexValue, preview);
    fitSettlerCamera(world, unit);
  }

  function foundCityWith(unit) {
    const world = getWorld();
    const result = foundCity(world, unit.id);
    if (!result.ok) {
      toast(t('campaign.cannotDo'));
      update();
      return;
    }
    const settlement = findSettlement(world, result.settlementId);
    if (settlement) {
      toast(t('campaign.cityFounded', { city: settlement.name }));
      flyTo(settlement.x, settlement.y);
    }
    getRenderer()?.invalidateAll?.();
    clearUnitSelection();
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
    // The unit card shows the result; a lost unit has no card.
    if (!findUnit(world, unit.id)) toast(unitResultText);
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
      pathLabel: unitPathPreview ? t('campaign.moveHereTag') : '',
      pathSince: unitPathSince,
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

  /** One line that says what the unit can do right now. */
  function unitLine(world, unit) {
    if (unitAttack) {
      const { preview } = unitAttack;
      const text = t('campaign.attackPreview', { enemy: preview.damageToTarget, unit: preview.damageToUnit });
      return ['pc-camp-unit-preview', preview.captures ? `${text} ${t('campaign.attackCapture')}` : text];
    }
    if (unitPathPreview) return ['pc-camp-unit-path', t('campaign.pathConfirm')];
    if (unitResultText) return ['pc-camp-unit-result', unitResultText];
    if (unit.type === 'settlers') {
      const site = citySite(world, unit.x, unit.y);
      if (site.ok) return ['pc-camp-unit-ready', t('campaign.siteReady')];
      if (!suggestedSites(world, unit.id, 1).length) return ['pc-camp-unit-nosites', t('campaign.noSuggestedSites')];
      return ['pc-camp-unit-reason', t(`campaign.siteReason.${site.reason || 'water'}`)];
    }
    if (unit.type === 'scout' && !canExplore(world, unit.id)) return ['pc-camp-unit-reason', t('campaign.noExploration')];
    return ['pc-camp-unit-tip', t(unit.moves > 0 ? 'campaign.unitTip' : 'campaign.unitTired')];
  }

  function updateUnitPanel(world, unit) {
    if (!ui?.unitSlot) return;
    ui.bottomBox.classList.toggle('pc-unit-open', Boolean(unit));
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
    const hp = Math.max(0, Math.round(unit.hp));
    const moves = Math.max(0, Math.floor(unit.moves + 0.001));
    const [lineClass, line] = unitLine(world, unit);
    const waiting = isWaiting(unit);
    const key = [unit.id, hp, moves, lineClass, line, waiting].join('|');
    if (key === unitPanelKey && !ui.unitSlot.hidden) return;
    unitPanelKey = key;
    ui.unitSlot.hidden = false;
    ui.unitSlot.replaceChildren(h('div', { class: 'pc-camp-unit-card', 'data-unit': unit.id, 'data-type': unit.type },
      h('div', { class: 'pc-camp-unit-head' },
        itemArt(unit.type, playerKingdom(world)?.color),
        h('span', { class: 'pc-camp-unit-title' },
          h('strong', { class: 'pc-camp-unit-name' }, t(`unit.${unit.type}`)),
          h('small', { class: 'pc-camp-unit-stats' }, t('campaign.unitStats', {
            hp, maxHp: info.hp, moves, maxMoves: maxMoves(world, unit),
          })),
        ),
        h('button', {
          type: 'button', class: 'pc-camp-unit-close', 'data-unit-action': 'deselect',
          'aria-label': t('close'), title: t('close'),
          onclick: () => clearUnitSelection(),
        }, ic('close', 18)),
      ),
      h('div', { class: 'pc-camp-unit-row' },
        h('p', { class: `pc-camp-unit-line ${lineClass}`, role: 'status' }, line),
        waiting ? h('button', {
          type: 'button', class: 'pc-camp-small-btn', 'data-unit-action': 'skip',
          onclick: () => giveStance(unit, 'skipped'),
        }, t('campaign.skipTurn')) : null,
      ),
    ));
    syncViewInsets?.();
  }

  function handleMapTap(x, y) {
    const world = getWorld();
    if (!world || !isLead(world)) return false;
    if (currentTurn) return true;
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= world.size || y >= world.size) return true;
    const player = playerKingdom(world);
    if (!player) return false;
    const renderer = getRenderer();
    const point = renderer?.worldToScreen?.(x, y) || { x: -1, y: -1 };
    const selected = selectedUnitId ? findUnit(world, selectedUnitId) : null;
    const tappedUnit = findUnit(world, renderer?.unitAtScreen?.(point.x, point.y)) || unitAtPoint(world, x, y);
    if (tappedUnit) {
      if (tappedUnit.kingdomId === player.id) {
        if (selectedUnitId !== tappedUnit.id) selectUnit(tappedUnit.id);
        return true;
      }
      return tapRivalUnit(world, player, tappedUnit);
    }
    const plated = findSettlement(world, renderer?.cityAtScreen?.(point.x, point.y));
    const core = settlementAtPoint(world, x, y);
    if (selected) {
      const rival = [plated, core].find((city) => city && city.kingdomId !== player.id);
      if (rival) return tapRivalCity(world, player, rival, selected);
      if (core && cityOfUnit(world, selected)?.id === core.id) {
        clearUnitSelection();
        openProduction(core.id);
        return true;
      }
      const tileIndex = Math.floor(y) * world.size + Math.floor(x);
      const preview = pathPreview(world, selected.id, tileIndex);
      if (!preview) toast(t('campaign.cannotReach'));
      else if (!preview.path.length) {
        clearUnitChoice();
        update();
      } else if (unitPathTarget === tileIndex) moveSelectedUnit(world, selected, tileIndex);
      else previewMove(tileIndex, preview);
      return true;
    }
    const city = plated || core || cityAround(world, x, y);
    if (city?.kingdomId === player.id) {
      openProduction(city.id);
      return true;
    }
    if (city) return tapRivalCity(world, player, city, null);
    return !isExplored(world, Math.floor(x), Math.floor(y));
  }

  function tapRivalUnit(world, player, unit) {
    const target = { type: 'unit', id: unit.id };
    const preview = selectedUnitId ? attackPreview(world, selectedUnitId, target) : null;
    if (preview) {
      clearUnitChoice();
      unitAttack = { target, preview };
      update();
      return true;
    }
    if (!isVisible(world, unit.x, unit.y)) return true;
    const war = player.relations?.[unit.kingdomId]?.state === 'war';
    const owner = findKingdom(world, unit.kingdomId);
    toast(selectedUnitId && war ? t('campaign.outOfRange')
      : `${owner && isMet(world, owner.id) ? owner.name : t('campaign.unmetCiv')} · ${t(`unit.${unit.type}`)}`);
    return true;
  }

  function tapRivalCity(world, player, city, selected) {
    if (!isMet(world, city.kingdomId)) return true;
    const war = player.relations?.[city.kingdomId]?.state === 'war';
    if (selected && war) {
      const target = { type: 'settlement', id: city.id };
      const preview = attackPreview(world, selected.id, target);
      if (preview) {
        clearUnitChoice();
        unitAttack = { target, preview };
        update();
      } else toast(t('campaign.outOfRange'));
      return true;
    }
    clearUnitChoice();
    openDiplomacy();
    return true;
  }

  /* -------------------------------------------------------------- actions */

  function triggerAction() {
    const world = getWorld();
    if (currentTurn || !world || !isLead(world)) return;
    if (guideStep) guide.done(guideStep);
    nextAction(world).run();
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
    save().then(() => resolve(result));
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
        itemArt(type),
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
          itemArt(status?.item || 'townHall', kingdom.color),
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
        t('campaign.scienceRate', { value: rate, n: Math.round(INSPIRATION_DISCOUNT * 100) }));
      if (!options.length) {
        return h('div', { class: 'pc-camp-sheet pc-camp-research-sheet' },
          lead,
          h('p', { class: 'pc-camp-sheet-lead' }, t('campaign.allResearched')),
        );
      }
      const rowFor = (option) => {
        const current = world.campaign.research === option.key;
        const large = option.recommended && !world.campaign.research;
        const unlocks = (option.unlocks || []).map((key) => t(`building.${key}`));
        const { inspiration } = option;
        const effect = t(`campaign.techHint.${option.key}`);
        let why = effect;
        if (large && inspiration?.ready) why = t('campaign.why.inspired', { n: Math.round(INSPIRATION_DISCOUNT * 100) });
        else if (large && unlocks.length) why = t('campaign.why.unlocks', { list: unlocks.join(', ') });
        return choiceRow({
          className: `pc-camp-research-row${current ? ' current' : ''}${large ? ' large' : ''}`,
          'data-tech': option.key,
          art: itemArt(TECH_ART[option.key], kingdom.color),
          title: `${t(`tech.${option.key}`)} ${roman(option.level)}`,
          badge: current ? h('span', { class: 'pc-camp-badge cur' }, t('campaign.researching'))
            : option.recommended ? recommendedBadge() : null,
          effect: why,
          lines: [
            unlocks.length && why === effect ? h('span', { class: 'pc-camp-unlocks' }, t('campaign.unlocks', { list: unlocks.join(', ') })) : null,
            inspiration ? h('span', { class: `pc-camp-inspiration${inspiration.ready ? ' ready' : ''}` },
              h('span', { class: 'pc-camp-bar', 'aria-hidden': 'true' },
                h('span', { style: `width:${Math.min(100, (inspiration.value / inspiration.goal) * 100)}%` })),
              inspiration.ready
                ? t('campaign.inspirationReady', { n: Math.round(INSPIRATION_DISCOUNT * 100) })
                : t('campaign.inspirationGoal', {
                  goal: t(`campaign.goal.${inspiration.metric}`),
                  value: number(inspiration.value),
                  total: number(inspiration.goal),
                })) : null,
          ],
          side: option.turns != null ? turnsLabel(option.turns) : '—',
          onclick: () => {
            if (!setResearch(world, option.key)) return;
            closeSheet();
            update();
          },
        });
      };
      // What is being researched, or the advice while nothing is, comes first.
      const first = options.find((option) => (world.campaign.research
        ? option.key === world.campaign.research : option.recommended));
      const rows = [first, ...options.filter((option) => option !== first)].filter(Boolean).map(rowFor);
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
    blockedOpen = false;
    update();
    const missingLine = (missing) => {
      const text = Object.entries(missing || {})
        .map(([key, value]) => t('campaign.shortage', { resource: t(`resource.${key}`), amount: missingQty(value) }))
        .join(' · ');
      return text ? h('span', { class: 'pc-camp-missing' }, text) : null;
    };
    const buyButton = (className, price, item, attributes) => {
      const canBuy = (kingdom.treasury || 0) + 1e-9 >= price;
      return h('button', {
        type: 'button', class: className, disabled: !canBuy, ...attributes,
        onclick: () => {
          if (attributes['data-buy-item'] && !setProduction(world, settlement.id, item)) {
            toast(t('campaign.cannotDo'));
            return;
          }
          const result = buyProduction(world, settlement.id);
          if (!result.ok) {
            toast(result.reason === 'gold' ? t('campaign.goldShort') : t('campaign.cannotDo'));
            return;
          }
          boughtItem(item, settlement);
        },
      }, canBuy ? t('campaign.buyNow', { gold: number(price) }) : t('campaign.buyShort', { gold: number(price) }));
    };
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
      const foodLeft = growth ? Math.ceil(growth.goal - growth.food) : 0;
      const growthText = !growth ? '' : growth.blocked === 'homes' ? t('campaign.growthHomes')
        : growth.blocked ? t('campaign.growthUnrest')
          : foodLeft > 0 ? t('campaign.growth', { left: whole(foodLeft) }) : t('campaign.growthNext');
      const garrison = (world.units || []).filter((unit) => unit.kingdomId === kingdom.id
        && cityOfUnit(world, unit)?.id === settlement.id);
      const summary = h('div', { class: 'pc-camp-city-summary' },
        garrison.length ? h('div', { class: 'pc-camp-garrison', role: 'group', 'aria-label': t('campaign.garrison') },
          h('span', {}, t('campaign.garrison')),
          ...garrison.map((unit) => h('button', {
            type: 'button', class: 'pc-camp-small-btn', 'data-garrison': unit.id,
            onclick: () => {
              closeSheet();
              selectUnit(unit.id, { focus: true });
            },
          }, ic(UNIT_ICONS[unit.type] || 'military', 18), t(`unit.${unit.type}`)))) : null,
        h('div', { class: 'pc-camp-summary-end' },
          h('div', {},
            h('p', {}, summaryResources),
            growthText ? h('p', { class: `pc-camp-growth${growth.blocked ? ' blocked' : ''}` }, growthText) : null,
            goldReadyFor(world, kingdom, settlement)
              ? h('span', { class: 'pc-camp-badge pc-camp-gold-ready' }, t('campaign.goldReady')) : null,
          ),
          h('button', {
            type: 'button', class: 'pc-camp-text-btn', 'data-city-info': settlement.id,
            onclick: () => openCityInfo(settlement.id),
          }, t('campaign.cityInfo')),
        ),
      );
      const wealthRate = t('campaign.wealthRate', { gold: Math.round(cityProduction(world, settlement) * 0.25) });
      let currentBox = null;
      if (status && status.item === 'wealth') {
        currentBox = h('div', { class: 'pc-camp-current wealth' },
          h('div', { class: 'pc-camp-current-head' },
            itemArt('wealth'),
            h('strong', {}, itemLabel('wealth')),
            h('span', { class: 'pc-camp-badge cur' }, t('campaign.ongoing')),
            h('span', { class: 'pc-camp-turns' }, wealthRate),
          ),
        );
      } else if (status) {
        const pct = status.work > 0
          ? Math.max(0, Math.min(100, ((status.progress || 0) / status.work) * 100))
          : 100;
        currentBox = h('div', { class: 'pc-camp-current' },
          h('div', { class: 'pc-camp-current-head' },
            itemArt(status.item, kingdom.color),
            h('strong', {}, itemLabel(status.item)),
            h('span', { class: 'pc-camp-badge cur' }, t('campaign.inProgress')),
            h('span', { class: 'pc-camp-turns' },
              status.turns != null ? turnsLabel(status.turns) : t('campaign.waiting')),
          ),
          h('div', {
            class: 'pc-camp-bar', role: 'progressbar', 'aria-label': itemLabel(status.item),
            'aria-valuemin': '0', 'aria-valuemax': String(status.work || 1),
            'aria-valuenow': String(Math.round(status.progress || 0)),
          }, h('span', { style: `width:${pct}%` })),
          missingLine(status.missing),
          buyButton('pc-camp-buy', status.buyCost, status.item, { 'data-buy': settlement.id }),
        );
      } else if (reaskOption) {
        currentBox = h('div', { class: 'pc-camp-current stalled', 'data-reask': reaskOption.item },
          h('div', { class: 'pc-camp-current-head' },
            itemArt(reaskOption.item, kingdom.color),
            h('strong', {}, itemLabel(reaskOption.item)),
            h('span', { class: 'pc-camp-badge cur' }, t('campaign.stalled')),
            h('span', { class: 'pc-camp-turns' }, t('campaign.waiting')),
          ),
          missingLine(reaskOption.missing),
          buyButton('pc-camp-buy', reaskOption.buyCost, reaskOption.item, { 'data-buy': settlement.id }),
        );
      }
      const options = allOptions.filter((option) => option.item !== currentItem);
      const rowFor = (option) => {
        const { item, kind } = option;
        const blocked = Boolean(option.blocked);
        const info = kind === 'unit' ? UNIT_INFO[item] : BUILDING_INFO[item];
        const large = option.recommended && !blocked && !status;
        const effect = kind === 'wonder' ? bonusText(t, WONDERS[item]) : t(`${kind === 'unit' ? 'unitHint' : 'buildingHint'}.${item}`);
        const costText = Object.entries(option.cost || {})
          .map(([key, value]) => `${t(`resource.${key}`)} ${whole(value)}`).join(' · ');
        let side = '';
        if (item === 'wealth') side = t('campaign.ongoing');
        else if (!blocked) side = option.turns != null ? turnsLabel(option.turns) : t('campaign.waiting');
        const row = choiceRow({
          className: `pc-camp-prod-row${blocked ? ' blocked' : ''}${large ? ' large' : ''}`,
          'data-item': item, 'data-kind': kind, disabled: blocked,
          art: itemArt(item, kingdom.color),
          title: itemLabel(item),
          badge: option.recommended && !blocked ? recommendedBadge() : null,
          effect: large && kind !== 'wonder' ? t(`campaign.why.${item}`) : item === 'wealth' ? wealthRate : effect,
          lines: [
            costText && large ? h('span', { class: 'pc-camp-cost' }, costText) : null,
            large && item === 'wealth' ? h('span', { class: 'pc-camp-cost' }, wealthRate) : null,
            blocked ? null : missingLine(option.missing),
            blocked ? h('span', { class: 'pc-camp-blocked' }, blockedReason(world, kingdom, option, info)) : null,
          ],
          side,
          onclick: () => {
            if (!setProduction(world, settlement.id, item)) return;
            closeSheet();
            update();
          },
        });
        const canFinish = !blocked && kind !== 'wealth' && Object.keys(option.missing || {}).length > 0
          && option.buyCost > 0 && (kingdom.treasury || 0) + 1e-9 >= option.buyCost;
        if (!canFinish) return row;
        return h('div', { class: 'pc-camp-prod', 'data-prod-item': item }, row,
          buyButton('pc-camp-row-buy', option.buyCost, item, { 'data-buy-item': item, 'data-buy-settlement': settlement.id }));
      };
      const list = h('div', { class: 'pc-camp-list pc-camp-production-list' });
      const open = options.filter((option) => !option.blocked);
      const best = status ? null : open.find((option) => option.recommended);
      // Under threat the engine puts warriors that gold can finish first; keep them above the advice.
      const urgent = open[0]?.item === 'warriors' && open[0] !== best && kingdomThreatened(world, kingdom) ? open[0] : null;
      if (urgent) list.append(rowFor(urgent));
      if (best) list.append(rowFor(best));
      const group = (id, title, options) => {
        if (options.length) list.append(h('h3', { class: 'pc-camp-sheet-h pc-camp-group-h', 'data-group': id }, title), ...options.map(rowFor));
      };
      const rest = open.filter((option) => option !== best && option !== urgent);
      group('units', t('campaign.unitsGroup'), rest.filter((option) => option.kind === 'unit'));
      group('buildings', t('campaign.buildingsGroup'), rest.filter((option) => option.kind === 'building' || option.kind === 'wealth'));
      group('wonders', t('campaign.wondersTitle'), rest.filter((option) => option.kind === 'wonder'));
      const locked = options.filter((option) => option.blocked);
      if (locked.length) {
        const details = h('details', { class: 'pc-camp-locked', ontoggle: () => { blockedOpen = details.open; } },
          h('summary', {}, t('campaign.lockedCount', { n: locked.length })),
          ...locked.map(rowFor));
        details.open = blockedOpen;
        list.append(details);
      }
      return h('div', { class: 'pc-camp-sheet pc-camp-production-sheet' }, summary, currentBox, list);
    };
    openSheetWithTab('cities', {
      title: settlement.name,
      subtitle: `${t('inspector.populationLabel')} ${whole(settlement.population)} · ${t(`stage.${STAGE_KEYS[settlement.stage] || 'camp'}`)}${settlement.capital ? ` · ${t('inspector.capitalBadge')}` : ''}`,
      body: build,
      iconName: 'settlement',
      tall: true,
    });
  }

  /** Nobody met yet: says why, and offers the step that changes it. */
  function noRivals(world, player) {
    const scouts = (world.units || []).filter((unit) => unit.kingdomId === player.id && unit.type === 'scout');
    const idle = scouts.find((unit) => unit.stance !== 'exploring' && canExplore(world, unit.id));
    const city = viewedSettlement(world, player);
    let action = null;
    if (idle) {
      action = h('button', {
        type: 'button', class: 'pc-button primary',
        onclick: () => { closeSheet(); giveStance(idle, 'exploring'); },
      }, t('campaign.orderExplore'));
    } else if (!scouts.length && city) {
      action = h('button', {
        type: 'button', class: 'pc-button primary', onclick: () => openProduction(city.id),
      }, t('campaign.makeScout'));
    }
    return h('div', { class: 'pc-camp-empty' },
      h('p', {}, t(idle || !scouts.length ? 'campaign.noKnownRivals' : 'campaign.scoutsLooking')), action);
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
      if (!rivals.length) children.push(noRivals(world, player));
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
        h('p', { class: 'pc-camp-sheet-lead' }, t('campaign.victoryLead')),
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
