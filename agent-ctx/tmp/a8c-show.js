(() => {
  const g = globalThis.__game;
  if (!g || !g.scene) return JSON.stringify({ boot: false });
  g.Core.settings.putBool('campaignselect', true);
  g.UI.campaign.show();
  const c = g.UI.campaign;
  return JSON.stringify({ boot: true, campaignShown: c.isShown(), planet: c.planet && c.planet.name });
})()
