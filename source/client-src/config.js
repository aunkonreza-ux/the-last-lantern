// All tuning numbers live here. Stages, pursuers, abilities and heroes are data.
export const VERSION = '3.13.0';

export const TUNING = {
  fixedStep: 1 / 60,
  streetHalfWidth: 4.2,
  playerRadius: 0.42,
  lateralSpeed: 15,            // max sideways speed (units/s)
  dragSensitivity: 1.25,       // street widths per screen width of drag
  jumpVelocity: 7.6,
  gravity: 24,
  invulnAfterHit: 1.4,
  spawnAhead: 75,
  despawnBehind: 18,
  orbValue: 4,                 // % of meter per orb
  orbScore: 10,
  nearMissScore: 100,
  nearMissDist: 0.75,          // extra clearance that counts as a near miss
  shatterScore: 500,
  mothBurnScore: 200,
  comboTimeout: 3.2,
  glowSpeedBonus: 0.24,        // pursuer speed bonus at 100% glow
  glowSpawnBonus: 0.45,        // faster pursuer spawns at 100% glow
  slowmoNearMiss: 0.22,        // seconds of slow motion on near miss
  stalkerCatchDist: 0.95,
  stalkerSpawnBehind: 24,
  stalkerLateral: 5.5,
  rubberBand: 5,
  dawnDuration: 6,
  cutinTime: 1.15,
};

export const ABILITIES = {
  dash:  { id: 'dash',  name: 'Flash Dash', cost: 25,  duration: 0.6, speedMul: 1.9, icon: 'dash' },
  burst: { id: 'burst', name: 'Lantern Burst', cost: 40, radius: 10, stun: 3, icon: 'burst' },
  dawn:  { id: 'dawn',  name: 'Dawnbreak', cost: 100, icon: 'dawn' },
};

export const HEROES = {
  suzu: {
    id: 'suzu', name: 'Suzu', title: 'Lantern Courier', model: 'suzu', portrait: 'p_suzu', cutin: 'cut_suzu',
    blurb: 'Quick and nimble. Her Comet Dash lasts 50% longer.',
    dashDuration: 0.9, burstRadius: 10, burstStun: 3, lateralMul: 1.08, height: 1.6,
    stats: { speed: 4, agility: 5, power: 3 },
  },
  kenta: {
    id: 'kenta', name: 'Kenta', title: 'Rooftop Runner', model: 'kenta', portrait: 'p_kenta', cutin: 'cut_kenta',
    blurb: 'Steady and strong. His Lantern Burst is wider and stuns longer.',
    dashDuration: 0.6, burstRadius: 14.5, burstStun: 4.5, lateralMul: 0.95, height: 1.72,
    stats: { speed: 4, agility: 3, power: 5 },
  },
};

export const PURSUERS = {
  stalker: { id: 'stalker', name: 'Ash Hollow', model: 'stalker', portrait: 'p_stalker', height: 1.85,
    blurb: 'A memory held so tightly only its pain is left. It hunts your living flame, faster the brighter you glow.' },
  moth:    { id: 'moth', name: 'Moth Hollow', model: 'moth', portrait: 'p_moth', height: 1.6,
    blurb: 'Swoops in from ahead and aims where you will be.' },
  warden:  { id: 'warden', name: 'Dusk Warden', model: 'warden', portrait: 'p_warden', height: 3.8,
    blurb: 'The guardian at the top of the Bell Tower. Who is under the mask?' },
};

