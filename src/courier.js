// The courier's bag (Martin, 9 Dec 2026): every jump, hit, hard stop, kerb and drift does something to the food, the food
// cools on the way, and every delivery is marked in stars (5.0 down to 1.0). The courier's rating is the average of the
// last 20 deliveries. What can happen in the bag is written here: 100 lines, each tied to what kind of knock it is and,
// where it names a food, to that food being in the bag (the order's menu comes from the food place's chain).
//
//   food tags: B burger, F fries, D drink, S sauce, K kebab, N nuggets, M milkshake, C chicken, R wrap / burrito
//   cat: jump, crash, brake, kerb, drift, cold (the cold lines come at warmth 50 % / 25 % / 0, `s` = stage 1..3)

import { getLang } from './i18n.js';

// what each kind of place puts in the bag (a few of these per order)
const MENUS = {
	"McDonald's": [ 'B', 'F', 'D', 'S', 'N', 'M' ],
	'Hesburger': [ 'B', 'F', 'D', 'S' ],
	'KFC': [ 'C', 'F', 'D', 'S' ],
	'Burger King': [ 'B', 'F', 'D', 'S' ],
	kebab: [ 'K', 'F', 'D', 'S', 'R' ],
	other: [ 'B', 'F', 'D', 'S' ],
};
const ITEM = {
	B: [ 'burger', 'burger' ], F: [ 'friikad', 'fries' ], D: [ 'kola', 'cola' ], S: [ 'kaste', 'dip' ], K: [ 'kebab', 'kebab' ],
	N: [ 'nuggetid', 'nuggets' ], M: [ 'kokteil', 'shake' ], C: [ 'kanatiivad', 'wings' ], R: [ 'burrito', 'burrito' ],
};

// a bag for an order: the main thing of the menu always, plus two or three of the rest
export function makeBag( chain, name ) {

	const m = MENUS[ chain ] || ( /kebab|kebap|döner|doner|shaurma|shawarma/i.test( name || '' ) ? MENUS.kebab : MENUS.other );
	const bag = [ m[ 0 ] ], rest = m.slice( 1 ).sort( () => Math.random() - 0.5 );
	bag.push( ...rest.slice( 0, 2 + ( Math.random() < 0.5 ? 1 : 0 ) ) );
	return bag;

}

export const bagText = bag => bag.map( k => ITEM[ k ][ getLang() === 'en' ? 1 : 0 ] ).join( ', ' );

