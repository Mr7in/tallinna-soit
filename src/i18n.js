// Two languages: Estonian (the source strings in the code) and English.
// t( 'Eesti tekst' ) returns the English text when the language is English and a translation exists.
// Static markup is translated in place by localize(): every text node keeps its Estonian original.

const EN = {
	'Sõit': 'Driving', 'Helitugevus': 'Volume', 'Juhtimine': 'Controls', 'Vaheleht': 'Tab', 'Kinnita': 'Confirm', 'Muuda': 'Change', 'Vali': 'Select', 'Kirjeldus': 'Description', 'Sinu kohad maailmas': 'Your places in the world', 'Ringrajad · Sprint · Drift · Hüpped · Avastused': 'Circuits · Sprint · Drift · Jumps · Discoveries', 'Auto, värv, veljed, numbrimärk': 'Car, colour, rims, number plate', 'Juhiabid · Heli · Graafika · Konto': 'Driver aids · Sound · Graphics · Account', 'Võimsus': 'Power', 'Kaal': 'Weight', 'Pöörded': 'Revs', 'Vedu': 'Drive', 'Ava täielik edetabel': 'Open full leaderboard', 'Mängija': 'Player', 'Eelmine lugu': 'Previous track', 'Esita / paus': 'Play / pause',
	// main menu
	'Sõida': 'Drive', 'Režiimid': 'Modes', 'Garaaž': 'Garage', 'Seaded': 'Settings', '‹ Tagasi': '‹ Back', 'Tagasi': 'Back',
	'Auto': 'Car', 'Seadistus': 'Setup', 'Oma värv': 'Custom colour', 'Numbrimärk': 'Number plate',
	'hj': 'hp', 'kg': 'kg', 'p/min': 'rpm', 'vedu': 'drive', 'Laen linna': 'Loading the city', 'Tänavad': 'Streets', 'Rada ja paddock': 'Track and paddock', 'Valmis': 'Ready', 'Puuduta ekraani': 'Tap the screen',
	'Maa-ameti 3D-majad ja ortofoto': '3D buildings and terrain from the Estonian Land Board',
	'Oih! Linna andmeid ei saanud laadida.': 'Oops! The city data could not be loaded.',
	// options
	'Käigukast': 'Gearbox', 'Automaat': 'Automatic', 'Manuaal': 'Manual', 'Poolautomaat': 'Semi-automatic',
	'Füüsika': 'Physics', 'Klassikaline': 'Classic', 'Jolt (simulatsioon)': 'Jolt (simulation)', 'Füüsika: Jolt (simulatsioon)': 'Physics: Jolt (simulation)', 'Jolti ei saanud laadida': 'Could not load Jolt',
	'Juhiabid': 'Driving aids', 'Algaja': 'Beginner', 'Keskmine': 'Intermediate', 'Pro': 'Pro', 'Kohandatud': 'Custom', 'ABS': 'ABS', 'Veojõukontroll': 'Traction control',
	'Stabiilsuskontroll': 'Stability control', 'Roolimisabi': 'Steering assist', 'Osaline': 'Partial', 'Pidurdusabi': 'Braking assist', 'Tasakaalus': 'Balanced',
	'Juhiabid: A = Algaja, K = Keskmine, P = Pro, C = Kohandatud': 'Driving aids: B = Beginner, I = Intermediate, P = Pro, C = Custom', 'Abid: Algaja': 'Aids: Beginner', 'Abid: Keskmine': 'Aids: Intermediate', 'Abid: Pro': 'Aids: Pro', 'Abid: Kohandatud': 'Aids: Custom', 'Värv': 'Colour', 'Tehase': 'Stock', 'Värv 2': 'Colour 2', 'Värv 3': 'Colour 3', 'Värv 4': 'Colour 4', 'Värv 5': 'Colour 5', 'Oma': 'Custom',
	'Veljed': 'Rims', 'Mustad': 'Black', 'Kuldsed': 'Gold', 'Valged': 'White', 'Punased': 'Red', 'Sinised': 'Blue',
	'Kõrgus': 'Ride height', 'Madal': 'Low', 'Väga madal': 'Very low',
	'Sõidutunne': 'Handling', 'Haardub': 'Grippy', 'Pigem haardub': 'Mostly grip', 'Pigem libiseb': 'Mostly slide', 'Libiseb': 'Slidey',
	'Summuti': 'Exhaust', 'Sport': 'Sport', 'Koht': 'Place', 'Kaamera': 'Camera', 'Taga': 'Chase', 'Kaugel': 'Far', 'Kapott': 'Bonnet', 'Stange': 'Bumper', 'Droon': 'Drone',
	'Graafika': 'Graphics', 'Kerge': 'Light', 'Täis': 'Full', 'Heli': 'Sound', 'Sees': 'On', 'Väljas': 'Off', 'Muusika': 'Music', 'Keel': 'Language',
	// pause
	'Paus': 'Paused', 'Jätka': 'Resume', 'Lõpeta režiim': 'End mode', 'Alusta uuesti': 'Restart', 'Mänguheli': 'Game sound', 'Fotorežiim': 'Photo mode', 'Tagasi teele': 'Back on the road', 'Peamenüü': 'Main menu',
	'Salvesta pilt': 'Save picture', 'Sulge': 'Close', 'Kaart': 'Map', 'Minu auto': 'My car',
	'Kliki kohta, kuhu tahad sõita': 'Click where you want to drive', 'Puuduta kohta, kuhu tahad sõita': 'Tap where you want to drive',
	'Lohista · näpista suumiks · <b>puuduta kohta</b> = teleport': 'Drag · pinch to zoom · <b>tap a place</b> = teleport',
	'Kang liigutab · RT/LT suumib · <b>A</b> = teleport · <b>B</b> sulgeb': 'Stick moves · RT/LT zooms · <b>A</b> = teleport · <b>B</b> closes',
	'Lohista · rullik suumib · <b>kliki</b> = teleport · <b>M</b> sulgeb': 'Drag · wheel zooms · <b>click</b> = teleport · <b>M</b> closes',
	'Lohista hiirega · rullik suumib ·': 'Drag with the mouse · wheel zooms ·', 'salvestab ·': 'saves ·', 'sulgeb': 'closes',
	// toasts
	'Vaba sõit': 'Free roam', 'Järgmine lugu': 'Next track', 'Muusika on väljas': 'Music is off', 'Pult ühendatud': 'Controller connected', 'Auto uppus!': 'The car sank!', '3 sekundit tagasi': '3 seconds back', 'Teleport': 'Teleport',
	// car texts
	'4WD · Turbo · Boxer 2.2': '4WD · Turbo · Boxer 2.2', 'Esivedu · Turbo · 5 silindrit': 'FWD · Turbo · 5 cylinders', 'Tagavedu · S14 2.3': 'RWD · S14 2.3', 'Tagavedu · Turbo · Cosworth YB 2.0': 'RWD · Turbo · Cosworth YB 2.0', 'Tagavedu · Turbo · Bokser-6 3.0': 'RWD · Turbo · Flat-six 3.0',
	'Grupp A ringrajasõidu homologatsiooniauto 1987. aastast, tehti vaid 500 tükki. Cosworthi kahe-liitrine turbo, suur tagatiib ja tagavedu: kui turbo ärkab, tahab tagumine ots küljele minna.': 'A Group A touring car homologation special from 1987, only 500 were built. Cosworth two-litre turbo, a big rear wing and rear drive: when the turbo wakes up, the tail wants to come round.',
	'Esimene Porsche 911 Turbo (930) aastast 1975, oma aja kiireim auto Saksamaal. Mootor on taga, turbo tuleb hilja ja järsult ning vaid neli käiku. Kiire ja metsik, sõida austusega.': 'The first Porsche 911 Turbo (930) from 1975, the fastest car in Germany in its day. Engine in the back, turbo lag then a kick, and only four gears. Fast and wild, drive it with respect.',
	'Ralli MM-i tiitlite auks tehtud piiratud seeria 1998. aastast. Lai WRC-kere, kuldsed veljed ja 2,2-liitrine turbo-boxer. Nelikvedu haarab igal pinnal, kõige kodusem kitsastel vanalinna tänavatel.': 'A limited run from 1998 built to celebrate world rally titles. Wide WRC body, gold wheels and a 2.2 litre turbo boxer. Four wheel drive grips on any surface, most at home on the narrow streets of the Old Town.',
	'Tolle aja kõige kiirem Volvo universaal (1995), mille arendusse panustas ka Porsche. 2,3-liitrine viiesilindriline turbo. Esivedu ja suur pöördemoment teevad temast sirgete kuninga, aga kurvi tuleb sõita ettevaatlikult.': 'The fastest Volvo estate of its day (1995), developed with a hand from Porsche. A 2.3 litre five cylinder turbo. Front wheel drive and big torque make it the king of the straights, but take the corners with care.',
	'Ringrajasõidu jaoks sündinud homologatsiooniauto: kastilised poritiivad ja kõrgete pööretega neljasilindriline S14. Kerge, täpne ja tagaveoline, ehk loodud driftimiseks.': 'A homologation car born for circuit racing: box arches and the high revving four cylinder S14. Light, precise and rear wheel drive, so made for drifting.',
	'4WD · Turbo · 4G63 2.0': '4WD · Turbo · 4G63 2.0', 'Tagavedu · Biturbo · V6 3.0': 'RWD · Twin turbo · V6 3.0',
	'Tommi Mäkineni neljanda järjestikuse ralli MM-tiitli auks tehtud eriseeria (1999). Kahe-liitrine 4G63 turbo, nelikvedu ja aktiivne tagadiferentsiaal, mis aitab ninal kurvi keerata. Madalam, teravam ja kiirem kui tavaline Evo, kitsastel tänavatel raske kinni püüda.': 'A special edition (1999) celebrating Tommi Mäkinen\'s fourth world rally title in a row. A 2.0 litre 4G63 turbo, four wheel drive and an active rear differential that helps the nose into a corner. Lower, sharper and quicker than a regular Evo, and hard to catch on narrow streets.',
	'Nissani 1989. aasta superauto: kolmeliitrine kaksikturboga V6, 280 hj ja tagavedu. Raske ja stabiilne suurel kiirusel, aga kui mõlemad turbod puhuvad, tahab tagumine ots ise kurvi keerata.': 'Nissan\'s 1989 supercar: a three litre twin turbo V6, 280 PS and rear wheel drive. Heavy and steady at speed, but once both turbos blow, the tail wants to turn the corner by itself.',
	// modes list
	'Sõida kuhu tahad. Kaamerad, driftitsoonid ja avastused on alati sees.': 'Drive wherever you like. Speed cameras, drift zones and discoveries are always on.',
	'Ringrajad': 'Circuits', 'Sprint: punktist punkti, tee valid ise': 'Sprint: point to point, pick your own route', 'Driftitsoonid': 'Drift zones', 'Avastused': 'Discoveries',
	'Kiiruskaamerad': 'Speed cameras', 'Vaatekohad': 'Viewpoints', 'TLN-märgid': 'TLN tokens',
	'väravat': 'gates', '3 ringi': '3 laps', 'linnulennult': 'as the crow flies', 'Parim kombo': 'Best combo', 'Suurim kiirus': 'Top speed',
	'Võidusõidud': 'Races', 'Suund': 'Direction', 'Õigetpidi': 'Forward', 'Tagurpidi': 'Reverse', 'tagurpidi': 'reverse', 'TEELT VÄLJAS': 'OFF THE ROAD', 'aeg jookseb 3x': 'the clock runs 3x', 'tsooni läbimõõt': 'zone diameter',
	// intros
	'Ringrada': 'Circuit', 'Sprint': 'Sprint', 'Driftitsoon': 'Drift zone', 'Start': 'Start', 'START': 'START', 'FINIŠ': 'FINISH', 'Alusta': 'Start', 'parim': 'best', 'Parim': 'Best', 'pikkus': 'length', 'rekord': 'record', 'Rekord': 'Record', 'leitud': 'found',
	'Sõida läbi kollaste väravate nende järjekorras. Punane värav on start ja finiš. Kollane nool ristmiku kohal näitab, kuhu pöörata, ja rada on sinise joonena minikaardil. Ringe võid sõita nii palju kui tahad: iga ringi aeg läheb kirja ja kummitusauto sõidab sinuga kaasa: sinu enda parim ring või edetabeli kiireim, kui see on sinust kiirem. Vastase alistamine annab lisa-XP-d.': 'Drive through the yellow gates in order. The red gate is the start and the finish. A yellow arrow above a junction shows which way to turn, and the route is the blue line on the minimap. Do as many laps as you like: every lap is timed and a ghost car drives along with you: your own best lap, or the leaderboard\'s fastest when it beats yours. Beating that rival earns bonus XP.',
	// XP and levels
	'Tase': 'Level', 'Uus tase': 'New level', 'Uus tiitel': 'New title', 'Uus auto': 'New car', 'Kummitus': 'Ghost', 'Edetabeli parim': 'Leaderboard best', 'Minu parim': 'My best', 'Puudub': 'None',
	'VASTANE': 'RIVAL', 'VASTANE ALISTATUD': 'RIVAL BEATEN', 'Vastane alistatud': 'Rival beaten', 'Ring läbitud': 'Lap done', 'Sprint läbitud': 'Sprint done', 'Uus parim aeg': 'New best time',
	'Drift': 'Drift', 'Hüpe': 'Jump', 'Uus rekord': 'New record', 'TLN-märk': 'TLN badge', 'Uus vaatekoht': 'New viewpoint', 'Päeva esimene sõit': 'First drive of the day',
	'Kaamera rekord': 'Speed camera record', 'Drifti rekord': 'Drift record', 'Tsooni rekord': 'Zone record', 'Hüppe rekord': 'Jump record',
	'Tase %n käes. Auto ootab garaažis.': 'Level %n reached. The car is waiting in the garage.',
	'Veel %n XP-d. XP-d annavad sõidetud kilomeetrid, driftid, hüpped, võidusõidud, rekordid, märgid ja vaatekohad.': '%n XP to go. XP comes from kilometres driven, drifts, jumps, races, records, badges and viewpoints.',
	'Õpilasjuht': 'Learner driver', 'Pühapäevasõitja': 'Sunday driver', 'Linnasõitja': 'City driver', 'Kristiine kulgur': 'Kristiine cruiser', 'Tänavarebane': 'Street fox',
	'Laagna kanali kiirlane': 'Laagna canal speedster', 'Ülemiste neljapäevane': 'Ülemiste Thursday regular', 'Smuuli kuningas': 'King of Smuuli', 'Kloostrimetsa legend': 'Kloostrimetsa legend',
	'Tallinna äss': 'Tallinn ace', 'Linnaringi meister': 'Linnaring master',
	'Sõida stardist finišisse nii kiiresti kui saad. Tee valid ise, väravaid ei ole, aga sõita tuleb mööda tänavaid: murul, hoovis ja platsil jookseb kell kolm korda kiiremini. Finiš on punane märk minikaardil ja punane värav tänaval. Kaardi saad lahti M-klahviga.': 'Get from the start to the finish as fast as you can. Pick your own route, there are no gates, but stay on the streets: on grass, in courtyards and on squares the clock runs three times as fast. The finish is the red mark on the minimap and a red gate on the street. Open the map with M.',
	'Oranž ring kaardil on tsoon. Punkte annab nurk korda kiirus: mida kiiremini ja suurema nurga all, seda rohkem, aga üle 85 kraadi on juba spinn. Kordaja kasvab ainult hea drifti ja stiiliga: kiire sisenemine, üleminek ühelt küljelt teisele, suur nurk, kiire drift ja saba lähedal pargitud autodele või seinale. Lohakas aeglane libisemine laseb kordajal kukkuda, puudutus poolitab selle, kokkupõrge või spinn kaotab kombo.': 'The orange ring on the map is the zone. Points are angle times speed: the faster and the bigger the angle, the more, but past 85 degrees it is a spin. The multiplier only grows with a good drift and style: a fast entry, a transition from one side to the other, a big angle, a high-speed drift and the tail close to parked cars or a wall. A slow, sloppy slide lets the multiplier drop, a touch halves it, a crash or a spin loses the combo.',
	'Linnas on kiiruskaamerad. Sõida kaamerast mööda nii kiiresti kui julged: kirja läheb sinu suurim kiirus iga kaamera all. Kaamerad on kaardil punased täpid. Alustad esimese kaamera lähedalt, mille all sa veel käinud ei ole.': 'There are speed cameras around the city. Pass a camera as fast as you dare: your top speed under each camera is recorded. Cameras are the red dots on the map. You start near the first camera you have not passed yet.',
	'Sinised valgussambad on vaatekohad: 19 paika üle linna ja selle ümbruse, sambad paistavad kaugele. Sõida ketta sisse ja jää keskele seisma, siis tõuseb kaamera droonina õhku ja näitab vaadet. Koht, kus oled käinud, läheb roheliseks. Kaardil on leitud kohad rohelised ja leidmata sinised.': 'The blue pillars of light are viewpoints: 19 spots around the city and its surroundings, visible from far away. Drive onto the disc and stop in the middle, and the camera lifts off like a drone and shows you the view. A spot you have been to turns green. On the map, the ones you have found are green and the ones you have not are blue.',
	'Üle kogu mängualal hõljub 100 Tallinna logo kujulist sinivalget hologrammi, peamiselt suurtel teedel. Märk ilmub minikaardile, kui oled sellest umbes 300 meetri kaugusel, ja suurel kaardil näed linnaosade kaupa, mitu on veel leidmata. Sõida märgist läbi, et see kokku korjata. 25 märki avab Toyota Celica GT-Four WRC, 50 Nissan Skyline GT-R R34, 75 Toyota GR Yaris Rally1 ja kõik 100 Ferrari F40 LB-Works.': 'A hundred blue-and-white holograms in the shape of the Tallinn logo float all over the play area, mostly on the big roads. A badge shows up on the minimap once you are about 300 metres from it, and the big map shows how many are still out there in each district. Drive through a badge to collect it. 25 badges unlock the Toyota Celica GT-Four WRC, 50 the Nissan Skyline GT-R R34, 75 the Toyota GR Yaris Rally1 and all 100 the Ferrari F40 LB-Works.',
	// Tallinn badges and the cars they unlock
	'märki': 'badges', 'Tallinna märki': 'Tallinn badges', 'Lukus': 'Locked', 'Uus auto avatud': 'New car unlocked', 'Proovi kohe': 'Try it now', 'Hiljem': 'Later',
	'Veel %n märki puudu. Märgid hõljuvad üle linna, minikaardile ilmuvad nad 300 m kauguselt.': '%n more badges to go. They float all over the city and show on the minimap from 300 m away.',
	'%car: veel %n märki': '%car: %n badges to go', 'Kõik autod on avatud!': 'Every car is unlocked!', '%n Tallinna märki leitud. Auto ootab garaažis.': '%n Tallinn badges found. The car is waiting in the garage.',
	'4WD · Turbo · 3S-GTE 2.0': '4WD · Turbo · 3S-GTE 2.0', '4WD · Biturbo · RB26DETT 2.6': '4WD · Twin turbo · RB26DETT 2.6', '4WD · Turbo + hübriid · 1.6': '4WD · Turbo + hybrid · 1.6', 'Tagavedu · Biturbo · V8 2.9': 'RWD · Twin turbo · V8 2.9',
	'Carlos Sainzi 1992. aasta maailmameistri auto Castroli värvides. Kahe-liitrine turbo 3S-GTE, püsiv nelikvedu ja lühikesed käigud: kruusal kodus, linnas kiire ja andestav. Avaneb 25 Tallinna märgiga.': 'Carlos Sainz\'s 1992 world championship car in Castrol colours. Two-litre 3S-GTE turbo, permanent four wheel drive and short gears: at home on gravel, quick and forgiving in town. Unlocks with 25 Tallinn badges.',
	'Briani hõbe-sinine Skyline filmist 2 Fast 2 Furious. Legendaarne RB26DETT kaksikturbo ja ATTESA nelikvedu, mis saadab jõu tavaliselt taha ja aitab alles libisedes ette. Raske, aga pidamatult kiire. Avaneb 50 Tallinna märgiga.': 'Brian\'s silver and blue Skyline from 2 Fast 2 Furious. The legendary RB26DETT twin turbo and ATTESA four wheel drive, which sends the power to the back and only helps at the front once you slide. Heavy, but relentlessly fast. Unlocks with 50 Tallinn badges.',
	'Toyota 2023. aasta Rally1 tehaseauto: 1,6-liitrine turbo pluss hübriidvõimendus, kokku üle 500 hj, nelikvedu ja järjestikkast. Mängu kõige teravam ja haardvam auto. Avaneb 75 Tallinna märgiga.': 'Toyota\'s 2023 Rally1 works car: a 1.6 litre turbo plus hybrid boost, over 500 hp in all, four wheel drive and a sequential box. The sharpest and grippiest car in the game. Unlocks with 75 Tallinn badges.',
	'Liberty Walki laiakereline Ferrari F40: 2,9-liitrine kaksikturbo V8, umbes 1250 kg ja tagavedu. Turbo tuleb sisse nagu lüliti, nii et gaasipedaaliga tuleb olla õrn. Mängu tipp, avaneb kõigi 100 Tallinna märgiga.': 'Liberty Walk\'s widebody Ferrari F40: a 2.9 litre twin turbo V8, about 1250 kg and rear drive. The turbos come in like a switch, so go gently on the throttle. The top of the game, unlocks with all 100 Tallinn badges.',
	'Vajuta ENTER või nuppu, et alustada': 'Press ENTER or the button to start',
	// hud
	'LÄKS': 'GO', 'RING': 'LAP', 'UUS PARIM': 'NEW BEST', 'UUS REKORD': 'NEW RECORD', 'KAAMERA': 'CAMERA', 'DRIFT KATKES': 'DRIFT LOST', 'SPIN': 'SPIN', 'punkti kadus': 'points lost', 'KIIRE SISENEMINE': 'FAST ENTRY', 'ÜLEMINEK': 'TRANSITION', 'SUUR NURK': 'BIG ANGLE', 'KIIRE DRIFT': 'HIGH SPEED', 'LÄHEDAL': 'PROXIMITY', 'PUUDUTUS': 'TOUCH', 'TLN-MÄRK': 'TLN TOKEN', 'AVASTATUD': 'DISCOVERED', 'VAATEKOHT': 'VIEWPOINT', 'DRIFTITSOON': 'DRIFT ZONE',
	'Tabasalu kardirada': 'Tabasalu karting circuit', 'Tabasalu kardirada Harku teel: umbes kilomeetri pikkune ring seitsme kurviga, punavalgete teekividega kurvide sees ja kolme tihedama pöörde järel pikk tagasiminek. Teekivid, rehvimüürid ja koonused on päris rajalt. Paddockis seisavad võistlusmeeskondade telgid ja autod. Sõida väravatest nende järjekorras läbi; start ja finiš on pikal sirgel.': 'The Tabasalu karting circuit on Harku tee: a lap of about a kilometre with seven corners, red and white kerbs on the inside of the bends, tyre walls and cones as on the real track. Race team tents and cars stand in the paddock. Drive through the gates in order; the start and finish is on the long straight.', 'Gymkhana': 'Gymkhana', 'Lennujaama gymkhana': 'Airport gymkhana', 'Lennujaama hüppemägi': 'Airport kicker', 'Hüppemägi': 'Kicker', 'mäe kõrgus': 'kicker height', 'KOONUS': 'CONE', 'Lennujaama plats': 'Airport apron', 'Terminali plats': 'Terminal apron',
	'Hoovõtt mööda lennurada, hüppemägi raja idaotsas': 'Run-up along the runway, the kicker at its east end',
	'Koonustega rada Tallinna lennujaama lõunapoolsel betoonplatsil. Sõida läbi väravate: slaalom koonuste vahelt, tagasipööre, täisring ümber posti ja uus tagasipööre. Valged jooned näitavad rada. Iga maha sõidetud koonus lisab ajale ühe sekundi. Käsipidur (tühik) aitab pöördeid driftiga võtta.': 'A cone course on the south concrete apron of Tallinn Airport. Drive through the gates: a slalom between the cones, a hairpin, a full circle round the post and another hairpin. White lines mark the course. Every cone you knock down adds one second. The handbrake (space) helps you drift the turns.',
	'Pikk koonustega rada otse Tallinna lennujaama terminali ees. Slaalom, tagasipööre lennukite sabade taga, siis Eesti lennuki tiiva alt läbi ja kõigi kolme Balti lennuki ninade alt, nina- ja peatelikute vahelt. Põhjaküljel täisring ümber posti ja lõpuks veel üks slaalom. Iga maha sõidetud koonus lisab ajale ühe sekundi.': 'A long cone course right in front of the Tallinn Airport terminal. A slalom, a hairpin behind the planes\' tails, then under the wing of the Estonian plane and under the noses of all three Baltic planes, between the nose gear and the main gear. A full circle round the post on the north side and one more slalom to finish. Every cone you knock down adds one second.',
	'Terminali gymkhana': 'Terminal gymkhana',
	'Tallinna lennujaama stardiraja idapoolses otsas, Ülemiste järvest eemal, on suur hüppemägi. Alustad raja peal, mägi on otse ees: üle kilomeetri hoovõttu, nii et anna täis gaasi ja hoia auto sirge. Kollased jooned raja peal näitavad maandumise kaugust iga 25 meetri tagant. Hüpe läheb kirja ainult siis, kui maandud ratastele.': 'There is a big kicker at the east end of the Tallinn Airport runway, away from Lake Ülemiste. You start on the runway with the kicker straight ahead: more than a kilometre of run-up, so go flat out and keep the car straight. Yellow lines on the runway show the landing distance every 25 metres. A jump only counts if you land on your wheels.',
	'HÜPE': 'JUMP', 'HÜPE KATKES': 'JUMP LOST', 'maandu ratastele': 'land on your wheels', 'õhus': 'airtime', 'kõrgus': 'height', 'Hüpped': 'Jumps', 'Hüppe rekordid': 'Jump records',
	'Hüpped on sõites alati sees. Kui auto kõik neli ratast on maast lahti, hakkab mõõtmine: pikkus stardipunktist maandumiseni, aeg õhus ja suurim kõrgus maapinnast. Hüpe läheb kirja, kui maandud ratastele. Katusele või seina sisse lõppenud hüpe ei loe. Kolm rekordit on eraldi ja iga rekordi juures on auto, millega see sõideti. Otsi künkaid, kaldteid ja parkimismaju.': 'Jumps are always on while you drive. When all four wheels leave the ground the measuring starts: the distance from take-off to landing, the time in the air and the greatest height above the ground. A jump counts when you land on your wheels. A jump that ends on the roof or in a wall does not count. The three records are kept separately, each with the car it was set in. Look for hills, ramps and multi-storey car parks.',
	'ring': 'lap', 'värav': 'gate', 'eelmine': 'last', 'finišini': 'to the finish',
	// accounts
	'Konto': 'Account', 'Edetabel': 'Leaderboard', 'Logi sisse': 'Sign in', 'Loo konto': 'Create account', 'Logi välja': 'Sign out', 'Kasutajanimi': 'Username', 'E-post': 'Email', 'Salasõna': 'Password',
	'Unustasid salasõna?': 'Forgot your password?', 'Kirjuta oma e-post ja vajuta uuesti.': 'Type your email and press again.', 'Kui selle e-postiga konto on olemas, saatsime sinna salasõna vahetamise lingi.': 'If an account with this email exists, we sent a password reset link there.',
	'Kontod ei ole veel sisse lülitatud.': 'Accounts are not switched on yet.', 'Saatsime sulle kinnituskirja. Ava kiri ja kinnita oma e-post.': 'We sent you a confirmation email. Open it and confirm your address.',
	// leaderboards
	'Edetabelid': 'Leaderboards', 'Üldarvestus': 'Overall', 'Kõik edetabelid': 'All leaderboards', 'Sina': 'You', 'Sprint': 'Sprint', 'Drift': 'Drift', 'Kiirus': 'Speed',
	'Pikim hüpe': 'Longest jump', 'Kauem õhus': 'Most airtime', 'Kõrgeim hüpe': 'Highest jump', 'Suurim driftikombo': 'Biggest drift combo', 'Suurim kiirus kaamera all': 'Top speed past a camera',
	'mängija': 'player', 'mängijat': 'players', 'poodium': 'podium', 'edetabelit': 'boards', 'Veel tulemusi ei ole': 'No results yet',
	'Punktid iga edetabeli kümne parima koha eest': 'Points for every top ten place on every board',
	'Iga edetabeli kümme parimat saavad punkte: 25, 18, 15, 12, 10, 8, 6, 4, 2 ja 1.': 'The top ten of every board score points: 25, 18, 15, 12, 10, 8, 6, 4, 2 and 1.',
	'Logi sisse, et ka sinu tulemused edetabelisse jõuaksid.': 'Sign in to get your results on the leaderboards too.',
	'Laen edetabeleid…': 'Loading the leaderboards…', 'Laen edetabelit…': 'Loading the leaderboard…', 'Laen…': 'Loading…',
	'Edetabeleid ei saanud laadida. Proovi hiljem uuesti.': 'The leaderboards could not be loaded. Try again later.', 'Edetabelit ei saanud laadida. Proovi hiljem uuesti.': 'The leaderboard could not be loaded. Try again later.',
	'Siin pole veel kellegi tulemust. Sõida esimesena!': 'Nobody has a result here yet. Be the first!', 'Sinu tulemust siin veel ei ole.': 'You have no result here yet.',
	'Mängijat ei leitud.': 'Player not found.', 'Sellel mängijal pole veel tulemusi.': 'This player has no results yet.',
	'Sisse logitud': 'Signed in', 'Edetabelis veel aegu ei ole.': 'No times on the board yet.', 'Logi sisse, et sinu ajad läheksid edetabelisse.': 'Sign in to put your times on the leaderboard.',
	// controls
	'/ nooled ·': '/ arrows ·', 'käsipidur (drift) ·': 'handbrake (drift) ·', 'käigud ·': 'gears ·', 'kaamera · parem hiireklahv + hiir vaatab ringi ·': 'camera · hold the right mouse button and move to look around ·',
	'Tahhomeetrit ja minikaarti saab hiirega lohistada, minikaarti nurgast suurendada. Topeltklikk viib tagasi algsesse kohta.': 'Drag the rev counter and the minimap with the mouse, resize the minimap from its corner. Double click puts them back.',
	'Kaadrilimiit': 'Frame limit', 'Piiramata': 'Unlimited',
	'Tahhomeeter': 'Rev counter', 'Analoog': 'Analogue', 'Digiriba': 'Digital strip',
	'See koht on mängualast väljas. Vali koht kaardi värvilisel osal.': 'That place is outside the game area. Pick a spot on the coloured part of the map.', 'kaart ·': 'map ·', '3 sekundit tagasi ·': '3 seconds back ·', 'järgmine lugu ·': 'next track ·', 'fotorežiim ·': 'photo mode ·', 'FPS ·': 'FPS ·', 'paus': 'pause',
	'Pult:': 'Controller:', 'gaas ·': 'throttle ·', 'pidur ·': 'brake ·', 'käsipidur · parem kang vaatab ringi ·': 'handbrake · right stick looks around ·', 'kaamera ·': 'camera ·', 'tagasi ·': 'back ·', 'tagasi teele ·': 'back on the road ·', 'signaal ·': 'horn ·', 'muusika ·': 'music ·', 'Suurenda': 'Enlarge', 'Pisenda': 'Shrink', 'Esitusloend': 'Playlist', 'Juhuslik järjestus': 'Shuffle', 'Juhuslik järjestus sees': 'Shuffle on', 'Lood järjest': 'Playing in order', 'Loo asukoht': 'Track position', 'TÜHIK': 'SPACE',
};

let lang = 'et';
try { lang = localStorage.getItem( 'tsoit2.lang' ) || ( ( navigator.language || 'et' ).toLowerCase().startsWith( 'et' ) ? 'et' : 'en' ); } catch { /* private mode */ }

export const getLang = () => lang;
export const t = s => lang === 'en' && EN[ s ] !== undefined ? EN[ s ] : s;

export function localize( root = document.body ) {

	const w = document.createTreeWalker( root, NodeFilter.SHOW_TEXT );
	for ( let n = w.nextNode(); n; n = w.nextNode() ) {

		if ( n.__et === undefined ) { const s = n.nodeValue.trim(); if ( ! s || EN[ s ] === undefined ) continue; n.__et = n.nodeValue; n.__key = s; }
		n.nodeValue = lang === 'en' ? n.__et.replace( n.__key, EN[ n.__key ] ) : n.__et;

	}

	document.documentElement.lang = lang;

}

export function setLang( l ) {

	lang = l;
	try { localStorage.setItem( 'tsoit2.lang', l ); } catch { /* private mode */ }
	localize();

}
