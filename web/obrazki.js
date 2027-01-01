// Obrazki (emoji) w kolorowych kółkach: produkty, kategorie zakupów, zadania, przepisy. Bez DOM, testowane w scripts/test.mjs.
const fold = s => String(s || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// początki słów → obrazek; pierwsze pasujące wygrywa, więc nazwy szczegółowe stoją przed ogólnymi
const rules = s => s.trim().split('\n').map(l => { const [e, w] = l.trim().split(/\s+(.+)/); return [e, new RegExp('(?:^|[^a-z0-9])(?:' + w.replace(/ *\| */g, '|') + ')')]; });
const find = (rs, name) => { const n = fold(name); return rs.find(([, re]) => re.test(n))?.[0]; };

const PRODUCTS = rules(`
  ☕ kaw[ay]
  🧂 przypraw | papryka slod | papryka wedz | pieprz(?! cay) | kostk[ai] ros | sol(?![a-z])
  🧃 sok(?![a-z])
  🥫 ocet | olej
  🍝 makaron
  🍼 mleko modyf
  👶 kaszka dla | pieluch | niemowl
  🍫 baton
  🪥 plukania ust
  🧴 platki kosm
  🧊 lod w
  🥜 pestk
  🍥 surimi
  🐟 tunczyk | paprykarz | z dorsza
  🥩 poledwica wol
  🧀 ser salat
  🐶 psie
  🐦 ptak
  🌭 kaszank
  🍎 granat
  🍑 figi | persym
  🫐 malin
  🍅 pomidor | passat | koncentrat pom | ketchup
  🧅 cebul | szalot | dymk
  🧄 czosn
  🥕 march | wloszczyzn
  🌶️ chili | jalapen | pieprz cayenne | sriracha | tabasco
  🫑 papryka (?!slod|wedz)
  🥒 ogor | cukini
  🍠 batat
  🍟 frytk
  🥔 ziemniak(?!i w)
  🎃 dyni
  🥦 brokul | kalafior | brukselk
  🥬 kapust | salat | szpinak | rukol | roszpon | jarmuz | por$ | pory | seler
  🍄 piecz?ark | grzyb | bocznia | podgrzyb
  🌽 kukurydz
  🍆 baklazan
  🥑 awokado
  🌱 grosz | groch | fasol | szparag | ciecierzyc | soczewic | soja
  🌿 imbir
  🌿 koper | pietrusz | bazyli | miet | szczypior | kolendr | oregano | tymian | rozmaryn | majeran | ziol | lisc
  🍏 jablka kg | jabl
  🍌 banan
  🍋 cytryn | limonk
  🍊 pomarancz | mandaryn | klementyn | grejpfrut | pomelo
  🍐 grusz
  🍇 winogron | rodzynk
  🥝 kiwi
  🍍 ananas
  🥭 mango
  🍓 truskaw
  🫐 borow | jagod | porzecz
  🍒 wisn | czeresn
  🍑 brzoskw | morel | sliwk
  🍉 arbuz | melon
  🥥 kokos
  🥚 jaj
  🧈 maslo(?! orzech) | margaryn
  🥜 orze | maslo orzech | migdal | nerkow | slonecz | pestk
  🧀 ser(?![a-z]) | serek | twarog | twaroz | mozzarell | parmez | feta | ricott | mascarp | gouda | grana(?!t)
  🥣 jogurt | kefir | maslank | skyr | musli | granol | platki | owsian | budyn | kisiel | deser | kasz
  🥛 mlek | smietan | napoj (?:ows|soj|migd)
  🍚 ryz
  🍝 makaron | spagh | lasag
  🥟 pierog | kopytk | uszk | krokiet
  🍕 pizz
  🍨 lody
  🥐 rogal | croiss | drozdzow | paczk
  🥖 bagiet
  🌯 tortil | pita
  🍞 chleb | bulk | pieczyw | chalk | tost
  🍗 kurcz | indy | udk | podudz | skrzyd | kaczk | drob | nugget
  🌭 kielb | parow | kaban | kaszank | hot ?dog
  🥓 boczek | szynk | salami | poledwica | pasztet | mortadel
  🥩 schab | kark | lopat | wolow | wieprz | mielon | zeber | golon | cielec | antryk | miesn | stek | burger
  🦐 krewet
  🐟 losos | dorsz | mintaj | pstrag | karp | sledz | tunczyk | makrel | ryb | morszczuk | szprot | sardyn | paluszki ryb
  🫒 oliw
  🥫 olej | ocet | musztard | majonez | sos | pesto | konserw | przecier | dzem | hummus | tahini
  🍯 miod | syrop
  🌾 mak[ai] | skrob | drozdz
  🧂 sol(?![a-z]) | przypraw | pieprz | kurkum | kumin | curry | galk | cynamon | vegeta | kostka ros | bulion | papryk
  🍬 cukier(?!ni) | cukierk | zelk | draz | galaretk
  🍫 czekolad | baton | wafel | pralin | kakao
  🍪 ciast(?:k|ecz) | piernik | krakers | herbatnik
  🍰 ciasto | sernik | tort | babk
  🥨 chips | paluszk | chrup | popcorn | precel
  ☕ kaw
  🫖 herbat | yerb
  🧃 sok | napoj | kompot
  🥤 cola | pepsi | oran[zż]
  💧 wod[ay](?! utl| toal)
  🍺 piw
  🍷 win[oa]
  🥂 prosecc | szampan
  🍸 wodk | whisk | gin
  🧻 papier toal | recznik[i]? pap | recznik[i]? kuch | chustecz | serwet
  🪥 past[ay] do zeb | szczotecz | nic dent | plyn do plukania jam
  🧴 szampon | odzywk | zel pod | balsam | krem | dezodor | plyn mic
  🧼 mydl | plyn do nacz | kostk
  🧺 prani | pluk | odplam | proszek do pr
  🧽 gabk | scierecz | plyn | odkamien | wc
  🗑️ work | smiec
  🪒 maszynk | pianka do gol
  💊 witamin | lek | plastr | woda utl
  👶 pieluch | niemowl | dzieci | kaszk
  🐱 kot | zwirek
  🐶 pies | psa | psow | karm
  🔋 bateri
  💡 zarow | lampk
  🕯️ swiecz | zapalk
  🪴 kwiat | ziemia | nawoz | doniczk
  🎁 prezent
`);
// kategoria z listy zakupów → [obrazek, kolor kółka]
export const CATS = {
  'Warzywa i owoce': ['🥬', '#3F9B46'], 'Pieczywo': ['🥖', '#C98A2B'], 'Mięso i ryby': ['🥩', '#D2453F'], 'Nabiał': ['🧀', '#E0A100'], 'Mrożonki': ['❄️', '#2F9BD8'],
  'Spiżarnia': ['🥫', '#A8672E'], 'Napoje': ['🧃', '#1897A0'], 'Słodycze i przekąski': ['🍫', '#D0508F'], 'Alkohol': ['🍷', '#8E3A63'],
  'Chemia i higiena': ['🧴', '#4A7BE0'], 'Dziecko i zwierzęta': ['🐾', '#8A62D6'], 'Dom': ['🏠', '#6B7A8F'], 'Inne': ['🛒', '#7A7F8C'],
};
export const productPic = (name, cat) => { const c = CATS[cat] || CATS.Inne; return [find(PRODUCTS, name) || c[0], c[1]]; };

const TASKS = rules(`
  🧹 odkurz | zamiat | sprzat | porzad | posprzat
  🛁 lazien | wann | prysznic
  🚽 toalet | wc | kibel
  🧺 pran | prasow | posciel | ubran | pralk
  🗑️ smiec | recykl | odpad
  🍽️ nacz | zmywar | kuchni | obiad | gotow
  🧊 lodowk | zamraz
  🪟 okn | okien | lustr
  🧽 podlog | myc | umyc | wyczysc | czyszcz | kurz
  💡 prad | zarow | energi
  🔥 gaz | kociol | kotl | ogrzew
  📶 internet | telefon | wifi
  🧾 czynsz | rachun | oplat | faktur | podat | zaplac
  🔢 licznik | odczyt
  💧 filtr | wod[ay]
  🪴 kwiat | roslin | podlew | nawoz | ogrod | traw
  🫖 czajnik | odkamien
  🐶 pies | psa | psem | spacer | weteryn
  🐱 kot | kuwet
  🚗 auto | samoch | opon | tankow
  📦 paczk | kurier | poczt
  🛒 zakup | kupic | sklep
  💊 lek | aptek | recept
  🩺 lekarz | wizyt | dentyst | badan
  🎁 prezent | urodz
  👶 dziec | przedszk | szkol
  🔧 napraw | wymien | wymian | przeglad | sprzet | dom
  📞 zadzwon | dzwon
`);
export const taskPic = (title, list = '') => find(TASKS, title) || find(TASKS, list) || '📌';

const RECIPES = rules(`
  🍕 pizz
  🍔 burger
  🌮 taco | quesad | tortil | burrito | fajit | wrap | enchil
  🥟 pierog | kopytk | kluski | pyzy | krokiet | gnocc | knedl
  🥞 nalesn | placusz | placki | placek | pancak | racuch | omlet
  🍛 curry | tikka | masal | butter chick
  🍣 sushi | poke
  🍜 ramen | pad thai | udon | stir | azjat | chinsk
  🥗 salat | bowl | surow
  🥪 kanap | tost | pasta jaj | pasta z | hummus
  🥣 owsian | granol | jaglan
  🍳 jaj | szakszuk
  🐟 losos | ryb | dorsz | tunczyk | krewet | sledz
  🍰 ciast | sernik | tort | babk | muffin | brown | szarlot
  🍲 zup | rosol | zurek | barszcz | krem z | gulasz | bigos | leczo | kapusniak | chili | krupnik
  🫕 zapiek | lasag | musak | casser
  🍝 spagh | makaron | penne | carbon | bolon | tagliat
  🥬 golab | kapust
  🍚 risott | ryz | pilaw
`);
const RCAT = { drob: ['🍗', '#E08A1E'], mielone: ['🍖', '#C25B3A'], wieprzowina: ['🥩', '#D2506A'], wolowina: ['🥩', '#A83A3A'], zupy: ['🍲', '#D9731A'], wege: ['🥗', '#3F9B46'], makaron: ['🍝', '#D9A100'] };
const RMEAL = { deser: ['🍰', '#D0508F'], przekaska: ['🥨', '#8A62D6'], sniadanie: ['🍳', '#E0A100'] };
export const recipePic = (name, category, meal) => { const c = RMEAL[meal] || RCAT[category] || ['🍽️', '#6B7A8F']; return [find(RECIPES, name) || c[0], c[1]]; };