// the knocks: [ cat, food tag or '', Estonian, English ]
const L = [
	// jumps
	[ 'jump', 'D', 'Kokakoola tegi kotis väikese purskkaevu.', 'The cola staged a small fountain in the bag.' ],
	[ 'jump', 'F', 'Friikad lendasid laiali nagu konfetid.', 'The fries went everywhere like confetti.' ],
	[ 'jump', 'B', 'Burgeri ülemine sai maandus hiljem kui auto.', 'The top bun landed after the car did.' ],
	[ 'jump', 'S', 'Küüslaugukaste maalis kotiseinale abstraktse teose.', 'The garlic sauce painted an abstract mural on the bag.' ],
	[ 'jump', '', 'Kott sai rohkem õhuaega kui sina.', 'The bag got more airtime than you did.' ],
	[ 'jump', 'M', 'Piimakokteil on nüüd peamiselt vaht.', 'The milkshake is now mostly foam.' ],
	[ 'jump', 'N', 'Nuggetid pidasid karbis lumesõda.', 'The nuggets had a snowball fight in the box.' ],
	[ 'jump', 'K', 'Kebabi liha otsustas lavašist lahkuda.', 'The kebab meat decided to leave the flatbread.' ],
	[ 'jump', 'F', 'Pool friikatest elab nüüd istme all.', 'Half the fries now live under the seat.' ],
	[ 'jump', 'D', 'Joogitopsi kaas hüppas lahti ja jäigi lahti.', 'The cup lid popped off and stayed off.' ],
	[ 'jump', 'B', 'Juustuviil kleepus karbi lakke.', 'The cheese slice stuck to the box ceiling.' ],
	[ 'jump', '', 'Klient tellis toitu, mitte kosmoseprogrammi.', 'The customer ordered food, not a space programme.' ],
	[ 'jump', 'C', 'Kanatiivad tegid oma viimase lennu.', 'The chicken wings took one last flight.' ],
	[ 'jump', 'R', 'Burrito avanes nagu lilleõis.', 'The burrito blossomed open like a flower.' ],
	[ 'jump', 'S', 'Ketšupipakk lõhkes nagu õhupall.', 'The ketchup sachet burst like a balloon.' ],
	[ 'jump', '', 'Kotist kostis kahtlane mütsatus.', 'A suspicious thud came from the bag.' ],
	[ 'jump', 'D', 'Jää kolistas topsis nagu marakas.', 'The ice rattled in the cup like a maraca.' ],
	[ 'jump', 'F', 'Friikad on nüüd ühtlaselt üle kogu salongi.', 'The fries are now evenly spread across the cabin.' ],
	[ 'jump', 'B', 'Burgerist sai kaks väiksemat burgerit.', 'The burger became two smaller burgers.' ],
	[ 'jump', '', 'Kott tegi õhus täispöörde. Kohtunikud: 9, 9, 8,5.', 'The bag did a full rotation. Judges: 9, 9, 8.5.' ],
	[ 'jump', 'M', 'Kokteil maandus kõrvalistmele. Tagurpidi.', 'The shake landed on the passenger seat. Upside down.' ],
	[ 'jump', 'K', 'Kebab tegi saltot. Kurk ei teinud.', 'The kebab did a backflip. The cucumber did not.' ],
	// hits
	[ 'crash', '', 'Kott liibus armatuurlauale nagu kärbes tuuleklaasile.', 'The bag hit the dashboard like a fly on a windscreen.' ],
	[ 'crash', 'B', 'Burger on nüüd ametlikult pannkook.', 'The burger is officially a pancake now.' ],
	[ 'crash', 'D', 'Koka läks üle ääre ja võttis friikad kaasa.', 'The cola went over the edge and took the fries with it.' ],
	[ 'crash', 'R', 'Burrito läks märjaks. Väga märjaks.', 'The burrito got wet. Very wet.' ],
	[ 'crash', 'F', 'Friikad veeresid käigukangi alla.', 'The fries rolled under the gear lever.' ],
	[ 'crash', 'S', 'Kaste on nüüd kõigel, ka sinu mainel.', 'The sauce is on everything now, your reputation included.' ],
	[ 'crash', '', 'Karp avanes ja sulgus. Sisu jäi välja.', 'The box opened and closed. The contents stayed out.' ],
	[ 'crash', 'B', 'Salatileht kleepus tuuleklaasile.', 'A lettuce leaf is stuck to the windscreen.' ],
	[ 'crash', 'K', 'Kebab on nüüd rohkem salat kui kebab.', 'The kebab is more salad than kebab now.' ],
	[ 'crash', 'N', 'Üks nugget on kadunud. Võib-olla igaveseks.', 'One nugget is missing. Maybe forever.' ],
	[ 'crash', '', 'Toit jäi ellu. Sinu kullerikarjäär napilt.', 'The food survived. Your courier career only just did.' ],
	[ 'crash', 'M', 'Piimakokteil leidis tee ventilatsiooni.', 'The milkshake found its way into the air vents.' ],
	[ 'crash', 'D', 'Joogitops plahvatas nagu nüüdiskunst.', 'The cup exploded like a piece of modern art.' ],
	[ 'crash', '', 'Kott sai rohkem kannatada kui auto.', 'The bag took more damage than the car.' ],
	[ 'crash', 'C', 'Kanakoivad on nüüd hakkliha.', 'The drumsticks are now minced meat.' ],
	[ 'crash', 'F', 'Friikatest sai friikapuder.', 'The fries have become fry mash.' ],
	[ 'crash', 'B', 'Kotlet põgenes saiade vahelt.', 'The patty escaped from between the buns.' ],
	[ 'crash', '', 'Klient saab kõik koostisosad. Lihtsalt eraldi.', 'The customer gets every ingredient. Just separately.' ],
	[ 'crash', 'S', 'Majoneesi on salongis rohkem kui pakis.', 'There is more mayo in the cabin than in the sachet.' ],
	[ 'crash', '', 'Kuulsid seda krõmpsu? See ei olnud friikad.', 'Hear that crunch? That was not the fries.' ],
	[ 'crash', 'R', 'Burrito sisu on nüüd burrito välisküljel.', "The burrito's inside is now on its outside." ],
	[ 'crash', 'D', 'Kõrs torkas kaanest läbi ja kola jooksis minema.', 'The straw pierced the lid and the cola ran off.' ],
	[ 'crash', '', 'Toidukott tegi turvapadja tööd.', "The food bag did the airbag's job." ],
	[ 'crash', 'K', 'Küüslauk lõhnab nüüd igal pool. Igavesti.', 'Everything smells of garlic now. Forever.' ],
	// hard braking
	[ 'brake', '', 'Kott sõitis istmelt põrandale.', 'The bag slid off the seat onto the floor.' ],
	[ 'brake', 'D', 'Kola loksus üle ääre.', 'The cola sloshed over the rim.' ],
	[ 'brake', 'F', 'Friikad kuhjusid karbi esiotsa.', 'The fries piled up at the front of the box.' ],
	[ 'brake', 'B', 'Burger libises karbis ninali.', 'The burger slid onto its nose in the box.' ],
	[ 'brake', 'M', 'Kokteil tegi väikese laine.', 'The shake made a little wave.' ],
	[ 'brake', 'S', 'Kastetops kukkus ja veeres istme alla.', 'The dip pot dropped and rolled under the seat.' ],
	[ 'brake', '', 'Kott tervitas armatuurlauda.', 'The bag said hello to the dashboard.' ],
	[ 'brake', 'K', 'Kebabi kaste imbus paberisse.', 'The kebab sauce soaked into the paper.' ],
	[ 'brake', 'N', 'Nuggetid kogunesid ühte nurka.', 'The nuggets huddled in one corner.' ],
	[ 'brake', '', 'Pidurite kriuksumine pani isegi friikad võpatama.', 'The brakes made even the fries flinch.' ],
	[ 'brake', 'D', 'Jää tuli topsist välja vaatama, mis juhtus.', 'The ice popped out to see what happened.' ],
	[ 'brake', '', 'Kott kaotas tasakaalu ja enesekindluse.', 'The bag lost its balance and its confidence.' ],
	[ 'brake', 'C', 'Kanatükid vajusid hunnikusse.', 'The chicken pieces fell into a heap.' ],
	[ 'brake', 'R', 'Burrito veeres graatsiliselt ettepoole.', 'The burrito rolled gracefully forward.' ],
	[ 'brake', 'F', 'Paar friikat tegi kotist minekut.', 'A couple of fries bailed out of the bag.' ],
	[ 'brake', '', 'Karp nihkus paigast. Klient märkab seda.', 'The box shifted. The customer will notice.' ],
	// kerbs and bumps
	[ 'kerb', '', 'Kott hüppas äärekivi peal.', 'The bag bounced over the kerb.' ],
	[ 'kerb', 'D', 'Kola koputas kaanele.', 'The cola gave the lid a little knock.' ],
	[ 'kerb', 'F', 'Friikad raputasid soola maha.', 'The fries shook off their salt.' ],
	[ 'kerb', 'B', 'Seesamiseemned pudenesid saia pealt.', 'The sesame seeds came off the bun.' ],
	[ 'kerb', '', 'Äärekivi saatis kotile tervitusi.', 'The kerb sends its regards to the bag.' ],
	[ 'kerb', 'S', 'Kastepakist tuli tilk.', 'A drop escaped the sauce sachet.' ],
	[ 'kerb', 'M', 'Kokteilile tekkis kerge vaht.', 'The shake got a bit frothy.' ],
	[ 'kerb', '', 'Väike kolks. Klient ehk ei märka.', 'A small bump. The customer might not notice.' ],
	[ 'kerb', 'K', 'Sibulad kolisid kebabis ümber.', 'The onions moved house inside the kebab.' ],
	[ 'kerb', 'N', 'Nuggetid vahetasid kohti.', 'The nuggets swapped places.' ],
	[ 'kerb', '', 'Sõidutee oli olemas. Valisid kõnnitee.', 'There was a road. You chose the pavement.' ],
	[ 'kerb', 'D', 'Kõrs tegi topsis ringi.', 'The straw did a lap of the cup.' ],
	[ 'kerb', 'R', 'Burrito foolium krabises murelikult.', "The burrito's foil rustled nervously." ],
	[ 'kerb', 'C', 'Paneering pudenes.', 'The breading crumbled a little.' ],
	// drifting
	[ 'drift', '', 'Kott kõikus küljelt küljele nagu metronoom.', 'The bag swung side to side like a metronome.' ],
	[ 'drift', 'F', 'Friikad käisid tsentrifuugist läbi.', 'The fries went through the spin cycle.' ],
	[ 'drift', 'D', 'Kola tegi topsis keerise.', 'The cola made a whirlpool in the cup.' ],
	[ 'drift', '', 'Kott driftis ka. Tal oli parem nurk.', 'The bag drifted too. It held a better angle.' ],
	[ 'drift', 'B', 'Burger pööras karbis 90 kraadi.', 'The burger rotated 90 degrees in the box.' ],
	[ 'drift', 'M', 'Kokteil sai korraliku segamise.', 'The shake got a proper stir.' ],
	[ 'drift', 'S', 'Kaste joonistas karbile ringi.', 'The sauce drew a circle in the box.' ],
	[ 'drift', '', 'Kesktõukejõud surus koti vastu ust.', 'Centrifugal force pinned the bag to the door.' ],
	[ 'drift', 'K', 'Kebab tundis g-jõudu.', 'The kebab pulled some serious g.' ],
	[ 'drift', 'N', 'Nuggetid sõitsid karusselliga.', 'The nuggets rode the carousel.' ],
	[ 'drift', '', 'Ilus drift. Toit on teisel arvamusel.', 'Lovely drift. The food disagrees.' ],
	[ 'drift', 'R', 'Burrito rullus lahti nagu garaažiuks.', 'The burrito unrolled like a garage door.' ],
	[ 'drift', 'C', 'Kanatükid kogunesid kurvi välisküljele.', 'The chicken gathered on the outside of the bend.' ],
	[ 'drift', 'D', 'Kola kallas end külg ees üle kaane.', 'The cola surged sideways over the lid.' ],
	// the food cooling
	[ 'cold', 'F', 'Friikad hakkavad leigeks minema.', 'The fries are going lukewarm.', 1 ],
	[ 'cold', 'B', 'Juust burgeri peal tardub.', 'The cheese on the burger is setting.', 1 ],
	[ 'cold', '', 'Kotist ei tõuse enam auru.', 'The bag has stopped steaming.', 1 ],
	[ 'cold', 'D', 'Jää koka sees on sulanud.', 'The ice in the cola has melted.', 1 ],
	[ 'cold', 'K', 'Kebab on toasoe.', 'The kebab is at room temperature.', 1 ],
	[ 'cold', '', 'Klient vaatab juba aknast välja.', 'The customer is looking out of the window.', 2 ],
	[ 'cold', 'F', 'Friikad on külmad ja kurvad.', 'The fries are cold and sad.', 2 ],
	[ 'cold', 'N', 'Nuggetid on kummiseks läinud.', 'The nuggets have gone rubbery.', 2 ],
	[ 'cold', '', 'Klient kirjutab juba arvustust.', 'The customer is already writing a review.', 3 ],
	[ 'cold', '', 'Toit on külm. Nüüd aitab ainult kiirus.', 'The food is cold. Only speed can help you now.', 3 ],
];
export const MISHAPS = L;

