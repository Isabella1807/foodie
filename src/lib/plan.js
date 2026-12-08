// Din plan mod målvægten, regnet dag for dag.
//
// Hvorfor ikke bare "X kg om ugen gange antal uger": fordi en lettere krop
// bruger mindre energi. Hver gang du taber et kilo, falder dit daglige forbrug
// med omkring 13 kcal. Spiser du det samme hele vejen, bliver underskuddet
// altså mindre og mindre af sig selv. En lige linje ville love noget, kroppen
// ikke kan holde, og så ville appen sige "du er bagud" hver eneste uge.
//
// PLANEN HANDLER KUN OM MADEN, OG DEN REGNER KUN MED DET, MAN KAN SE.
// Kurven er ét regnestykke: forbruget uden træning minus dagsmålet. Intet andet
// er lagt ind på forhånd.
//
// - Træning er ikke regnet ind. Al træning er ekstra, bringer én foran kurven og
//   lægger sig på hygge-kontoen. Før regnede kurven med et fast antal træninger
//   om ugen, og så blev hver uge med færre til noget, man manglede.
// - Hyggedage er heller ikke regnet ind. Før lå der en hyggedag på 2500 kcal
//   hver 14. dag i kurven, "betalt på forhånd" med et dagligt tillæg, man ikke
//   kunne se nogen steder. Nu ses en dag over målet der, hvor den sker: som et
//   minus på hygge-kontoen den dag. En dag, der er MARKERET som hyggedag,
//   tæller med på samme måde, men står på sin egen linje på kortet med prisen
//   i dage (se planBalance i stores/data.js). Kurven selv ved intet om hyggedage.
import { KCAL_PER_KG, MIN_GOAL, goalForRate } from './burn'
import { addDays } from './dates'

// Dagen, hvor planen blev lavet om til kun at handle om maden (samme dag blev
// hyggedagen taget ud af kurven — se øverst).
//
// En plan, der er startet FØR den dag, BEHOLDER sin startdag og sin startvægt.
// Ens historie skal ikke nulstilles, fordi reglerne skifter: hygge-kontoen og
// "foran/bagud" tæller stadig fra den dag, man begyndte. Det eneste, der sker,
// er at linjen tegnes om én gang, på forbruget som det var målt DENNE dag, og
// står fast derefter (se planStartBurn i stores/data.js). Det gamle forbrug var
// målt på de første ugers logning og regnet med træning lagt oveni.
//
// Et første forsøg skjulte i stedet den gamle plan og bad om en helt ny start.
// Det nulstillede kontoen og smed månederne før væk, og det var der ingen grund til.
export const FOOD_ONLY_FROM = '2026-12-08'

// Hvor meget det daglige forbrug falder pr. kilo, man taber
export const BURN_PER_KG = 13

const MAX_DAYS = 2200 // godt 6 år — derefter giver det ikke mening at tegne videre

// Én dag i planen ved en bestemt vægt: forbruget ved den vægt, dagsmålet og
// underskuddet imellem dem. Både kurven og "hvad er en dag værd lige nu" bruger
// denne, så de aldrig regner forskelligt.
export function planDay({ burn, kg, rate = 0, fixedGoal = 0, floor = MIN_GOAL }) {
  const burnNow = burn.kcal - BURN_PER_KG * (burn.kg - kg)
  const fixed = Math.round(Number(fixedGoal)) || 0
  const goal = fixed > 0 ? Math.max(floor, fixed) : goalForRate(burnNow, rate, floor).goal
  return { burnNow, goal, deficit: burnNow - goal }
}

