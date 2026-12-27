# MEGA CITY

Original 3D Open-World Life Simulation & Business Sandbox — **Milestone 1: Playable Landscape City Foundation**.

> See [DESIGN_PLAN.md](./DESIGN_PLAN.md) for the complete 5-part visual asset, environment, character, PBR material, and mobile optimization specification.
> See [ASSET_MANIFEST.json](./ASSET_MANIFEST.json) for the catalog of active procedural 3D/texture assets and planned GLB replacement paths.

## What's Included in Milestone 1

- **6-District Modern Mega City**: Downtown Financial District, Commercial Shopping Arcade, Central Park & Civic Plaza, Artisan Workshop & Industrial Quarter, Residential Neighbourhood, and Luxury Terrace Villas — surrounded by continuous coastal hills and horizon skyline fade-off.
- **Chunk-Based World Streaming**: `6 x 6` grid of `40m x 40m` streaming chunks dynamically toggled around the player position according to the selected graphics preset (`Low`, `Balanced`, `High`, or `Auto`).
- **Articulated Humanoid Character & NPCs**: Proportionate 7.5-head procedural character rig with sculpted facial planes, collar overshirt, waxed leather apron, brass buckle, hands, shoes, and distance-synced procedural animations (`idle`, `walk`, `run`, `turn`, `interact`, `work`).
- **Living Streets**: Pooled road traffic (sedans, SUVs, delivery vans) following lane loops with spinning wheels, plus walking sidewalk pedestrians across varied roles.
- **Procedural PBR Material Pipeline**: Synthesized `CanvasTexture` albedo, bump, roughness, metalness, and emissive maps with `SRGBColorSpace` color maps, anisotropic filtering, `RoomEnvironment` IBL reflections, and `ACESFilmicToneMapping`.
- **Landscape-First Controls**:
  - Desktop: `WASD` / `Arrow Keys` to move, `Shift` to run, drag mouse (or `Q`/`E` camera yaw? `Q`/`C` camera rotate, scroll wheel zoom), `E` to interact near landmarks, `Esc` / `P` to pause, `M` to mute.
  - Mobile Landscape: Left virtual joystick, right-side drag camera look pad, context-sensitive Interact button, and automatic rotate-to-landscape instruction when held in portrait orientation.

## Project Structure

```text
src/
  App.tsx                  # Thin game shell & isolated WebGL mount
  game/
    config.ts              # Tunable world, chunk, camera, quality presets
    rules.ts               # Pure simulation logic (unit-tested)
    rules.test.ts          # node:test suite for math, streaming, collisions
    audio.ts               # Procedural Web Audio ambience & foley
    textures.ts            # Procedural PBR CanvasTexture generator
    materials.ts           # Shared PBR material registry
    engine.ts              # Main Three.js runtime loop & adaptive quality
    world/
      districts.ts         # 6-district layout, roads, landmarks, colliders
      assets.ts            # Composite 3-12 part buildings, props, trees, cars
      cityBuilder.ts       # Chunk streaming builder & terrain/horizon setup
      traffic.ts           # Lightweight pooled road traffic simulation
    player/
      character.ts         # Articulated humanoid rig & NPC generator
      animations.ts        # Procedural skeletal animation controller
      controller.ts        # Third-person follow cam, touch/mouse/key input
  components/
    TitleOverlay.tsx       # Live-world title lockup & Start CTA
    GameHud.tsx            # Landscape HUD, minimap & mobile touch controls
    PauseModal.tsx         # Pause & adaptive graphics settings modal
    LandmarkModal.tsx      # Interactive landmark preview sheet
    RotateOverlay.tsx      # Portrait-to-landscape orientation prompt
```

## Development & Testing

```bash
npm install
npm run dev      # Starts dev server on http://localhost:3000
npm run build    # Production build
npx tsx --test src/game/rules.test.ts
```

### Mobile Testing

Open the dev server URL on an Android phone (same Wi-Fi or tunneled URL) in **landscape orientation**. Touch controls (virtual joystick on the left, camera drag on the right, context-sensitive Interact button) activate automatically on touch viewports and can also be toggled from the Pause menu for desktop testing.
