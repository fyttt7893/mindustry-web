window.__sampler.add(12,'v1-show',function(){window.__game.UI.settings.show()});
window.__sampler.add(34,'v1-graphics',function(){var b=window.__vh.findBtn(window.__game.UI.settings,'Graphics');b&&b.fireClick()});
window.__sampler.add(58,'v1-slider',function(){var s=window.__vh.firstOf(window.__game.UI.settings,'Slider');if(s){window.__sampler.sliderFrom=window.__vh.nudgeSlider(s);window.__sampler.sliderTo=s.getValue()}});
window.__sampler.add(88,'v1-back1',function(){var b=window.__vh.findBtn(window.__game.UI.settings,'Back');b&&b.fireClick()});
window.__sampler.add(108,'v1-back2',function(){var b=window.__vh.findBtn(window.__game.UI.settings,'Back');b&&b.fireClick()});
window.__sampler.add(140,'v1-menu-check',function(){});
'v1-planned'