// Simulér vejen fra startvægt til målvægt.
// start: { on, kg }. burn: { kcal, kg } — forbruget UDEN træning og vægten, det
// gjaldt ved.
// Giver { ready, days: [{ date, kg }], arriveOn, stuckKg }
// stuckKg er sat, hvis planen går i stå, før målet er nået — altså hvis
// underskuddet når nul først.
// Enten `rate` (kg om ugen, så dagsmålet følger forbrændingen) eller
// `fixedGoal` (samme antal kcal hver dag). Med et fast tal bliver underskuddet
// mindre, efterhånden som man bliver lettere: forbrændingen falder, og målet
// står stille.
export function planCurve({ start, targetKg, rate, burn, floor = MIN_GOAL, fixedGoal = null }) {
  const fixed = Math.round(Number(fixedGoal)) || 0
  if (!start?.on || !(start.kg > 0) || !(targetKg > 0) || !(burn?.kcal > 0)) {
    return { ready: false, days: [] }
  }
  if (!(rate > 0) && !(fixed > 0)) return { ready: false, days: [] }
  if (start.kg <= targetKg) return { ready: true, days: [{ date: start.on, kg: start.kg }], arriveOn: start.on }

  const days = [{ date: start.on, kg: round1(start.kg) }]
  let kg = start.kg
  let date = start.on

  for (let i = 0; i < MAX_DAYS; i++) {
    const { deficit } = planDay({ burn, kg, rate, fixedGoal: fixed, floor })
    if (deficit <= 0) return { ready: true, days, stuckKg: round1(kg) }

    kg -= deficit / KCAL_PER_KG
    date = addDays(date, 1)
    days.push({ date, kg: round1(kg) })
    if (kg <= targetKg) return { ready: true, days, arriveOn: date }
  }
  return { ready: true, days, stuckKg: round1(kg) }
}

// Hvornår du når målvægten, hvis du fortsætter præcis som de sidste måneder.
//
// Bygger KUN på dit målte tempo (kg om ugen, se lib/burn.js), som allerede
// rummer det, du faktisk spiser — hyggedage med — og den bevægelse, du faktisk
// laver. Det eneste, der lægges til, er at det går lidt langsommere, jo lettere
// du bliver: underskuddet falder med BURN_PER_KG for hvert kilo.
// Giver { on } med datoen, eller { stuckKg }, hvis tempoet ikke rækker helt ned.
export function paceArrival({ on, kg, targetKg, kgPerWeek }) {
  if (!on || !(kg > targetKg) || !(kgPerWeek > 0)) return null
  const start = (kgPerWeek * KCAL_PER_KG) / 7 // dagens underskud i kcal
  let w = kg
  for (let i = 1; i <= MAX_DAYS; i++) {
    const deficit = start - BURN_PER_KG * (kg - w)
    if (deficit <= 0) return { stuckKg: round1(w) }
    w -= deficit / KCAL_PER_KG
    if (w <= targetKg) return { on: addDays(on, i) }
  }
  return { stuckKg: round1(w) }
}

// Hvad planen siger, du bør veje på en bestemt dag. Dage FØR planen blev sat
// giver null — der var ingen plan at holde sig til endnu. Efter dens slutning
// gælder den sidste værdi.
export function expectedKgOn(curve, date) {
  if (!curve?.ready || !curve.days.length) return null
  const first = curve.days[0]
  const last = curve.days[curve.days.length - 1]
  if (date < first.date) return null
  if (date === first.date) return first.kg
  if (date >= last.date) return last.kg
  const i = Math.round((Date.parse(date) - Date.parse(first.date)) / 86400000)
  return curve.days[i]?.kg ?? last.kg
}

// Er du foran eller bagud? diff er negativ, når du vejer MINDRE end planen
// siger, altså når du er foran.
export function planStatus(curve, date, actualKg) {
  const expected = expectedKgOn(curve, date)
  if (expected == null || !(actualKg > 0)) return null
  const diff = round1(actualKg - expected)
  return { expected, actual: round1(actualKg), diff, ahead: diff <= 0 }
}

// Det laveste dagsmål appen vil gå til — gentaget her, så kortet kan forklare,
// hvorfor de sidste kilo går langsommere
export { MIN_GOAL }

function round1(n) {
  return Math.round(n * 10) / 10
}
