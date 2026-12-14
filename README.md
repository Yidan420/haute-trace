# Haute Trace

Explore Tignes and Les Arcs in a browser on skis or a snowboard. Free ride starts on Double M in Tignes or Aiguille Rouge in Les Arcs. Open the mountain map to start somewhere else.

## Free ride

Push off, steer through intersections and take any line across the snow. The small map turns with the rider. Coloured lines follow pistes, dashed lines show lifts and yellow dots mark lift bases. Ski within 45 m of a base and press E or tap Ride. Lifts run at an accelerated speed and unload automatically. Press E again to go straight to the top.

Open the map with M or tap the small map. Zoom, pan or choose a route by name. Tap a village label to select a nearby lift. During a run, the Lifts tab highlights the nearest base. Choose Go to lift to relocate there, or Resume to keep skiing from your current position.

Try a full loop on Bollin in Tignes or Combettes in Les Arcs. Ride down to the chairlift with the same name, then take it back up. You can stop, turn in place and push over a rise. There is no finish line.

Press C once for a helmet view. As you accelerate the camera lowers, the field of view widens and the wind builds. The speed display turns yellow at 80 km/h and red at 100 km/h. The system setting for reduced motion disables camera shake, speed-dependent zoom and peripheral blur.

## Play locally

Serve the static files from this directory.

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist
```

Open [the game](http://127.0.0.1:8765/) in a WebGL 2 browser. The game bundles its fonts, Three.js and artwork. No install or build step is required.

| Action | Key |
| --- | --- |
| Start from the menu | Enter |
| Carve left or right | A / D or left / right |
| Push, tuck or brake | W / S or up / down |
| Board or skip a lift | E on the ground |
| Jump higher | Hold Space, then release |
| Trick | Z + one or two arrows |
| Grab | X + one or two arrows |
| Backflip or frontflip | Q / E while airborne |
| Cycle chase, helmet, close and wide views | C |
| Trail map | M |
| Recover on the piste | R |
| Pause | Escape or P |

## Carving

Your skis point one way and you travel another. Ease into a turn and the edges hold, so you carve and keep your speed. Snap a hard turn and the skis skid, throwing snow and scrubbing speed. Let go of the keys on a traverse and you slowly drift toward the fall line. The rider leans into the turn in proportion to speed.

## Ride with friends

Choose **With friends** on the main menu, or **Ride with friends** in the pause menu during a free ride. Enter your name and a room code, then share the invite link. Everyone in the same room sees each other live on the same mountain, with name tags and distances on the slope and coloured dots on the small map. Friends off the edge of the map sit on its rim and point the way. **Go to** in the friends list puts you a few metres behind someone, even on the other resort.

### Race friends

In a free ride, open the pause menu and choose **Race friends**. Pick one of the lift bases below you as the finish. Everyone in your room gets 15 seconds to press J or tap the red banner to join, and they all line up next to you. After the countdown it's a free-for-all down to the chequered arch. Any line counts and off-piste shortcuts are fair game. Each rider is timed on their own device, so lag never costs anyone time. Results come in as people cross the line, and **Rematch** restarts the same race.

Browsers find each other through public Nostr relays ([Trystero](https://github.com/dmotz/trystero)) and then talk directly over WebRTC, so there is still no server to run. Very strict networks, such as some mobile carriers or office firewalls, can block direct connections.

## Mountain life

The real mountain restaurants and après-ski bars from OpenStreetMap stand where they are on the slopes, each with its name on a sign. Restaurants have sunny terraces with parasols, deckchairs and skis in the rack. Bars like La Folie Douce have a DJ, string lights and a dancing crowd, and you hear the music before you see them. Names appear over the nearest few as you ride. See [VENUES.md](VENUES.md) for the data.

The lifts are the real models. Tommeuses is an eight-seat chair, Lanches a four-seat bubble chair and the Grande Motte a 116-person tram that shuttles up and down. Station signs carry the French codes (TSD, TSF, TC, TPH), and riding a lift shows what it is and how long until the top. Other skiers and snowboarders carve down the pistes around you, and people sit on the chairs going up. Phones keep the shorter view distance, and desktops see about a third further. See [MAPS.md](MAPS.md#lift-details) for the lift data.

Your skis or board leave tracks in the snow, deeper in powder. Powder off the piste throws up a cloud on every turn and landing, and the snow crystals sparkle as you move.

## Getting started

The bar at the bottom of the screen shows the few keys that matter right now, and short tips appear on your first rides: pushing off, carving, braking, lifts, powder, jumps, the map and friends. **How to play** has a button to show them again. In menus, the letter on each button is its shortcut and the arrow keys move between buttons. H opens the guide and F the friends panel from anywhere.

## Tricks and grabs

Hold Space to build height. While holding it, tap Z + ←, let go of those two keys, then tap X + ↑. Release Space to launch a left 360 with a nose grab. You can also pick moves in the air. Start early enough to land upright. The jump indicator shows your chosen moves and the charge or time in the air.

Use two arrows together for a diagonal. For example, Z + ↑ + → selects a right cork 360. Open **How to play** to see all eight directions for the selected equipment. You can steer and tuck with WASD while choosing moves.

On touch devices, hold Push to get going. Hold Jump and drag Trick or Grab in any direction, then release Jump to take off. Use the round map button or the pause menu for the mountain map.

## Arcade

The four optional races use fictional terrain, compressed distances and timed gates. Consecutive gates earn up to 5× points. Time saved at the finish adds a speed bonus.

The browser stores records separately for each trail and rider. When you replay a trail, a translucent ghost follows your fastest run. It fades when it overlaps you or falls behind. Disable it in the pause menu. Playback covers the first five minutes.

## Development

Run `node --test tests/*.test.mjs` with Node.js 22.12 or later. `dist/vendor/trystero.js` is Trystero 0.27.0 bundled into one file with `esbuild --bundle --format=esm --minify` from an entry that re-exports `joinRoom`. It loads only when you join a room. The tests cover both mountain datasets, lift boarding and arrival, two descent and return trips, speed and camera scaling, trick inputs, grab poses, landings, arcade scoring, ghost playback and scene geometry.

## Map accuracy

Free ride uses [OpenSkiData piste and lift coordinates](MAPS.md) at real scale over [IGN terrain sampled every 20 m](ELEVATION.md). Both the interactive map and the 3D world use the same coordinates. Some paths have mapped area outlines. Where widths are missing, the game estimates them by difficulty. Some mapped routes have small uphill stretches. Hold W to traverse them.

The map uses [building footprints](BUILDINGS.md) and [lake outlines](LAKES.md) from IGN BD TOPO® and [restaurants and bars](VENUES.md) from OpenStreetMap. The 3D view fits chalet and apartment models to those footprints, omitting buildings that would obstruct pistes or lifts. Snow cover, forests, rock formations, façades, lift equipment and travel times are simulated. The [Perce-Neige funicular in Tignes runs in a tunnel](https://etf.fr/mobilite-ferroviaire/a-2-800-metres-daltitude-etf-est-intervenue-dans-le-tunnel-du-funiculaire-perce-neige-de-tignes/). Its cab view uses a modelled interior and interpolates altitude between the stations.

The data is a snapshot for play. For navigation and current conditions consult the official [Tignes](https://www.tignes.net/ski/domaine-skiable/plan-des-pistes) and [Les Arcs](https://www.lesarcs.com/fr/guide-pratique-les-arcs/domaines-et-remontees-mecaniques) maps.

## Assets

Original 3D models and animations use Three.js 0.170.0. Audio is synthesized in Web Audio. The menu and background paintings were made with the built-in image generator. See the [art briefs](ART.md). Three.js, Trystero, Anton and Barlow licenses are bundled in [dist/vendor](dist/vendor).
