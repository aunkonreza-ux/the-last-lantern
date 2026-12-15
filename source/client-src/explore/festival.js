// Festival Streets, explore-mode layout (Stage 1 prototype, greybox built from shipped art).
// Units are metres; +x is east, -z is north (the way the chapter 1 chase runs).
// Lines marked DRAFT are new writing for the prototype and still need your sign-off.
const box = (minX, maxX, minZ, maxZ, o = {}) => ({ minX, maxX, minZ, maxZ, ...o });

export const FESTIVAL = {
  id: 'market', name: 'Festival Streets', stage: 0,
  bounds: { minX: -22, maxX: 22, minZ: -34, maxZ: 18 },
  spawn: { x: 0, z: 10, facing: 0 },
  sky: 'sky1', ground: 'ground1', wall: 'facade1', roof: 0x8a2a24,
  fog: 0x6b4a7a, fogNear: 18, fogFar: 70, ambient: 0x8a7cc0, sun: 0xffc09a,
  // buildings (h = height) and solid props
  solids: [
    box(-22, -14, -18, -8, { h: 8 }), box(-22, -14, -6, 4, { h: 9, mural: true }), box(-22, -14, 6, 18, { h: 7 }),
    box(14, 22, -10, -2, { h: 8, workshop: true }), box(14, 22, 0, 10, { h: 9 }), box(14, 22, 12, 18, { h: 7 }), box(14, 22, -18, -12, { h: 10 }),
    box(-14, 14, 14, 18, { h: 6 }),
    box(-10, -4, -34, -26, { h: 9 }), box(4, 14, -34, -20, { h: 9 }), box(14, 22, -34, -20, { h: 7 }),
    // shrine yard walls (low) and its altar
    box(-22, -10, -34, -33, { h: 2.2, wall: true }), box(-22, -21, -34, -22, { h: 2.2, wall: true }), box(-11, -10, -34, -22, { h: 2.2, wall: true }),
    box(-22, -18, -23, -22, { h: 2.2, wall: true }), box(-14, -10, -23, -22, { h: 2.2, wall: true }),
    box(-17.5, -14.5, -32.5, -31, { h: 1.2, altar: true }),
    // market stalls
    box(-9, -5, -3, -1, { h: 2.6, stall: 0xc0392b }), box(5, 9, -3, -1, { h: 2.6, stall: 0x2e86c1 }),
    box(-9, -5, 4, 6, { h: 2.6, stall: 0xd4ac0d }), box(5, 9, 4, 6, { h: 2.6, stall: 0x7d3c98 }),
    // the square's clock post
    box(-0.4, 0.4, -8.4, -7.6, { h: 4.5, clock: true }),
  ],
  // the shrine gate: solid until the lantern puzzle is solved
  gate: box(-18, -14, -23, -22, { h: 2.6 }),
  lanterns: [
    { id: 'red', x: -12, z: -14, color: 0xff5a4a },
    { id: 'gold', x: 0, z: -19, color: 0xffc040 },
    { id: 'blue', x: 11.5, z: -14, color: 0x6ab8ff },
  ],
  order: ['gold', 'blue', 'red'],
  npcs: [
    { id: 'kenta', name: 'Kenta', model: 'kenta', x: 10.5, z: 8, facing: 2.4 },
    { id: 'shop', name: 'Oil seller', model: 'mk_oil', color: 0x8a5a3a, x: -7, z: 7.2, facing: 0 },
    { id: 'fuyu', name: 'Fuyu', model: 'mk_fuyu', color: 0x4a6a8a, x: 3.2, z: -8.5, facing: -0.6 },
  ],
  spots: [
    { id: 'mural', x: -13.4, z: -1, r: 2.2, label: 'LOOK' },
    { id: 'workshop', x: 13.4, z: -6, r: 2.2, label: 'LOOK' },
    { id: 'clock', x: 0, z: -6.9, r: 1.8, label: 'LOOK' },
    { id: 'memory', x: -16, z: -29.5, r: 2, label: 'REMEMBER', needs: 'shrine' },
    { id: 'chase', x: 0, z: -31.5, r: 3, label: 'FOLLOW THE LIGHT' },
  ],
};

