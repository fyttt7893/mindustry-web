# W11-A6 Progress — 3D Planet Renderer (PlanetDialog orbit + real 3D planet)

## Task summary
- Complaints #5 (planet-select page renders wrong) + #6 (mouse planet rotation wrong).
- Current port draws a procedural 2D sphere approximation (dialogs-campaign.ts header admits 3D planet meshes + atmosphere are unported).
- Replace with real 3D planet renderer + Java's exact orbit input, as a SHARED module (also serves menu background in batch 2).

## Ownership (batch 1)
- NEW `src/game/arc/graphics/camera3d.ts`
- NEW `src/game/mindustry/graphics/planet3d.ts`
- `src/game/mindustry/ui/dialogs-campaign.ts`
- Browser: YES, one short session at END only.

## Milestones
- [ ] M0: brief read, files located
- [ ] M1: Camera3D + PlanetGrid/PlanetMesh port (per-vertex elevation + biome color)
- [ ] M2: WebGL rendering (shader port), atmosphere rim, clouds, sector grid + highlight + blips
- [ ] M3: PlanetDialog integration w/ exact Java input math (drag rotate, zoom, hover pick, launch states)
- [ ] M4: browser verification (short session)

## Log

## [t1] Java reference recovered (the /home/z/mindustry-ref dir is GONE this session)
- Downloaded exact-version sources: GitHub tag **v159** tarballs (matches port assets byte-for-byte:
  diffed planet.frag/atmosphere.frag/planetgrid.frag/clouds.vert vs Mindustry-159/core/assets/shaders → identical).
  - /tmp/java-ref/Mindustry-159/ (core sources + assets-raw sprites + cubemaps/stars)
  - /tmp/java-ref/Arc-159/ (arc-core + extensions/g3d: Camera3D, Mat3D, VertexBatch3D, PlaneBatch3D)
