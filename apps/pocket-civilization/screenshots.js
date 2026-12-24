/** Store screenshots. Not part of the package. */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ready(page) {
  await page.waitForFunction(() => Boolean(window.__pocketCivilization?.getWorld?.()), { timeout: 60000 });
  await wait(350);
}

async function startCampaign(page, seed, nation = 'egypt') {
  await page.evaluate(({ seed: value, nation: chosen }) => {
    window.__pocketCivilization.campaign({
      seed: value, size: 128, type: 'continents', rivals: 2, nation: chosen,
    });
  }, { seed, nation });
  await wait(550);
}

async function cleanFloaters(page) {
  await page.evaluate(() => {
    document.querySelector('.mk-toast')?.remove();
    const close = document.querySelector('.pc-camp-notice-close');
    if (close) close.click();
    document.activeElement?.blur?.();
  });
  await wait(120);
}

async function advanceCampaign(page, turns) {
  await page.evaluate(async (count) => {
    const pc = window.__pocketCivilization;
    const w = pc.getWorld();
    const C = await import('./engine/campaign.js');
    const CS = await import('./engine/campaign-state.js');
    const U = await import('./engine/units.js');
    const sim = await import('./engine/sim.js');
    const player = CS.playerKingdom(w);
    for (let t = 0; t < count; t += 1) {
      if (w.campaign.research === null) {
        const pick = C.researchOptions(w).find((option) => option.recommended);
        if (pick) C.setResearch(w, pick.key);
      }
      for (const settlement of w.settlements) {
        if (!settlement.alive || settlement.kingdomId !== player.id) continue;
        if (w.campaign.production[settlement.id]?.item) {
          const status = C.productionStatus(w, settlement.id);
          if (status && status.turns != null) continue;
          const current = w.campaign.production[settlement.id].item;
          const better = C.productionOptions(w, settlement.id).find((option) => option.recommended && !option.blocked);
          if (better && better.item !== current) C.setProduction(w, settlement.id, better.item);
          continue;
        }
        const options = C.productionOptions(w, settlement.id);
        const pick = options.find((option) => option.recommended && !option.blocked)
          || options.find((option) => !option.blocked && option.turns != null)
          || options.find((option) => !option.blocked);
        if (pick) C.setProduction(w, settlement.id, pick.item);
      }
      for (const unit of [...(w.units || [])]) {
        if (!unit || unit.kingdomId !== player.id) continue;
        if (unit.type === 'scout') {
          if (unit.stance !== 'exploring') U.setStance(w, unit.id, 'exploring');
          continue;
        }
        if (unit.type === 'settlers') {
          if (U.citySite(w, unit.x, unit.y).ok) {
            U.foundCity(w, unit.id);
            continue;
          }
          if (unit.goal === null) {
            const sites = U.suggestedSites(w, unit.id, 3);
            if (sites.length) U.moveUnit(w, unit.id, sites[0].y * w.size + sites[0].x);
          }
          continue;
        }
        if (unit.stance === 'ready' && unit.moves > 0 && unit.goal === null) U.setStance(w, unit.id, 'fortified');
      }
      for (const offer of [...w.campaign.offers]) C.resolveOffer(w, offer.id, true);
      for (let i = 0; i < 90; i += 1) sim.stepWorld(w);
      const result = C.completeTurn(w);
      if (!result) break;
    }
    pc.getRenderer().invalidateAll();
  }, turns);
  await wait(500);
}

async function meetAllRivals(page) {
  await page.evaluate(`(async () => {
    const w = window.__pocketCivilization.getWorld();
    const fog = await import('./engine/fog.js');
    const state = await import('./engine/campaign-state.js');
    const player = state.playerKingdom(w);
    for (const kingdom of w.kingdoms) {
      if (!kingdom || !kingdom.active || kingdom.id === player.id) continue;
      const capital = w.maps.settlements.get(kingdom.capitalId);
      if (capital) fog.revealAround(w, capital.x, capital.y, 3);
    }
    fog.refreshVision(w);
  })()`);
  await wait(180);
}

module.exports = {
  shots: [
    {
      name: '0-first-turn',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await startCampaign(page, 'STORE-FIRST-TURN', 'rome');
        await cleanFloaters(page);
        await wait(250);
      },
    },
    {
      name: '1-units-and-fog',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await startCampaign(page, 'STORE-C', 'mongolia');
        await advanceCampaign(page, 4);
        await cleanFloaters(page);
        await page.evaluate(async () => {
          const pc = window.__pocketCivilization;
          const w = pc.getWorld();
          const U = await import('./engine/units.js');
          const scout = w.units.find((unit) => unit.kingdomId === w.campaign.kingdomId && unit.type === 'scout');
          if (!scout) return;
          U.setStance(w, scout.id, 'ready');
          scout.moves = U.UNIT_INFO.scout.moves;
          pc.getRenderer().invalidateAll();
          pc.setCamera(scout.x + 0.5, scout.y + 0.5, 11);
          pc.selectUnit(scout.id);
        });
        await wait(700);
        await cleanFloaters(page);
      },
    },
    {
      name: '2-research',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await startCampaign(page, 'STORE-RESEARCH', 'korea');
        await cleanFloaters(page);
        await page.click('[data-tab="research"]');
        await page.waitForSelector('.pc-camp-research-row');
        await wait(350);
      },
    },
    {
      name: '3-midgame-cities',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await startCampaign(page, 'STORE-MID', 'egypt');
        await advanceCampaign(page, 34);
        await cleanFloaters(page);
        await page.evaluate(() => {
          const pc = window.__pocketCivilization;
          const w = pc.getWorld();
          const player = w.kingdoms.find((kingdom) => kingdom.id === w.campaign.kingdomId);
          const cities = w.settlements.filter((settlement) => settlement.alive && settlement.kingdomId === player.id);
          if (!cities.length) return;
          const minX = Math.min(...cities.map((city) => city.x));
          const maxX = Math.max(...cities.map((city) => city.x));
          const minY = Math.min(...cities.map((city) => city.y));
          const maxY = Math.max(...cities.map((city) => city.y));
          const spanX = maxX - minX + 22;
          const spanY = maxY - minY + 24;
          const zoom = Math.max(4.8, Math.min(9, 350 / spanX, 520 / spanY));
          pc.setCamera((minX + maxX) / 2 + 0.5, (minY + maxY) / 2 + 1, zoom);
        });
        await wait(650);
        await cleanFloaters(page);
      },
    },
    {
      name: '4-victory',
      scheme: 'light',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await startCampaign(page, 'STORE-VICTORY', 'greece');
        await advanceCampaign(page, 54);
        await meetAllRivals(page);
        await cleanFloaters(page);
        await page.click('[data-tab="victory"]');
        await page.waitForSelector('.pc-camp-victory-sheet');
        await wait(400);
      },
    },
    {
      name: '5-choose-nation',
      scheme: 'dark',
      locale: 'en-US',
      before: async (page) => {
        await ready(page);
        await startCampaign(page, 'STORE-NATION', 'egypt');
        await page.click('.pc-icon-btn.pc-menu');
        await page.waitForSelector('.pc-menu-row.primary');
        await page.click('.pc-menu-row.primary');
        await page.waitForSelector('.pc-nation-grid');
        await page.click('[data-nation="egypt"]');
        await cleanFloaters(page);
        await wait(250);
      },
    },
  ],
};
