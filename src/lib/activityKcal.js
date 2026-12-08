// Hvad bevægelse koster, ud over det man alligevel ville brænde ved at sidde ned.
//
// Tallene er NETTO: en time på sofaen koster også noget, og det er trukket fra,
// for det ligger allerede i det målte forbrug. Derfor ser tallene mindre ud end
// dem, et ur viser.
//
// Enheden er kcal pr. minut pr. kilo kropsvægt, så den samme træning koster mindre,
// efterhånden som man bliver lettere. Det er skøn, ikke facit.
//
// TRÆNING ER ALDRIG ET KRAV. Planen handler kun om maden (se lib/plan.js), så
// tallene her bruges til én ting: at lægge det, man faktisk har lavet, på
// hygge-kontoen. Der er ingen ugemål og ingen dage, der "mangler".
import { addDays } from './dates'

// Vi VED ikke, hvad en bestemt træning har kostet. Derfor bruger appen som
// udgangspunkt ÉN sats for al bevægelse: minutter gange satsen. Slagsen (VR-spil,
// badminton, svømning) er kun en etiket, man kan kigge tilbage på. Satsen svarer
// til en rask gåtur eller rolig styrketræning.
//
// Før havde hver slags sin egen sats, så en gåtur på 50 minutter blev til
// "0,76 træning" og en time badminton til "0,71". Det er en præcision, der ikke
// findes.
//
// Det rigtige kalorietal kommer et andet sted fra: det MÅLTE forbrug, som
// regnes ud af vægtens udvikling sammenholdt med det, der er logget. Det fanger
// over et par uger, hvad bevægelsen reelt har givet, uanset hvad vi antog her.
const PER_MIN_PER_KG = 0.056

// Tre undtagelser, hvor der findes noget bedre end den ene sats:
//
// 1. Gåture med km. Gang koster næsten det samme pr. km, uanset tempoet, og km
//    kan uret måle — det kan intensiteten ikke. Er hele dagen gang, og står der
//    km, regnes den ud fra distancen.
const PER_KM_PER_KG = 0.55

// 2. Cirkeltræning. Tabellerne over, hvad aktiviteter koster (Compendium of
//    Physical Activities), har rolig cirkeltræning på samme niveau som satsen
//    ovenfor og hård cirkeltræning uden pauser på omkring det dobbelte. Et pas,
//    hvor cirka halvdelen er hårdt, lander midt imellem: halvanden gang satsen.
//    Det er stadig et ca.-tal — men et bedre ca.-tal end at lade som om, det
//    koster det samme som en gåtur.
const CIRCUIT_PER_MIN_PER_KG = 0.084

// 3. Urets eget tal. Står der kcal på dagen, er det dét tal, der bruges, uanset
//    slags, minutter og km. Det skal være urets AKTIVE kcal — de SAMLEDE har også
//    det med, man ville have brændt ved at sidde stille i samme tid. Ure gætter
//    ud fra pulsen og viser tit for meget, især på gåture, så feltet er valgfrit.
//
// Står der flere slags på samme dag (fx "gang og cirkel"), vides det ikke, hvor
// mange af minutterne der var hvad, og så bruges den almindelige sats.

// Er det cirkeltræning — og kun det? Både knappen ("cirkel") og selvskrevet
// tekst ("cirkeltræning") tæller.
export function isCircuit(kind) {
  const k = String(kind || '').trim().toLowerCase()
  return k.startsWith('cirkel') && !k.includes(' og ')
}

// Længden på den træning, prislisten bruger som eksempel ("én træning på 45 min")
export const SESSION_MINUTES = 45

// Hvad dagens bevægelse kostede
export function kcalForMovement(entry, kg) {
  const minutes = Number(entry?.minutes)
  if (!(minutes > 0)) return 0
  const watch = Number(entry?.kcal)
  if (watch > 0) return watch
  if (!(kg > 0)) return 0
  const km = Number(entry?.km)
  if (km > 0 && entry?.kind === 'gang') return km * PER_KM_PER_KG * kg
  if (isCircuit(entry?.kind)) return minutes * CIRCUIT_PER_MIN_PER_KG * kg
  return minutes * PER_MIN_PER_KG * kg
}

// Dagens kcal, når en tur mere lægges til en dag, der allerede har bevægelse.
// Har ingen af de to et tal fra uret, er der intet at gemme (null), og dagen
// regnes på minutter som før. Har mindst én af dem, bliver hele dagen til ét
// tal: urets tal for den tur, uret målte, og appens skøn for den anden —
// ellers ville den anden tur falde ud af regnestykket.
export function kcalWithOneMore(had, added, kg) {
  if (!(Number(had?.kcal) > 0) && !(Number(added?.kcal) > 0)) return null
  return Math.round(kcalForMovement(had, kg) + kcalForMovement(added, kg)) || null
}

// Hvad træningen gav pr. dag i snit i en periode — inkl. dagene uden træning.
//
// Bruges kun til det, PLANEN er lagt på: det målte forbrug rummer den træning,
// der blev lavet, mens det blev målt, og den trækkes fra, så planen står på
// forbruget UDEN træning (se planBasis i stores/data.js).
//
// weightOf(dato) er, hvor meget dagen talte med i det målte forbrug
// (burnDayWeight i lib/burn.js), så træningen gøres op på samme måde som
// forbruget. Uden den tæller alle dage ens.
//
// Regnes altid på satserne — også på dage med et tal fra uret. Ellers ville
// planen flytte sig, hvis man senere skrev urets kcal på en gammel dag.
export function movementPerDay(movement, from, to, kg, weightOf = () => 1) {
  if (!from || !to || !(kg > 0) || from > to) return 0
  let total = 0
  let weights = 0
  let date = from
  for (let i = 0; i < 2000 && date <= to; i++) {
    const w = weightOf(date)
    if (w > 0) {
      weights += w
      const entry = movement?.[date]
      if (entry) total += w * kcalForMovement({ ...entry, kcal: null }, kg)
    }
    date = addDays(date, 1)
  }
  return weights > 0 ? total / weights : 0
}

// Hvad en træning på et bestemt antal minutter giver med den almindelige sats
export function oneSessionKcal(kg, minutes = SESSION_MINUTES) {
  return kg > 0 ? (Math.round(Number(minutes)) || SESSION_MINUTES) * PER_MIN_PER_KG * kg : 0
}