// District art (Festival Streets art pass). Loaded when the player first walks in; anything
// missing falls back to the greybox, so the district still plays without it.
const A = 'district/market/';
export const ART = {
  tex: { mk_machiya: A + 'machiya.jpg', mk_stone: A + 'stone.jpg', mk_workshop: A + 'workshop.jpg', mk_mural: A + 'mural.jpg' },
  models: { mk_oil: A + 'oil.glb', mk_fuyu: A + 'fuyu.glb', mk_stall: A + 'stall.glb', mk_hokora: A + 'hokora.glb', mk_clock: A + 'clock.glb', mk_torii: A + 'torii.glb', mk_well: A + 'well.glb', mk_post: A + 'post.glb', mk_villager: A + 'villager.glb', mk_barrels: A + 'barrels.glb', mk_taiko: A + 'taiko.glb', mk_bench: A + 'bench.glb', mk_pine: A + 'pine.glb', mk_banner: A + 'banner.glb', mk_andon: A + 'andon.glb', mk_parasol: A + 'parasol.glb', mk_cart: A + 'cart.glb' },
};
// where the art props stand (solid ones get a collision box)
export const PROPS = {
  well: { x: -7, z: -12, r: 0.95, h: 2.6, facing: 0.5 },
  posts: [[-3.4, 11.5, 0], [3.4, 11.5, Math.PI], [-3.4, -15.5, 0], [3.4, -15.5, Math.PI], [-12.6, 2.5, 0], [12.6, -12.5, Math.PI]],
  torii: { x: -16, z: -22.5, w: 4.8, h: 4.2 },
  // set dressing: [model, x, z, height, facing, collision half-size (0 = walk-through)]
  dressing: [
    ['mk_barrels', 10.4, -2.4, 1.5, -0.4, 0.7], ['mk_taiko', 6.6, -12, 1.7, -0.6, 0.6],
    ['mk_bench', -13.1, -4.6, 0.75, Math.PI / 2, 0.5], ['mk_bench', 13.1, 5.2, 0.75, -Math.PI / 2, 0.5],
    ['mk_pine', 13.2, -10.6, 1.6, 0, 0.45], ['mk_pine', 13.2, -1.4, 1.6, 0, 0.45],
    ['mk_banner', -3.4, -25, 3.4, 0.3, 0.25], ['mk_banner', 3.4, -25, 3.4, -0.3, 0.25],
    ['mk_andon', -19.2, -20.6, 1.2, 0, 0.3], ['mk_andon', -12.8, -20.6, 1.2, 0, 0.3],
    ['mk_parasol', -12.4, 7.2, 2.4, 1.2, 0.9], ['mk_cart', 11.6, 13, 1.7, -0.5, 1.0],
  ],
  // festival-goers caught at 6:17 like everyone else; they don't talk
  extras: [{ x: -2.8, z: 3.2, facing: -1.2 }, { x: 8, z: -16.5, facing: 0.8 }],
};

// Stealth (Stage 1): after the shrine memory, Hollows patrol between the shrine and the north gate.
// Paths are loops of [x, z] waypoints. Cover crates are solid and block sight.
export const STEALTH = {
  checkpoint: { x: -16, z: -20.6, facing: -Math.PI / 2 },
  hollows: [
    { id: 'street', path: [[-3, -23.6], [3, -23.6]], wait: 1.4 },
    { id: 'square', path: [[-9, -17.2], [9, -17.2]], wait: 1.8 },
  ],
  cover: [[-8.6, -22.4], [-4.6, -22.3], [3.3, -19.6], [-2.6, -27.2], [2.7, -27.6], [8.2, -15]],
};

// Everything the district says. [who, text]; who '' is narration.
export const LINES = {
  arrive: [['', 'Festival Streets. Every clock in the square reads 6:17.']],
  kenta: [['Kenta', 'Hey, courier! You\'re still moving. Like me.'], ['Kenta', 'The roofs here are the only way to see the whole street. Come find me up there later.']], // second line DRAFT (K1 hook)
  kentaAfter: [['Kenta', 'You felt that? The clock moved. First time all night.']], // DRAFT
  shop: [['Oil seller', 'Fresh lamp oil! The festival starts at six!'], ['Oil seller', 'Fresh lamp oil! The festival starts at six!']],
  shop2: [['Oil seller', 'Have we met? I keep thinking I\'ve said this before.']], // DRAFT
  shopAfter: [['Oil seller', 'Six eighteen... I should close up. Why do I feel like I\'ve been standing here for years?']], // DRAFT
  // DRAFT: thread "Is freeing Hikari the right thing?"
  fuyu: [['Fuyu', 'The doctor\'s letter comes tomorrow morning.'], ['Fuyu', 'As long as it stays 6:17, it never comes. Don\'t ring any bells, child.'], ['Suzu', '...']],
  fuyuAfter: [['Fuyu', 'Six eighteen. So the letter will come after all.'], ['Fuyu', 'Go on. Don\'t stop because of an old man.']],
  // DRAFT: thread "The city before the dusk"
  mural: [['', 'A festival mural, half repainted. Three lanterns are lit in order: gold above the street, blue by the river, red by the gate.'], ['', 'Someone has written underneath: "Light them the way the master did."']],
  workshop: [['', 'The Lantern Guild workshop. The master\'s bench is dusty; the dates on the order book stop three years ago.'], ['', 'Unfinished frames hang everywhere. No one has made a festival lantern since Mother died.']],
  clock: [['', 'The square\'s clock: 6:17. The minute hand trembles but never moves.']],
  clockAfter: [['', 'The square\'s clock: 6:18.']],
  litWrong: [['', 'The lanterns gutter out. That was not the master\'s order.']],
  solved: [['', 'The third lantern catches, and the shrine gate creaks open.']],
  memory: [['', 'Hikari teaching you to fold your very first paper lantern.'], ['Hikari', 'Hold it gently, Suzu. Light is fragile.']],
  chaseLocked: [['Suzu', 'Hikari\'s light went this way... but something here still feels unfinished.']], // DRAFT
  chaseWin: [['', 'You caught the light. Behind you, the square\'s clock ticks once.']], // DRAFT
  chaseLose: [['Suzu', 'Lost her. The light is still there, at the end of the street.']], // DRAFT
  restored: [['', 'The lanterns of Festival Streets burn warm again. 6:18.']],
  // DRAFT: first stealth
  stealth: [['', 'Something moves between the lanterns. Hollows, drawn by the memory you woke.'], ['Suzu', 'Quietly, then. Stay out of their sight, walk, and keep out of the light.']],
  hunted: [['', 'The light at the gate dims and hides. It will not show itself while something is hunting you.']],
  caught: [['', 'Cold fingers close on your sleeve, and the street goes dark. You wake by the shrine gate.']],
  caughtStory: [['', 'A Hollow brushes past you and loses interest. Keep going.']],
};