- Key findings (all read in full):
  - PlanetDialog.java L114-138: **v159 drag input rotates around `state.camUp` (screen-up), NOT Vec3.Y**;
    horizontal `pos.rotate(state.camUp, cx/9*speed)` (no minus!), vertical `amount = cy/10` (no minus!),
    axis = `Tmp.v31.set(state.camUp).rotate(state.camDir, 90)`, then `pos.rotate(axis, amount)`.
    camUp/camDir are written back each frame by PlanetRenderer.render: camUp=normalize(Y-(Y·d)d), d=camDir=-camPos.nor().
    Old port rotated around Y with BOTH signs flipped → complaint #6 root cause (dizzy spin near poles + inverted vertical).
  - arc Vec3.rotate(axis,deg) applies R_std(-deg): VERIFIED from Arc-159 Mat.java L221-243 setToRotation
    (val[M10]=oc·xy−z·sin etc, column-major) + Vec3.java L414 mul (x'=x·val[M00]+y·val[M01]+z·val[M02] → Aᵀ·v).
  - Camera3D (Arc-159/extensions/g3d): fov 67 default, PlanetRenderer ctor sets fov=60, far=150;
    update(): proj=setToProjection(near,far,fov,aspect), view=setToLookAt(pos,pos+dir,up), combined, invProjView.
    unproject/project have NO y-flip → arc screen space is y-up (SDL backend flips: SdlInput L51
    `y = Core.graphics.getHeight() - input[3]`). Port scene is y-down → flip ONLY at the boundary
    (pick ray: yArc = H - yPort; project result: yPort = H - yArc).
  - PlanetRenderer.java: render() port needed; renderPlanet recursion (children), renderTransparent
    (clouds → sectors → atmosphere when hasAtmosphere && settings "atmosphere"), renderOrbit
    (lineLoop Pal.gray, points = orbitRadius*10), camPos.setLength((radius+camRadius)*4 + (zoom-1)*(radius+camRadius)*2),
    cam.up = Vec3.Y always (camUp TODO broken comment), atmosphere mesh = MeshBuilder.buildHex(white, 2, 1.5f).
  - HexMesh/HexMesher/MeshBuilder.buildHex: per-corner heights=(1+getHeight(v)*0.2)*radius, per-TILE color/normal
    (normal from corners 0,2,4), fan indices; divisions: serpulo 6 / erekir 5 / sun 4; emissive attr only when
    generator.isEmissive() (serpulo yes, erekir no). packNormals=false on WebGL → pos3f+nrm3f+colorB+emissiveB.
  - Planets.java: erekir HexMesh(5), cloudMesh = MultiMesh(HexSkyMesh(seed 2, 0.15, 0.14r, div 5, eba768 a .75, oct 2, pers .42, scl 1, thresh .43),
    HexSkyMesh(seed 3, 0.6, 0.15, div 5, eea293 a .75, oct 2, .42, 1.2, .45)); serpulo HexMesh(6),
    clouds (seed 11, .15, .13, div5, spore*.9 a.75, 2, .45, .9, .38), (seed 1, .6, .16, div5, white-lerp-spore .55 a.75, 2, .45, 1, .41);
    sun = SunMesh(sun, 4, 5oct, .3pers, 1.7scl, 1.2pow, 1mag, 1.1 colorScale, 6 colors ff7a38/ff9638/ffc64c/ffc64c/ffe371/f4ee8e);
    sun bloom=true (skip bloom — note as deviation). orbitSpacing sun 12, erekir 2 + totalRadius+=2.6.
  - Generators (mesh-side): SerpuloPlanetGenerator: baseSeed 0(!), scl 5, heightYOffset 42.7, waterOffset .04, heightScl 1.01,
    rawHeight=(pow(noise3d(seed,7,.5,1/3, x*5, y*5+42.7, z*5)*1.01, 2.3)+.04)/(1.04); getHeight=max(h, water=2/13);
    getColor: getBlock(pos,true) biome arr 13x13 (temp from |py*2|/5 lerp tnoise .5, height*1.2 clamp; tar noise; salt→sand);
    a=1-albedo; isEmissive → getEmissiveColor: crux glow near enemy bases (dst-…), sharded near captured (fresh save: only crux glow).
    ErekirPlanetGenerator: baseSeed 2, heightScl .9, octaves 8, persistence .7, heightPow 3, heightMult 1.6,
    rawHeight=noise3d(2,8,.7,1/.9, 10+x,10+y,10+z), getHeight=pow(rawHeight,3)*1.6,
    rawTemp=dst(0,0,1)*2.2 - noise3d(2,8,.54,1.4,10+x,10+y,10+z)*2.9; terrain[8]={regolith×4,yellowStone,rhyolite×2,carbonStone},
    crystallineStone if ice<.3+|Ridged(seed+8,x+4,y+8,z+1,2,.9)|*.3, carbon if ice<.6, beryllic if ice<2.8 &&
    Ridged(seed+7,x+2,y+8,z+1,2,.83)>.28, redStone if ice>3.1, regolith if ice>2.7; crystallineStone→crystalFloor in color.
  - mapColors: computed from vanilla sprite center pixels (Block.createIcons L1543: center of fullIcon; fullIcon resolves
    to name1.png when variants=3 and no base png) — table extracted: water 596ab8, darksandWater 414466, darksand 3c3838,
    sand d3ae8d, darksandTaintedWater 483d5d, stone 54545b, snow e1e9f0, iceSnow e1e9f0, ice c2bffb, deepwater 4d5ca4,
    moss 6b4474, basalt 515151, sporeMoss 6b4474, hotrock 3c3838, deepTaintedWater 43336a, taintedWater 5e4892, shale 676593,
    regolith 925e46, yellowStone 925e46, rhyolite 925e46, carbonStone 3c4448, crystallineStone 57485b, crystalFloor 60496d,
    beryllicStone 323935, redStone ce735e, metalFloor 858999, darkPanel6 3f4049.
    albedos: water-family .9, snow .7, iceSnow .6, ice .65, others 0.
  - Planet.java: lookAt(sector)=tile.v.rotate(Y,-getRotation()); project(sector): tile.v.setLength(outlineRad*radius).rotate(Y,-rot).add(position);
    getSector(ray,r): intersectRaySphere → v.sub(position).rotate(Y,getRotation()); sectors.min(t->tile.v.setLength(radius).dst2(vec));
    fill offset -0.001/-0.003, drawSelection stroke .026 length -.001 (renderSectors) / stroke .04 length .001 (selected);
    drawBorders r1=radius, r2=outlineRad*radius+.001; drawArcLine: avg=b+a)/2 setLength(radius*(1+length)+dot*1.35), bz3 quad bezier,
    points = b@outlineRad, avg, a@outlineRad — NOTE v159 order (b, avg, a); stroke via plane normal, triangleStrip.
  - Shaders.java uniforms: planet: u_lightdir=lightDir(sunPos-planetPos rotate(Y,getRotation) nor), u_ambientColor=sun lightColor(white),
    u_camdir=cam.direction.rotate(Y,rotation), u_campos=cam.position, u_emissive; clouds: u_alpha=1-uiAlpha (viewing planet),
    lightDir rotated by rotation+relRot; atmosphere: u_campos=cam.position, u_rcampos=cam.position-planet.position, u_light=getLightNormal()
    (=sunPos-planetPos nor, NOT rotated), u_color=atmosphereColor, u_innerRadius=radius+radIn, u_outerRadius=radius+radOut,
    u_model=getTransform, u_projection=cam.combined, u_invproj=cam.invProjectionView, u_time=globalTime/10; planetGrid: u_mouse lerped .2.
  - PlanetDialog extras: hover pick each act() `state.planet.getSector(cam.getMouseRay(), outlineRad*radius)`; hover label at
    planet.project(hovered, cam) (y-up → flip for port scene); scroll zoom zoom+=amountY/10 clamp(minZoom,maxZoom) (defaults .5/2);
    act: state.zoom=lerpDelta(zoom,.4), uiAlpha=lerpDelta(uiAlpha, num(zoom<1.9), .1); renderSectors color chain verified 1:1 already in port;
    renderProjections icons iw=16 (64/4) drawPlane; sun-view tap → getHoverPlanet → viewPlanet(hovered,false);
    planet switch pan (otherCamPos) only from tap path — skip in batch 1 (planet buttons use viewPlanet(p,false)).
  - Noise to port: arc Simplex.noise3d/raw3d/perm (xor hash 0x45d9f3b), Ridged.noise3d (quality 2, 1.25 scale, octaves, VectorTable 256×3).
- Port graphics stack verified: WebGL2 raw context on Core.graphics (gl.raw), VAOs available, 2D batch y-down with
  UNPACK_FLIP_Y, batch.flush() leaves depthMask(false) + own blend state; scene.draw() → Element.draw(batch) hook for 3D;
  input mouseX/Y = CSS px y-down. GLSL ESSL-100 shaders compile fine on WebGL2.
- Plan: new arc/graphics/camera3d.ts = arc-exact Vec3 (rotate R(-deg)), Mat3D, Camera3D (+y-up screen convention);
  new mindustry/graphics/planet3d.ts = Simplex/Ridged + MeshBuilder.buildHex + planet/grid/atmosphere/clouds/unlit/mesh shaders
  (embedded GLSL sources) + VertexBatch3D-lite + PlaneBatch3D-lite + PlanetRenderer (render/renderPlanet/renderTransparent/renderOrbit)
  + serpulo/erekir/sun meshers + planet params; dialogs-campaign.ts rewires input+render to it.