// a line for this knock and this bag, never the same one twice in a delivery
export function mishap( cat, bag, used, stage = 0 ) {

	const ok = L.filter( ( q, i ) => q[ 0 ] === cat && ( ! q[ 1 ] || bag.includes( q[ 1 ] ) ) && ( ! stage || q[ 4 ] === stage ) && ! used.has( i ) );
	if ( ! ok.length ) return null;
	const q = ok[ Math.floor( Math.random() * ok.length ) ];
	used.add( L.indexOf( q ) );
	return getLang() === 'en' ? q[ 3 ] : q[ 2 ];

}

// stars lost per knock: [ smallest, largest ] (the size of the knock picks between them)
export const LOSS = { jump: [ 0.25, 1.1 ], crash: [ 0.2, 1.2 ], brake: [ 0.1, 0.25 ], kerb: [ 0.05, 0.12 ], drift: [ 0.1, 0.2 ] };
// the most the bag's knocks and the cold can take each (the rest of the way to 1.0 star)
export const MAX_LOSS = { knock: 3.5, cold: 3 };
// warmth 1 -> 0 over the time limit (about 1.7 x faster than before 9 Dec 2026); hot while warmth is over HOT, then the cold costs
// up to COLD stars at the limit, and late one more star every LATE_S seconds. 1.7 km away: limit 138 s; there in 70 s = 4.8 stars
// before knocks, at the limit 3.6, 25 s late 2.6
export const COLD = 1.4, HOT = 0.65, LATE_S = 25;
export const RATED = 20, BOARD_MIN = 10; // the rating: the last 20 deliveries; on the board after 10

export const starText = v => v.toFixed( 1 ).replace( '.', getLang() === 'en' ? '.' : ',' ) + ' ★';
export const KIND_NAME = [ [ 'eramaja', 'house' ], [ 'kortermaja', 'block of flats' ], [ 'ärihoone', 'office' ] ];
