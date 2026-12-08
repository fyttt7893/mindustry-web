# W12-A2b Progress — UI text placement/alignment (fix track, NO browser)

Successor of failed W12-A2 (which left 13 analysis scripts, 1 milestone).

Task: round-6 complaint #3 POSITION aspect only (boldness = A1b):
FPS display, tutorial objective label, main-menu version string, settings
dialog rows (inline vertical offset 行内上下偏移). Fix vs Java 1:1.

Ownership:
- src/game/mindustry/ui/dialogs.ts (settings dialog ONLY)
- src/game/mindustry/ui/hud.ts (fps/wave/label sections ONLY — NOT build bar = A8 LANDED)
- src/game/mindustry/ui/mainmenu.ts (version label ONLY)
- src/game/mindustry/ui/dialogs-messages.ts (tutorial label position ONLY)

Java ground truth (from W12-D3.md, verified citations):
- S1 FPS: HudFragment L550-574 — fps table name "fps/ping", touchable disabled,
  top().left().margin(4), visible = settings.fps && shown; sits in the SAME
  table row as the wave-status table (to its RIGHT). Rows .left().style(Styles.outlineLabel):
  1. IntFormat("fps") "FPS: {0}", 2. desktop "Mem: {0}mb" (javaHeapMB),
  3. "Ping: {0}ms" only net client, 4. "TPS: {0}" only net client.
  Setting "fps" default FALSE (SettingsMenuDialog L524).
- S2 Version: MenuFragment L112-131 — versionText = (build==-1?"[#fc8140aa]":"[#ffffffba]")
  + Version.combined(); Fonts.outline white, draw(versionText, fx, fy−logoh/2−Scl.scl(2), Align.center),
  fx=(int)(width/2), fy=(int)(height−6−logoh)+logoh/2. Logo "logo" 768x107 @sprites4.
  "[lightgray]v[accent]" format is NON-VANILLA (D3 flagged; verify renderer).
- S3 Settings rows: SettingsTable left() L701-706.
  CheckSetting L818-841: Button(Styles.grayt)+bg(Styles.grayPanel #1a1a1a) margin(10);
  check Image size 32 padRight 8 padLeft −4; title = plain Label (Fonts.def, NO outline);
  cell minWidth(min(500,width/1.2/Scl)) fillX height(45) left() padTop(7).
  SliderSetting L859-882: stack(slider, content); content Table margin(3,33,3,33) —
  T/B 33 (slider band shows through); title outlineLabel .left().growX().wrap(),
  value outlineLabel .padLeft(10).right(); stack .width(min(width/1.2/Scl,500)).left().padTop(4).

## Milestones
- [2026-06-14] Brief + D3 spec read (S1/S2/S3 extracted above). Progress file created.
  Next: read our port files, run A2's measurement scripts, Java audit.