// Stage = data. Add more by appending here.
export const STAGES = [
  {
    id: 'market', name: 'Festival Streets', sub: 'Chapter 1 · The City That Forgot Night', goal: 'Follow the light of Hikari\'s lantern',
    sky: 'sky1', ground: 'ground1', wall: 'facade1', music: 'mus_game', roof: 0x8a2a24,
    fog: 0x6b4a7a, fogNear: 30, fogFar: 120, sun: 0xffc09a, ambient: 0x8a7cc0, rim: 0xffb38a,
    length: 900, baseSpeed: 10, speedRamp: 0.004, par: 9000,
    pursuers: { stalker: { max: 2, every: 9 } },
    obstacles: ['crates', 'lantern', 'low'], obstacleGap: [16, 24],
    sideProps: ['lantern'], sideStyle: 'houses', tutorial: true,
    beats: [[0.08, '', 'The clock above the city gate reads 6:17. It has read 6:17 all night.'], [0.3, 'Suzu', 'Hikari! Where are you?!'], [0.5, '', 'A shopkeeper arranges the same display. Again. And again.'], [0.75, 'Suzu', 'Those things want my lantern\'s flame. Keep moving!']],
    // Stage 1: the chapter's first boss. A duel (duel.js): parry, perfect dodge, stagger, weak point.
    boss: { id: 'keeper', duel: true, name: 'THE CLOCK KEEPER', hint: 'Step out of the glowing lane, or STRIKE just as the hands land. Hit it right after a sweep.', hp: 3, tint: 0xd8b070, height: 3.4,
      // DRAFT lines: phases are driven by the hours left on its clock (duel.js phaseOf)
      phases: [{ lines: [['Clock Keeper', 'Six seventeen. It is always six seventeen.']] }, { lines: [['Clock Keeper', 'If the hands move, she leaves. Everyone leaves.']] }, { lines: [['Suzu', 'Then let them move. I want it to be morning.']] }],
      cracks: [['', 'Somewhere above the gate, a clock ticks over to 6:18.']] },
    fragments: [0.25, 0.55, 0.85],
    fragText: ['Hikari teaching you to fold your very first paper lantern.', '"Hold it gently, Suzu. Light is fragile."', 'The two of you on the roof, counting lanterns until you fell asleep.'],
  },
  {
    id: 'canal', name: 'The River of Names', sub: 'Chapter 2 · The River of Names', goal: 'Reach the old ferryman',
    sky: 'sky2', ground: 'ground2', wall: 'wall2', music: 'mus_game',
    fog: 0x1d3650, fogNear: 25, fogFar: 110, sun: 0xbfe6ff, ambient: 0x4f6fa8, rim: 0x8fe8ff,
    length: 1100, baseSpeed: 11, speedRamp: 0.005, par: 13000,
    pursuers: { stalker: { max: 3, every: 8 }, moth: { max: 2, every: 7 } },
    obstacles: ['crates', 'bamboo', 'low', 'lantern'], obstacleGap: [13, 21],
    sideProps: ['bamboo'], sideStyle: 'canal',
    beats: [[0.1, 'Kenta', 'Grandpa\'s ferry is at the end of the canal. He hasn\'t moved in days.'], [0.35, '', 'The river doesn\'t flow. The lanterns sit on the water like glass.'], [0.6, '???', 'Turn back, little courier...'], [0.86, 'Suzu', 'I can see the ferry! Almost there!']],
    fragments: [0.2, 0.5, 0.8],
    fragText: ['Rain on the roof, and a small hand holding yours.', '"Is the thunder going to take you away too?"', '"Never. I\'ll be right here."'],
  },
  {
    id: 'theatre', name: 'Theatre Row', sub: 'Chapter 3 · The House of Unfinished Songs', goal: 'Follow the song to the theatre',
    sky: 'sky_theatre', ground: 'ground1', wall: 'wall_theatre', music: 'mus_game', roof: 0x6a1018,
    fog: 0x5a2030, fogNear: 26, fogFar: 112, sun: 0xffb080, ambient: 0x9a5a7a, rim: 0xffc070,
    length: 1100, baseSpeed: 11.2, speedRamp: 0.005, par: 15000,
    pursuers: { stalker: { max: 3, every: 7.5 }, moth: { max: 1, every: 8 }, lantern: { max: 2, every: 5.5 } },
    boss: { id: 'song', name: 'THE UNFINISHED SONG', hint: 'Slip through the gaps in its song. Break it with Dawnbreak!', hp: 2, slamEvery: 3.6, ringSpeed: 8, ring: 'gap', tint: 0xff6a9a, height: 3.2,
      cracks: [['Miu', 'Mother... I think I can sing something new now.']] },
    obstacles: ['crates', 'lantern', 'low', 'gear'], obstacleGap: [12.5, 20],
    sideProps: ['lantern'], sideStyle: 'houses',
    beats: [[0.1, '', 'Somewhere ahead, a girl is singing the same verse for the ten-thousandth time.'], [0.4, 'Suzu', 'That song... Mother used to hum it too.'], [0.65, '', 'In the corner of your eye, a small girl in a yellow raincoat watches you run past.'], [0.88, 'Suzu', 'The theatre doors! Go!']],
    fragments: [0.22, 0.52, 0.82],
    fragText: ['Smoke pouring out of the kitchen window.', '"It\'s not burnt! It\'s extra crispy!"', 'Laughing until you both cried.'],
  },
  {
    id: 'windows', name: 'The Empty Windows', sub: 'Chapter 4 · The Girl Who Looked Like Suzu', goal: 'Look into the windows as you run',
    sky: 'sky_windows', ground: 'ground2', wall: 'wall_windows', music: 'mus_hikari', roof: 0x1a2240,
    fog: 0x1a1838, fogNear: 24, fogFar: 108, sun: 0xc0c8ff, ambient: 0x5a5aa8, rim: 0xfff0c0,
    length: 1150, baseSpeed: 11.5, speedRamp: 0.005, par: 17000,
    pursuers: { stalker: { max: 3, every: 7 }, moth: { max: 1, every: 8 }, lantern: { max: 2, every: 5 } },
    obstacles: ['crates', 'bamboo', 'low', 'lantern'], obstacleGap: [12, 19],
    sideProps: ['lantern'], sideStyle: 'houses', memWindows: ['m_win_rain', 'm_win_late', 'st_pro1', 'mem_festival', 'm_win_letter', 'mem_thunder'],
    beats: [[0.08, '', 'Every window holds a moment. Look closely as you run.'], [0.35, 'Suzu', 'That\'s Hikari... carrying me home in the rain.'], [0.6, 'Suzu', 'She never told me any of this.'], [0.85, '', 'The little girl in the raincoat is running ahead now. Leading the way home.']],
    fragments: [0.2, 0.5, 0.8],
    fragText: ['Crayons, and a very serious little map-maker.', '"I drew you a map, so you can always find the way home!"', 'The map, still pinned above Hikari\'s desk. Twelve years later.'],
  },
  {
    id: 'spire', name: 'The Bell Tower', sub: 'Chapter 5 · The Sister Behind the Light', goal: 'Climb to the top of the Bell Tower',
    sky: 'sky3', ground: 'ground3', wall: 'wall3', music: 'mus_boss',
    fog: 0x3a2050, fogNear: 22, fogFar: 105, sun: 0xffb0e0, ambient: 0x7a5aa8, rim: 0xff9ae0,
    length: 800, baseSpeed: 11.5, speedRamp: 0.005, par: 22000,
    pursuers: { stalker: { max: 3, every: 7 }, moth: { max: 1, every: 7 }, lantern: { max: 2, every: 6 } },
    obstacles: ['gear', 'crates', 'low', 'bamboo'], obstacleGap: [12, 19],
    sideProps: ['lantern'], sideStyle: 'spires',
    boss: { id: 'warden', name: 'THE DUSK WARDEN', hint: 'It is Hikari. Survive her memories and break the mask with Dawnbreak.', hp: 3, slamEvery: 4.2, ringSpeed: 9, ring: 'mix', final: true, height: 3.8,
      phases: [{ sky: 'sky3', lines: [['Hikari', 'Remember our room? You were so afraid of thunder.']] }, { sky: 'sky1', rain: 1.7, lines: [['Hikari', 'I fed you. I held you. I gave you everything. Stay. Please stay.']] }, { sky: 'sky_windows', rain: 1.2, lines: [['Hikari', 'Can you hear her? Mother\'s voice. We can all be together here.']] }] },
    beats: [[0.1, '', 'Every Hollow in Amahara is climbing the tower with you.'], [0.4, '???', 'Please, Suzu. Go home. I\'m doing this for you.'], [0.7, 'Suzu', 'I\'m not running away this time.']],
    fragments: [0.2, 0.5, 0.8],
    fragText: ['Mother\'s hands, shaping a lantern frame.', 'The last festival the three of you ever shared.', '"A lantern isn\'t meant to hold anyone forever."'],
  },
  {
    id: 'morning', name: 'The First Morning', sub: 'Epilogue · Run toward the sunrise', goal: 'Just run. Nothing is chasing you now.', calm: true,
    sky: 'sky_sunrise', ground: 'ground1', wall: 'facade1', music: 'mus_sunrise', roof: 0x9a3a2a,
    fog: 0xffc8a0, fogNear: 40, fogFar: 150, sun: 0xfff0d0, ambient: 0xffd0b0, rim: 0xfff2c0,
    length: 700, baseSpeed: 10, speedRamp: 0.002, par: 6000,
    pursuers: {}, obstacles: ['crates', 'lantern', 'low'], obstacleGap: [22, 30],
    sideProps: ['lantern'], sideStyle: 'houses',
    beats: [[0.1, '', 'The sun is rising. Amahara is waking up.'], [0.5, 'Hikari', 'Go on, Suzu. Run toward it.'], [0.9, 'Suzu', 'Good morning, big sister.']],
  },
];

