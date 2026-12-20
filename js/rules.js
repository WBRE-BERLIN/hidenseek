// Game data for Jet Lag: Hide + Seek (metric edition), adapted to Berlin.
// Question lists, costs and distances follow the official metric rulebook.
// Curse texts are paraphrased summaries: the printed card always wins.

export const SIZES = {
  S: { name: 'Small', hide: 30, zone: 500, photoMin: 10 },
  M: { name: 'Medium', hide: 60, zone: 500, photoMin: 10 },
  L: { name: 'Large', hide: 180, zone: 1000, photoMin: 20 },
};
const ord = { S: 0, M: 1, L: 2 };
export const sizeOk = (min, size) => ord[size] >= ord[min || 'S'];

// "auto" tells the app how a question is evaluated on the map:
//  poi:<set>   nearest point of a POI set        line / namelen   station based
//  admin:<lvl> polygon lookup                    border:<layer>   distance to lines
//  manual      no map support, answer is only logged
export const CATS = [
  {
    id: 'matching', name: 'Matching', icon: '🟰', draw: 3, keep: 1, min: 5, color: '#3b6fd4',
    ask: 'Is your nearest ___ the same as my nearest ___?',
    answers: [['yes', 'Yes'], ['no', 'No']],
    items: [
      { id: 'airport', name: 'Commercial Airport', group: 'Transit', auto: 'poi:airport' },
      { id: 'line', name: 'Transit Line', group: 'Transit', auto: 'line', help: 'Seekers must be on a moving vehicle. Yes only if that train/tram stops at the hider\'s station.' },
      { id: 'namelen', name: "Station's Name Length", group: 'Transit', auto: 'namelen', help: 'Characters incl. spaces and hyphens, as written in this app.' },
      { id: 'street', name: 'Street or Path', group: 'Transit', auto: 'manual', help: 'A street ends where its name changes.' },
      { id: 'admin1', name: '1st Admin. Division (Bundesland)', group: 'Administrative', auto: 'admin:land' },
      { id: 'admin2', name: '2nd Admin. Division (Bezirk)', group: 'Administrative', auto: 'admin:bezirk' },
      { id: 'admin3', name: '3rd Admin. Division (Ortsteil)', group: 'Administrative', auto: 'admin:ortsteil' },
      { id: 'admin4', name: '4th Admin. Division', group: 'Administrative', auto: 'manual', help: 'Berlin has no 4th level; agree on your own (e.g. postcode) or skip.' },
      { id: 'mountain', name: 'Mountain', group: 'Natural', auto: 'poi:peak' },
      { id: 'landmass', name: 'Landmass', group: 'Natural', auto: 'manual', help: 'Land in one piece, not cut by a waterway (Spree, Havel, canals!).' },
      { id: 'park', name: 'Park', group: 'Natural', auto: 'poi:park' },
      { id: 'theme', name: 'Amusement Park', group: 'Places of Interest', auto: 'poi:theme_park' },
      { id: 'zoo', name: 'Zoo', group: 'Places of Interest', auto: 'poi:zoo' },
      { id: 'aquarium', name: 'Aquarium', group: 'Places of Interest', auto: 'poi:aquarium' },
      { id: 'golf', name: 'Golf Course', group: 'Places of Interest', auto: 'poi:golf' },
      { id: 'museum', name: 'Museum', group: 'Places of Interest', auto: 'poi:museum' },
      { id: 'cinema', name: 'Movie Theater', group: 'Places of Interest', auto: 'poi:cinema' },
      { id: 'hospital', name: 'Hospital', group: 'Public Utilities', auto: 'poi:hospital' },
      { id: 'library', name: 'Library', group: 'Public Utilities', auto: 'poi:library' },
      { id: 'consulate', name: 'Foreign Consulate', group: 'Public Utilities', auto: 'poi:consulate' },
    ],
  },
  {
    id: 'measuring', name: 'Measuring', icon: '📏', draw: 3, keep: 1, min: 5, color: '#2e9e5b',
    ask: 'Compared to me, are you closer to or further from ___?',
    answers: [['closer', 'Closer'], ['further', 'Further']],
    items: [
      { id: 'airport', name: 'A Commercial Airport', group: 'Transit', auto: 'poi:airport' },
      { id: 'hsr', name: 'A High-Speed Train Line', group: 'Transit', auto: 'border:hsr' },
      { id: 'rail', name: 'A Rail Station', group: 'Transit', auto: 'poi:rail', help: 'S-Bahn, U-Bahn and regional stations count. Trams do not.' },
      { id: 'intl', name: 'An International Border', group: 'Borders', auto: 'border:intl', help: 'Nearest is Poland (Oder).' },
      { id: 'admin1', name: 'A 1st Admin. Div. Border (Berlin/Brandenburg)', group: 'Borders', auto: 'border:land' },
      { id: 'admin2', name: 'A 2nd Admin. Div. Border (Bezirk)', group: 'Borders', auto: 'border:bezirk' },
      { id: 'sea', name: 'Sea Level', group: 'Natural', auto: 'manual', help: 'Compare altitude. The app shows your GPS altitude under More > My position.' },
      { id: 'water', name: 'A Body of Water', group: 'Natural', auto: 'border:water', help: 'Any named body of water, no pools.' },
      { id: 'coast', name: 'A Coastline', group: 'Natural', auto: 'manual', help: 'Baltic Sea, far north. Roughly: further north = closer.' },
      { id: 'mountain', name: 'A Mountain', group: 'Natural', auto: 'poi:peak' },
      { id: 'park', name: 'A Park', group: 'Natural', auto: 'poi:park' },
      { id: 'theme', name: 'An Amusement Park', group: 'Places of Interest', auto: 'poi:theme_park' },
      { id: 'zoo', name: 'A Zoo', group: 'Places of Interest', auto: 'poi:zoo' },
      { id: 'aquarium', name: 'An Aquarium', group: 'Places of Interest', auto: 'poi:aquarium' },
      { id: 'golf', name: 'A Golf Course', group: 'Places of Interest', auto: 'poi:golf' },
      { id: 'museum', name: 'A Museum', group: 'Places of Interest', auto: 'poi:museum' },
      { id: 'cinema', name: 'A Movie Theater', group: 'Places of Interest', auto: 'poi:cinema' },
      { id: 'hospital', name: 'A Hospital', group: 'Public Utilities', auto: 'poi:hospital' },
      { id: 'library', name: 'A Library', group: 'Public Utilities', auto: 'poi:library' },
      { id: 'consulate', name: 'A Foreign Consulate', group: 'Public Utilities', auto: 'poi:consulate' },
    ],
  },
  {
    id: 'thermometer', name: 'Thermometer', icon: '🌡️', draw: 2, keep: 1, min: 5, color: '#e0a100',
    ask: "I've just travelled (at least) ___. Am I hotter or colder?",
    answers: [['hotter', 'Hotter'], ['colder', 'Colder']],
    items: [
      { id: 't1', name: '1 km', d: 1000 },
      { id: 't5', name: '5 km', d: 5000 },
      { id: 't15', name: '15 km', d: 15000, size: 'M' },
      { id: 't75', name: '75 km', d: 75000, size: 'L' },
    ],
  },
  {
    id: 'radar', name: 'Radar', icon: '📡', draw: 2, keep: 1, min: 5, color: '#e06a1a',
    ask: 'Are you within ___ of me?',
    answers: [['yes', 'Yes (hit)'], ['no', 'No (miss)']],
    items: [
      { id: 'r500', name: '500 m', d: 500 }, { id: 'r1', name: '1 km', d: 1000 },
      { id: 'r2', name: '2 km', d: 2000 }, { id: 'r5', name: '5 km', d: 5000 },
      { id: 'r10', name: '10 km', d: 10000 }, { id: 'r15', name: '15 km', d: 15000 },
      { id: 'r40', name: '40 km', d: 40000 }, { id: 'r80', name: '80 km', d: 80000 },
      { id: 'r160', name: '160 km', d: 160000 }, { id: 'rc', name: 'Choose', d: 0, choose: true },
    ],
  },
  {
    id: 'tentacles', name: 'Tentacles', icon: '🐙', draw: 4, keep: 2, min: 5, size: 'M', color: '#8b4fc9',
    ask: 'Of all the ___ within ___ of me, which are you closest to? (You must also be within that distance.)',
    answers: [],
    items: [
      { id: 'museum', name: 'Museums within 2 km', d: 2000, auto: 'poi:museum', size: 'M' },
      { id: 'library', name: 'Libraries within 2 km', d: 2000, auto: 'poi:library', size: 'M' },
      { id: 'cinema', name: 'Movie Theaters within 2 km', d: 2000, auto: 'poi:cinema', size: 'M' },
      { id: 'hospital', name: 'Hospitals within 2 km', d: 2000, auto: 'poi:hospital', size: 'M' },
      { id: 'metro', name: 'Metro Lines within 25 km', d: 25000, auto: 'manual', size: 'L' },
      { id: 'zoo', name: 'Zoos within 25 km', d: 25000, auto: 'poi:zoo', size: 'L' },
      { id: 'aquarium', name: 'Aquariums within 25 km', d: 25000, auto: 'poi:aquarium', size: 'L' },
      { id: 'theme', name: 'Amusement Parks within 25 km', d: 25000, auto: 'poi:theme_park', size: 'L' },
    ],
  },
  {
    id: 'photos', name: 'Photos', icon: '📷', draw: 1, keep: 1, min: 10, color: '#c43d5a',
    ask: 'Send me a photo of ___.',
    answers: [],
    items: [
      { id: 'tree', name: 'A Tree', help: 'Must include the entire tree.' },
      { id: 'sky', name: 'The Sky', help: 'Phone on the ground, shoot straight up, no zoom.' },
      { id: 'you', name: 'You', help: 'Selfie, phone perpendicular to ground, arm fully extended, no zoom.' },
      { id: 'street', name: 'Widest Street', help: 'Both sides of the street must be visible.' },
      { id: 'tallest', name: 'Tallest Structure in Your Sightline', help: 'Tallest from your perspective. Top and both sides; top in the top third.' },
      { id: 'building', name: 'Any Building Visible from Station', help: 'Stand directly outside a station entrance. Roof and both sides; top in top third.' },
      { id: 'tbuilding', name: 'Tallest Building Visible from Station', size: 'M', help: 'Stand outside a station entrance. The station itself does not count.' },
      { id: 'trace', name: 'Trace Nearest Street/Path', size: 'M', help: 'Trace from intersection to intersection as shown on the map.' },
      { id: 'two', name: 'Two Buildings', size: 'M', help: 'Bottom and up to four storeys.' },
      { id: 'restaurant', name: 'Restaurant Interior', size: 'M', help: 'No zoom, through the window from outside.' },
      { id: 'platform', name: 'Train Platform', size: 'M', help: 'A 2 m x 2 m section with three distinct elements.' },
      { id: 'park', name: 'Park', size: 'M', help: 'No zoom, phone perpendicular to ground, 2 m from any obstruction.' },
      { id: 'grocery', name: 'Grocery Store Aisle', size: 'M', help: 'No zoom. Stand at the end of the aisle, shoot straight down it.' },
      { id: 'worship', name: 'Place of Worship', size: 'M', help: 'A 2 m x 2 m section with three distinct elements.' },
      { id: 'streets', name: '1 km of Streets Traced', size: 'L', help: 'Continuous, 5 turns, no doubling back, north up.' },
      { id: 'tmountain', name: 'Tallest Mountain Visible from Station', size: 'L', help: 'Max 3x zoom; top in the top third.' },
      { id: 'water', name: 'Biggest Body of Water in Your Zone', size: 'L', help: 'Max 3x zoom; both sides or the horizon.' },
      { id: 'five', name: 'Five Buildings', size: 'L', help: 'Bottom and up to four storeys.' },
    ],
  },
];
export const cat = (id) => CATS.find((c) => c.id === id);
export const item = (cid, iid) => cat(cid)?.items.find((i) => i.id === iid);
export function qTitle(q) {
  const c = cat(q.cat), it = item(q.cat, q.item);
  if (!c || !it) return q.cat;
  if (q.cat === 'radar') return `Radar ${fmtD(q.d)}`;
  if (q.cat === 'thermometer') return `Thermometer ${fmtD(q.d)}`;
  return `${c.name}: ${it.name}`;
}
export function fmtD(m) {
  if (m == null || isNaN(m)) return '?';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 2 : 1).replace(/\.?0+$/, '')} km`;
}

// [small, medium, large] variants are written as S/M/L triples.
export const CURSES = [
  { id: 'zoologist', name: 'Curse of the Zoologist', cost: 'A photo of an animal.', text: 'Take a photo of a wild fish, bird, mammal, reptile, amphibian or bug. The seekers must take a picture of a wild animal in the same category before asking another question.', blocks: true, photo: true },
  { id: 'tourist', name: 'Curse of the Unguided Tourist', cost: 'Seekers must be outside.', text: 'Send the seekers an unzoomed Street View image from a street within 150 m of where they are now, parallel to the horizon and showing a human-built structure other than a road. Without using the internet, they must find it in real life before using transit or asking another question, and send a photo as proof.', blocks: true, photo: true, note: 'The rulebook recommends removing this curse in Germany (limited Street View coverage).' },
  { id: 'tumble', name: 'Curse of the Endless Tumble', cost: 'Roll a die. On 5 or 6 this card has no effect.', text: 'Seekers must roll a die at least 30 m and have it land on a 5 or 6 before asking another question. The die must travel the full distance unaided. If they hit someone with the die you get a [10/30/60] minute bonus.', blocks: true },
  { id: 'hangman', name: 'Curse of the Hidden Hangman', cost: 'Discard 2 cards.', text: 'Before asking another question or boarding transit, seekers must beat the hider in a game of hangman (five-letter dictionary word).', blocks: true },
  { id: 'chalice', name: 'Curse of the Overflowing Chalice', cost: 'Discard a card.', text: 'For the next three questions you may draw (not keep) one additional card when drawing from the hider deck.' },
  { id: 'agent', name: 'Curse of the Mediocre Travel Agent', cost: 'The destination must be further from you than the seekers\' current location.', text: 'Choose any publicly accessible place within [500 m/500 m/1 km] of the seekers (they cannot be on transit). They must go there and spend [5/5/10] minutes before asking another question, send three photos of them enjoying their vacation, and bring you a souvenir. If the souvenir is lost you get [30/45/60] extra minutes.', blocks: true },
  { id: 'car', name: 'Curse of the Luxury Car', cost: 'A photo of a car.', text: 'Take a photo of a car. The seekers must take a photo of a more expensive car before asking another question.', blocks: true, photo: true },
  { id: 'uturn', name: 'Curse of the U-Turn', cost: 'Seekers must be heading the wrong way (their next station is further from you than they are now).', text: 'Seekers must get off at the next station, as long as it is served by another form of transit within the next [30/30/60] minutes.' },
  { id: 'troll', name: 'Curse of the Bridge Troll', cost: 'Seekers must be at least [2/10/50] km from you.', text: 'The seekers must ask their next question from under a bridge.', blocks: true },
  { id: 'water', name: 'Curse of the Water Weight', cost: 'Seekers must be within 300 m of a body of water.', text: 'Seekers must acquire and carry at least 2 litres of liquid per seeker for the rest of your run. They cannot ask another question until they have it. If the liquid is lost or abandoned you get a [30/30/60] minute bonus.', blocks: true },
  { id: 'door', name: 'Curse of the Jammed Door', cost: 'Discard 2 cards.', text: 'For the next [30 min/1 h/3 h], whenever the seekers want to pass through a doorway into a building, business, train or other vehicle, they must first roll two dice. Below 7 they cannot enter. A doorway can be retried after [5/10/15] minutes.', timer: [30, 60, 180] },
  { id: 'cairn', name: 'Curse of the Cairn', cost: 'Build a rock tower.', text: 'You have one attempt to stack as many rocks as you can in a freestanding tower (each rock touches only one other, tower must stand 5 seconds before adding). Tell the seekers the height. They must build a tower of the same height before asking another question.', blocks: true },
  { id: 'explorer', name: 'Curse of the Urban Explorer', cost: 'Discard 2 cards.', text: 'For the rest of the run seekers cannot ask questions while on transit or in a train station.' },
  { id: 'consumer', name: 'Curse of the Impressionable Consumer', cost: 'The seekers\' next question is free.', text: 'Seekers must enter a location or buy a product they saw an advertisement for before asking another question. The advert must be found out in the world, at least 30 m from the product or location.', blocks: true },
  { id: 'egg', name: 'Curse of the Egg Partner', cost: 'Discard 2 cards.', text: 'Seekers must acquire an egg before asking another question. The egg is now an official seeker. If it cracks or is abandoned before the end of your run you get [30/45/60] extra minutes. Cannot be played in the end game.', blocks: true },
  { id: 'cuisine', name: 'Curse of the Distant Cuisine', cost: 'You must be at the restaurant.', text: 'Find a restaurant in your zone that explicitly serves food from one foreign country. The seekers must visit a restaurant serving food from a country at least as far away before asking another question.', blocks: true },
  { id: 'right', name: 'Curse of the Right Turn', cost: 'Discard a card.', text: 'For the next [20/40/60] minutes the seekers can only turn right at street intersections. In a dead end where they cannot go forward or right for 300 m they must do a full 180.', timer: [20, 40, 60] },
  { id: 'labyrinth', name: 'Curse of the Labyrinth', cost: 'Draw a maze.', text: 'Spend up to [10/20/30] minutes drawing a solvable maze (no internet) and send a photo to the seekers. They must solve it before asking another question.', blocks: true, photo: true },
  { id: 'bird', name: 'Curse of the Bird Guide', cost: 'Film a bird.', text: 'You have one chance to film a bird for as long as possible, up to [5/10/15] minutes. The seekers must film a bird for the same time or longer before asking another question.', blocks: true },
  { id: 'memory', name: 'Curse of the Spotty Memory', cost: 'Discard a time bonus card.', text: 'For the rest of the run one random question category is disabled at all times. The seekers roll a die to determine the category; it stays disabled until the next question is asked, then they roll again.' },
  { id: 'lemon', name: 'Curse of the Lemon Phylactery', cost: 'Discard a powerup card.', text: 'Before asking another question each seeker must find a lemon and affix it to their clothes or skin. If a lemon stops touching its seeker you get [30/45/60] minutes. Cannot be played in the end game.', blocks: true },
  { id: 'brain', name: 'Curse of the Drained Brain', cost: 'Discard your hand.', text: 'Choose three questions in different categories. The seekers cannot ask those questions for the rest of the run.' },
  { id: 'ransom', name: 'Curse of the Ransom Note', cost: 'Spell out "ransom note" as a ransom note (without using this card).', text: 'The seekers\' next question must be composed of words and letters cut out of printed material. It must be coherent and at least five words.', blocks: true },
  { id: 'feet', name: "Curse of the Gambler's Feet", cost: 'Roll a die. On an even number this curse has no effect.', text: 'For the next [20/40/60] minutes seekers must roll a die before taking any steps; they may take that many steps before rolling again.', timer: [20, 40, 60] },
];
export const curse = (id) => CURSES.find((c) => c.id === id);
// Replace "[a/b/c]" triples with the value for the game size.
export const sized = (text, size) => text.replace(/\[([^\]/]+)\/([^\]/]+)\/([^\]]+)\]/g, (m, a, b, c) => {
  const v = [a, b, c][ord[size]]; const unit = /[a-z ]+$/i.exec(c)?.[0] || '';
  return /[a-z]/i.test(v) ? v : v + unit;
});

export const POWERUPS = [
  { id: 'veto', name: 'Veto', n: 4, text: 'Play instead of answering. Seekers get no answer; the question still counts as asked. You draw no cards.' },
  { id: 'randomize', name: 'Randomize', n: 4, text: 'Play instead of answering. Seekers must pick a random unasked question from the same category, which you then answer as normal.' },
  { id: 'd1d2', name: 'Discard 1, Draw 2', n: 4, text: 'Discard one other card, then draw and keep two.' },
  { id: 'd2d3', name: 'Discard 2, Draw 3', n: 4, text: 'Discard two other cards, then draw and keep three.' },
  { id: 'expand', name: 'Draw 1, Expand Hand by 1', n: 2, text: 'Draw and keep one card. Your maximum hand size grows by one for the rest of the round.' },
  { id: 'duplicate', name: 'Duplicate', n: 2, text: 'Play as an exact copy of any other card in your hand. If held at the end it copies a time bonus.' },
  { id: 'move', name: 'Move', n: 1, text: 'Discard your entire hand and tell the seekers your station. You get [10/20/60] minutes to set up a new hiding zone; your timer pauses and the seekers must stay put.' },
];
// Time bonus cards: minutes for [S, M, L] and count in the deck.
export const BONUSES = [
  { id: 'tb1', min: [2, 3, 5], n: 25 }, { id: 'tb2', min: [4, 6, 10], n: 15 },
  { id: 'tb3', min: [6, 9, 15], n: 10 }, { id: 'tb4', min: [8, 12, 20], n: 3 },
  { id: 'tb5', min: [12, 18, 30], n: 2 },
];

export function buildDeck(removed = []) {
  const d = [];
  for (const b of BONUSES) for (let i = 0; i < b.n; i++) d.push(b.id);
  for (const p of POWERUPS) for (let i = 0; i < p.n; i++) d.push(p.id);
  for (const c of CURSES) if (!removed.includes(c.id)) d.push('c:' + c.id);
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}
export function cardInfo(id, size = 'M') {
  if (id.startsWith('c:')) { const c = curse(id.slice(2)); return { type: 'curse', name: c.name, text: sized(c.text, size), cost: sized(c.cost, size), curse: c }; }
  const b = BONUSES.find((x) => x.id === id);
  if (b) return { type: 'bonus', name: `Time Bonus +${b.min[ord[size]]} min`, text: 'Counts only if still in your hand when you are found.', min: b.min[ord[size]] };
  const p = POWERUPS.find((x) => x.id === id);
  return { type: 'powerup', name: p.name, text: sized(p.text, size), powerup: p };
}