export const SURVIVAL = {
  id: 'survival', name: 'Survival', sub: 'Endless · Score attack',
  cycleEvery: 700, baseSpeed: 10, speedRamp: 0.006, maxSpeed: 19, par: 15000,
};

export const ACHIEVEMENTS = [
  { id: 'first_light', name: 'First Light', desc: 'Clear Festival Streets.' },
  { id: 'night_owl', name: 'Night Owl', desc: 'Clear the River of Names.' },
  { id: 'dawnbringer', name: 'The First Morning', desc: 'Bring Hikari back from the Bell Tower.' },
  { id: 'close_call', name: 'Close Call', desc: '10 near misses in one run.' },
  { id: 'brightest', name: 'Brightest Night', desc: 'Hold a full glow for 10 seconds.' },
  { id: 'shatter', name: 'Release', desc: 'Free 4 Hollows in one Dawnbreak.' },
  { id: 'keeper', name: 'Memory Keeper', desc: 'Find all 15 memory fragments.' },
  { id: 'marathon', name: 'Marathon', desc: 'Run 1500 m in Survival.' },
  { id: 'duo', name: 'Two Couriers', desc: 'Clear a stage as Kenta.' },
];

export const RANKS = [ ['S', 1.0], ['A', 0.75], ['B', 0.5], ['C', 0.25], ['D', 0] ];
// A failed chapter run is capped at C (S, A and B need a clear). Endless modes have no cap.
export function capRank(rank, cleared, mode) { return !cleared && mode === 'stage' && (rank === 'S' || rank === 'A' || rank === 'B') ? 'C' : rank; }
export const STYLE = [ ['D', 0], ['C', 3], ['B', 8], ['A', 15], ['S', 25], ['SS', 40] ];

export const QUALITY = {
  ultra:  { dpr: 2.0, bloom: true, outlines: true, particles: 1.25, shadows: true, realShadows: true },
  high:   { dpr: 1.75, bloom: true, outlines: true, particles: 1, shadows: true },
  medium: { dpr: 1.5, bloom: false, outlines: true, particles: 0.75, shadows: true },
  low:    { dpr: 1.1, bloom: false, outlines: false, particles: 0.45, shadows: false },
};
