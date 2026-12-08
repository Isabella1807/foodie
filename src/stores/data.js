import { defineStore } from 'pinia'
import { supabase } from '../lib/supabase'
import { load, save, remove } from '../lib/storage'
import { localToday, weekStart, addDays } from '../lib/dates'
import { bodyBurn } from '../lib/activity'
import { estimateBurn, burnDayWeight, goalForRate, trend, MIN_GOAL } from '../lib/burn'
import { planCurve, planDay, planStatus, paceArrival, FOOD_ONLY_FROM } from '../lib/plan'
import { movementPerDay, kcalForMovement, kcalWithOneMore, oneSessionKcal, SESSION_MINUTES } from '../lib/activityKcal'
import { sumMacros, defaultMacroGoals, MACROS, REACH_GOALS } from '../lib/nutrition'
import { balance } from '../lib/balance'
import { encouragements } from '../lib/encourage'
import { leanMass, measurementList, SITE_KEYS } from '../lib/body'

const now = () => new Date().toISOString()

// Dato-tekst (YYYY-MM-DD) til lokal dato, og antal dage fra a til b
const parseDay = (s) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const daysBetween = (a, b) => Math.round((b - a) / 86400000)

// Krops-tal: højde, alder, køn og aktivitet (formlen for forbruget), plus
// og fedtprocent fra et kropstjek med vægten og datoen for tjekket (protein-målet)
const EMPTY_PROFILE = {
  height_cm: null,
  age: null,
  sex: null,
  activity: null,
  body_fat_pct: null,
  body_check_kg: null,
  body_check_on: null,
}

// Kopi uden de valgfrie felter, der er tomme
function withoutEmpty(obj, optional) {
  const copy = { ...obj }
  for (const key of optional) if (copy[key] == null) delete copy[key]
  return copy
}

// Lokal-først: skærmen viser altid cachen; hver ændring lægges i en kø
// (outbox) og sendes til Supabase når der er net. Alle id'er laves på
// telefonen, og der bruges upsert — så gør det ikke noget, hvis samme
// ændring bliver sendt to gange.
export const useDataStore = defineStore('data', {
  state: () => {
    // Ældre cacher mangler weights/goals — derfor fallback pr. felt
    const cache = load('cache', {})
    return {
      foods: cache.foods || [],
      entries: cache.entries || [],
      weights: cache.weights || [],
      // Mål: dagligt kalorie-mål, målvægt og gram protein/kulhydrat/fedt/fibre pr. dag
      // (tomt = appen regner et udgangspunkt ud fra kalorie-målet og kroppen).
      // loss_per_week: sat = appen regner selv dagsmålet ud fra dit målte
      // forbrug, så du taber så mange kg om ugen; kcal_goal er så kun reserven
      goals: { kcal_goal: 1500, goal_kg: null, protein_goal: null, carbs_goal: null, fat_goal: null, fiber_goal: null, loss_per_week: null, plan_start_on: null, plan_start_kg: null, min_kcal: null, plan_minutes: null, plan_days: null, ...(cache.goals || {}) },
      celebrations: cache.celebrations || [], // dage markeret som hygge-/festdag: { id, date }
      // Krops-tal til at anslå tid til målet og ekstra plads på aktive dage.
      // Synces nu, så de samme tal gælder på alle enheder
      profile: { ...EMPTY_PROFILE, ...(cache.profile || {}) },
      // Valgt aktivitet pr. dag, fx { '2026-07-20': 'moderat' } — en mere aktiv
      // dag giver ekstra plads i dagens mål. Synces også
      dayActivity: cache.dayActivity || {},
      // Bevægelse pr. dag, fx { '2026-09-10': { minutes: 30, kind: 'vr' } } — et kryds
      // for dagen, som IKKE ændrer dagens mål. Synces
      movement: cache.movement || {},
      // Mål med målebånd pr. dag, fx { '2026-11-23': { waist_cm: 98, hip_cm: 120,
      // thigh_cm: 70, arm_cm: 35 } } — hvert felt kan være tomt. Synces
      measurements: cache.measurements || {},
      notify: cache.notify || false, // fast notifikation med dagens kalorier (pr. enhed)
      nudgeHiddenOn: cache.nudgeHiddenOn || null, // dagen hun trykkede "ikke i dag" på forslagene (pr. enhed)
      noteHidden: cache.noteHidden || {}, // "tak" på en besked "til dig": nøgle → dagen, så den holder pause et par dage (pr. enhed)
      dismissedStarters: cache.dismissedStarters || [], // slettede varenavne — foreslås ikke igen
      outbox: load('outbox', []),
      flushing: false,
    }
  },

  getters: {
    todayEntries(state) {
      const today = localToday()
      return state.entries
        .filter((e) => e.eaten_on === today)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    },

    todayTotal() {
      return this.todayEntries.reduce((sum, e) => sum + e.kcal, 0)
    },

    // Alt spist siden mandag — bruges til ugens budget (dagligt mål × 7)
    weekTotal(state) {
      const start = weekStart(localToday())
      return state.entries
        .filter((e) => e.eaten_on >= start && e.eaten_on <= localToday())
        .reduce((sum, e) => sum + e.kcal, 0)
    },

    // Datoerne i denne uge, hvor der er logget noget — så ugens over/under
    // kun regnes på de dage, hun faktisk har tastet ind
    weekLoggedDates(state) {
      const start = weekStart(localToday())
      const today = localToday()
      const days = new Set()
      for (const e of state.entries) {
        if (e.eaten_on >= start && e.eaten_on <= today) days.add(e.eaten_on)
      }
      return [...days]
    },

    weekLoggedDays() {
      return this.weekLoggedDates.length
    },

    // Ugens gennemsnit pr. logget dag — det tal, der viser om ugen samlet
    // holder, selv om en enkelt dag har været høj. Kun færdige dage tæller:
    // i dag er ikke slut, og en halv dag trækker snittet ned
    weekAverage(state) {
      const today = localToday()
      const doneDates = this.weekLoggedDates.filter((d) => d < today)
      if (!doneDates.length) return 0
      const doneTotal = state.entries
        .filter((e) => doneDates.includes(e.eaten_on))
        .reduce((sum, e) => sum + e.kcal, 0)
      return Math.round(doneTotal / doneDates.length)
    },

    // Opslag: er en bestemt dato markeret som hyggedag?
    isCelebration(state) {
      return (date) => state.celebrations.some((c) => c.date === date)
    },

    // Vejninger, nyeste først
    weighIns(state) {
      return [...state.weights].sort((a, b) => {
        if (a.measured_on !== b.measured_on) return a.measured_on < b.measured_on ? 1 : -1
        return new Date(b.created_at) - new Date(a.created_at)
      })
    },

    latestWeight() {
      return this.weighIns[0] ?? null
    },

    // Den første vejning er startvægten — den vægttabet regnes fra
    startWeight() {
      return this.weighIns[this.weighIns.length - 1] ?? null
    },

    // Det faste daglige mål — 1500 kcal som standard, indtil hun selv sætter et andet
    fixedGoal(state) {
      return state.goals.kcal_goal ?? 1500
    },

    // Hvor langt NED appen må sætte dagsmålet.
    //
    // Som standard er det dit eget daglige mål. Altså: appen må gerne give dig
    // MERE at spise, når forbrændingen tillader det, men den beder dig aldrig om
    // mindre, end du selv har sat. Falder forbrændingen — fx fordi en træning
    // blev sprunget over — rykker måldatoen i stedet.
    //
    // Det var før omvendt: bunden var 1200, med mindre man selv fandt og satte
    // et tal. Så kunne appen skære i maden, uden at man havde bedt om det, og
    // det er præcis det, den ikke skal.
    minGoal(state) {
      const egen = Math.round(Number(state.goals.min_kcal)) || 0
      if (egen > 0) return Math.max(MIN_GOAL, egen)
      return Math.max(MIN_GOAL, Math.round(Number(state.goals.kcal_goal)) || MIN_GOAL)
    },

    // Dit forbrug, som det så ud på en bestemt dato: kun vejninger til og med
    // den dag tæller med
    burnAsOf(state) {
      return (date) => estimateBurn(state.weights.filter((w) => w.measured_on <= date), state.entries)
    },

    // Ugens forbrug: regnet på vejningerne til og med søndagen før ugen. Bruges
    // KUN til det automatiske dagsmål, så det, man skal spise, står stille hele
    // ugen — også når man vejer sig mandag morgen.
    weekBurn() {
      return (date) => this.burnAsOf(addDays(weekStart(date), -1))
    },

    // Ugens automatiske mål for en dato. Har hun bedt appen regne målet ud
    // (loss_per_week sat), regnes det ud fra ugens forbrug (se weekBurn), så
    // tallet står fast hele ugen og først flytter sig næste mandag.
    // Er forbruget ikke solidt nok endnu (for få vejninger), gælder det faste tal.
    // Giver { auto: false } eller { auto: true, ready, goal, burn, floored, weekStart }
    autoGoalFor(state) {
      return (date) => {
        const rate = state.goals.loss_per_week
        if (!rate) return { auto: false }
        const monday = weekStart(date)
        const burn = this.weekBurn(date)
        if (!burn.ready || !burn.solid) return { auto: true, ready: false, goal: this.fixedGoal, burn, floored: false, weekStart: monday }
        const { goal, floored } = goalForRate(burn.kcal, rate, this.minGoal)
        return { auto: true, ready: true, goal, burn, floored, weekStart: monday }
      }
    },

    // Ugens automatiske mål lige nu (til teksten under "Mine mål")
    autoGoal() {
      return this.autoGoalFor(localToday())
    },

    // Dagligt mål for en bestemt dato: ugens automatiske mål, ellers det faste tal
    goalFor() {
      return (date) => this.autoGoalFor(date).goal ?? this.fixedGoal
    },

    // Dagens mål
    dailyGoal() {
      return this.goalFor(localToday())
    },

    // Den vægt beregningerne bruger: den seneste vejning, ellers startvægten
    bodyWeight() {
      return this.currentWeight ?? this.startWeight?.kg ?? null
    },

    // Dagens budget er dagsmålet. Før kunne en dag sættes til "moderat" eller
    // "meget aktiv" og give ekstra plads, men bevægelse tælles nu i minutter på
    // bevægelses-kortet og lægges med vilje IKKE oveni målet (se lib/movement.js).
    // Gamle valg i dayActivity bliver liggende, men bruges ikke længere.
    dayBudget() {
      return (date) => this.goalFor(date)
    },

    todayBudget() {
      return this.dayBudget(localToday())
    },

    // Ugens samlede budget hen over de dage, der er logget — så en aktiv dag
    // med ekstra plads tæller rigtigt med, når ugen gøres op
    weekBudgetLogged() {
      return this.weekLoggedDates.reduce((sum, d) => sum + this.dayBudget(d), 0)
    },

    // Ugens over/under mod budgettet (+ = over, − = under). null hvis intet logget
    weekOver() {
      return this.weekLoggedDays ? this.weekTotal - this.weekBudgetLogged : null
    },

    // Har hun vejet sig i dag?
    weighedToday() {
      return this.latestWeight?.measured_on === localToday()
    },

    // Dage siden seneste vejning (0 = i dag) — null uden vejninger
    daysSinceWeighIn() {
      const latest = this.latestWeight
      return latest ? daysBetween(parseDay(latest.measured_on), parseDay(localToday())) : null
    },

    // Den vægt der vises og regnes med: den seneste vejning
    currentWeight() {
      const latest = this.latestWeight
      return latest ? Number(latest.kg) : null
    },

    // Ændring siden for en uge siden: den seneste vejning mod den nyeste
    // vejning, der ligger mindst 7 dage tidligere (null, hvis der ikke er en)
    weekChange() {
      const latest = this.latestWeight
      if (!latest) return null
      const end = parseDay(latest.measured_on)
      const previous = this.weighIns.find((w) => daysBetween(parseDay(w.measured_on), end) >= 7)
      return previous ? Math.round((Number(latest.kg) - Number(previous.kg)) * 10) / 10 : null
    },

    // Kg tabt fra startvægten til den seneste vejning
    weightLost() {
      const now = this.currentWeight
      const start = this.startWeight
      return now != null && start ? Math.round((start.kg - now) * 10) / 10 : null
    },

    // Hvor langt mod målvægten, i procent (0 % ved start, 100 % ved målet)
    weightProgress() {
      const now = this.currentWeight
      const start = this.startWeight
      const goal = this.goals.goal_kg
      if (!goal || !start || now == null) return null
      const total = start.kg - goal
      if (total <= 0) return null
      return Math.max(0, Math.min(100, Math.round(((start.kg - now) / total) * 100)))
    },

    // Kg der stadig mangler til målvægten
    weightToGo() {
      const now = this.currentWeight
      const goal = this.goals.goal_kg
      if (!goal || now == null) return null
      return Math.max(0, Math.round((now - goal) * 10) / 10)
    },

    // Dit faktiske daglige forbrug, regnet ud fra de seneste 4 måneders logning
    // og vejninger — se lib/burn.js. Følger med hver dag, men i små skridt.
    measuredBurn(state) {
      return estimateBurn(state.weights, state.entries)
    },

    // DET FORBRUG, PLANEN ER LAGT PÅ. Målt den dag planen startede, og derefter
    // låst.
    //
    // Før blev hele planen tegnet forfra med det NYESTE forbrug, hver gang det
    // ændrede sig. Steg forbruget, påstod planen pludselig, at man burde have
    // tabt meget mere siden start, og så sprang man fra "foran" til "bagud",
    // uden at vægten havde rørt sig. Nu står planen fast, så det eneste, der
    // flytter "foran" og "bagud", er ens egen vægt.
    //
    // Var der ikke tal nok den dag planen startede, bruges den første uge
    // derefter, hvor der var. Giver null, indtil der er.
    //
    // ÉN UNDTAGELSE: en plan, der er startet før planen blev lavet om til kun at
    // handle om maden (FOOD_ONLY_FROM i lib/plan.js), beholder sin startdag og
    // sin startvægt, men låses på forbruget, som det var målt DEN dag, reglerne
    // skiftede. Så bliver ens historie stående: hygge-kontoen og "foran/bagud"
    // tæller stadig fra den dag, man begyndte. Kun linjen er tegnet om, én gang,
    // og står fast derefter. Det gamle tal var målt på de første ugers logning og
    // lå for lavt; på det sagde linjen, at målvægten slet ikke kunne nås.
    planStartBurn(state) {
      const g = state.goals
      if (!g.plan_start_on) return null
      const today = localToday()
      const lock = (on) => {
        const b = this.burnAsOf(on)
        if (!b.ready) return null
        const at = state.weights.find((w) => w.measured_on === b.to)
        return { ...b, on, kg: Number(at?.kg) || Number(g.plan_start_kg) }
      }
      const lockOn = g.plan_start_on < FOOD_ONLY_FROM ? FOOD_ONLY_FROM : g.plan_start_on
      if (lockOn <= today) {
        const first = lock(lockOn)
        if (first) return first
      }
      // Ellers søndagene efter, samme dag som ugens forbrug skifter
      let sunday = addDays(weekStart(addDays(lockOn, 1)), 6)
      for (let i = 0; i < 200 && sunday < today; i++) {
        const found = lock(sunday)
        if (found) return found
        sunday = addDays(sunday, 7)
      }
      return null
    },

    // DET, PLANEN STÅR PÅ: forbruget UDEN træning.
    //
    // Planen handler kun om maden, så træning må ikke være regnet ind i den.
    // Men det målte forbrug rummer den træning, der blev lavet, mens det blev
    // målt. Den trækkes derfor fra: hvad bevægelsen gav pr. dag i samme periode,
    // gjort op med samme vægt på dagene som forbruget selv. Tilbage er det, kroppen
    // bruger på en uge uden træning — og så er AL træning ekstra, uanset hvor
    // meget eller lidt det bliver. Også låst, ligesom planStartBurn.
    //
    // Før var det omvendt: planens egen træning (fx 5 × 45 min) blev lagt OVENI,
    // og så blev hver uge med færre træninger til noget, man manglede.
    planBasis(state) {
      const b = this.planStartBurn
      if (!b) return null
      const training = Math.round(movementPerDay(state.movement, b.from, b.to, b.kg, (date) => burnDayWeight(b, date)))
      return { kcal: b.kcal - training, measured: b.kcal, training, kg: b.kg, on: b.on }
    },

    // Kurven fra planens start til målvægten, regnet på det låste forbrug.
    // Uden argumenter er det planen, som den er sat. Med argumenter er det
    // "hvad nu hvis": et andet dagsmål eller en anden bund.
    // ALT, der sammenligner med planen, går gennem denne ene, så de aldrig
    // regner på hver sit grundlag.
    planCurveFor(state) {
      return ({ floor, intake, rate, burnDelta = 0 } = {}) => {
        const g = state.goals
        if (!g.plan_start_on || !g.plan_start_kg || !g.goal_kg) return null
        const basis = this.planBasis
        if (!basis) return null

        // Enten et fast dagsmål eller kg om ugen — det man er ved at taste
        // vinder over det, der står gemt
        const eat = Math.round(Number(intake)) || 0
        const perWeek = Number(String(rate ?? '').replace(',', '.')) || 0
        const saved = Number(g.loss_per_week) || 0
        const useFixed = eat > 0 ? eat : perWeek > 0 || saved ? 0 : this.fixedGoal
        const useRate = eat > 0 ? 0 : perWeek > 0 ? perWeek : saved
        if (!useFixed && !useRate) return null

        return planCurve({
          start: { on: g.plan_start_on, kg: Number(g.plan_start_kg) },
          targetKg: Number(g.goal_kg),
          rate: useRate,
          fixedGoal: useFixed || null,
          burn: { kcal: basis.kcal + burnDelta, kg: basis.kg },
          floor: Math.max(MIN_GOAL, Math.round(Number(floor)) || this.minGoal),
        })
      }
    },

    // DIN PLAN: kurven, når dagsmålet holdes — uden træning. Det er den, alt
    // andet måles mod.
    plan() {
      const curve = this.planCurveFor()
      return curve?.ready ? curve : null
    },

    // Alt spist pr. dag, regnet én gang — saldoen nedenfor skal ellers løbe
    // entries igennem for hver eneste dag siden planen startede
    totalsByDay(state) {
      const out = {}
      for (const e of state.entries) out[e.eaten_on] = (out[e.eaten_on] || 0) + e.kcal
      return out
    },

    // Hygge-kontoen: hvor mange kalorier du har til gode i forhold til planen.
    //
    // Planen giver dig dit dagsmål hver dag — hverken mere eller mindre — og den
    // regner IKKE med nogen træning. Spiser du under målet, står forskellen her
    // som plus. Spiser du over, står den her som minus, den dag det sker: intet
    // er betalt på forhånd, så alt kan ses (hyggedage med: se nedenfor). Og ALT, hvad du
    // træner, står her — fuldt ud, fra første minut. Et plus kan bruges en anden
    // dag uden at måldatoen skrider. Er tallet negativt, er der brugt af fremtiden.
    //
    // Træning kan altså kun lægge til, aldrig trække fra: en dag uden træning
    // er bare en dag, hvor der ikke kom noget ekstra.
    //
    // Dage uden mad-logning springes over på mad-siden: en dag uden tal er
    // ukendt, ikke en dag uden mad.
    //
    // HYGGEDAGE TÆLLER MED, men på deres egen linje. En dag, der er markeret som
    // hyggedag, og hvor der er spist over målet, trækkes fra kontoen som alle
    // andre dage. Forskellen er kun, hvor tallet står: det lægges i `treat`
    // (og dagen i listen `treats`) i stedet for i `food`, så kortet kan vise
    // "så meget kom fra hyggedagene, og sådan står resten" (`everyday`).
    // Så kan man se, at et minus kommer fra en fødselsdag og ikke fra hverdagen.
    // En markeret dag UNDER målet tæller som alle andre dage (den giver plus).
    // Der er ikke lagt noget antal hyggedage ind på forhånd nogen steder.
    planBalance(state) {
      const g = state.goals
      const kg = this.currentWeight
      if (!this.plan || !g.plan_start_on || !kg) return null
      const today = localToday()
      const totals = this.totalsByDay
      const goalCache = {}
      let food = 0
      let move = 0
      let days = 0
      let loggedDays = 0
      let movedDays = 0
      const marks = new Set(state.celebrations.map((c) => c.date))
      const treats = []
      let treatKcal = 0
      // Hver dag regnes med den vægt, man havde DEN dag, ikke den nyeste. Ellers
      // ville hele kontoen bagud flytte sig en smule, hver gang man vejer sig.
      const asc = [...this.weighIns].reverse()
      let wi = 0
      let dayKg = Number(g.plan_start_kg) || kg
      // Dagsmålet står fast hele ugen, så det slås kun op én gang pr. uge
      for (let d = g.plan_start_on; d < today; d = addDays(d, 1)) {
        if (++days > 1200) break
        while (wi < asc.length && asc[wi].measured_on <= d) dayKg = Number(asc[wi++].kg) || dayKg
        const wk = weekStart(d)
        if (!(wk in goalCache)) goalCache[wk] = this.goalFor(d)
        const goal = goalCache[wk]
        const eaten = totals[d] || 0
        const marked = marks.has(d)
        if (eaten > 0) {
          loggedDays++
          if (marked && eaten > goal) {
            treats.push({ date: d, over: Math.round(eaten - goal) })
            treatKcal += eaten - goal
          } else {
            food += goal - eaten
          }
        } else if (marked) {
          // Markeret, men ikke logget: dagen er ukendt og kan ikke tælles, men
          // den skal kunne ses, så det er tydeligt, at der mangler et tal
          treats.push({ date: d, over: null })
        }
        const moved = kcalForMovement(state.movement[d], dayKg)
        if (moved > 0) movedDays++
        move += moved
      }
      // Alt er talt med i saldoen, hyggedagene også
      const total = Math.round(food + move - treatKcal)
      // Hvad saldoen er værd i TID: hver kalorie i overskud er en kalorie, der
      // ikke skal spares op senere, så måldatoen rykker sig tilsvarende
      const perDay = this.planDeficitPerDay
      const inDays = (kcal) => (perDay > 0 ? Math.round((kcal / perDay) * 10) / 10 : null)
      return {
        total,
        food: Math.round(food), // maden uden det, der lå over målet på hyggedage
        move: Math.round(move),
        treat: -Math.round(treatKcal), // det, der lå over målet på markerede hyggedage
        everyday: Math.round(food + move), // saldoen, som den ville stå uden hyggedagene
        days,
        loggedDays,
        movedDays,
        daysWon: inDays(total),
        treats,
        treatDays: inDays(treatKcal),
      }
    },

    // Det underskud planen regner med pr. dag ved den vægt, du har nu — altså
    // hvor hurtigt saldoen omsættes til dage på måldatoen. Regnet præcis som
    // kurven regner (lib/plan.js planDay), på det låste forbrug.
    planDeficitPerDay(state) {
      const kg = this.currentWeight
      const basis = this.planBasis
      if (!kg || !basis) return 0
      const rate = Number(state.goals.loss_per_week) || 0
      const day = planDay({
        burn: basis,
        kg,
        rate,
        fixedGoal: rate ? 0 : this.fixedGoal,
        floor: this.minGoal,
      })
      return Math.round(day.deficit)
    },

    // Udfaldet, HVIS man vælger andre indstillinger end dem, der er gemt.
    // Bruges til at vise konsekvensen med det samme, mens man taster, i stedet
    // for at man skal gemme og bagefter scrolle op og lede efter datoen.
    // Giver { on, stuckKg }: enten en dato, eller den vægt hvor det går i stå.
    planArrivalFor() {
      return (options = {}) => {
        const curve = this.planCurveFor(options)
        if (!curve?.ready) return null
        return { on: curve.arriveOn ?? null, stuckKg: curve.stuckKg ?? null }
      }
    },

    // Prisliste: hvad hver ting koster eller vinder på måldatoen.
    //
    // Skelnen, der betyder alt: noget sker ÉN gang (en dag over målet), og
    // noget sker HVER dag (man spiser 100 mere fremover). Det sidste er mange
    // gange dyrere, og det er svært at mærke, før man ser det.
    //
    // Træning står her kun som noget, der VINDER tid. Den er ikke et krav i
    // planen, så der er ikke noget, der hedder en sprunget træning.
    planPrices() {
      const kg = this.currentWeight
      const curve = this.plan
      const perDay = this.planDeficitPerDay
      if (!curve?.arriveOn || !kg || !(perDay > 0)) return null

      const one = oneSessionKcal(kg)
      const base = Date.parse(curve.arriveOn)

      // Varige ændringer: kør den samme kurve igen med et andet dagligt
      // regnskab. Før glemte den her et fast dagsmål, og så stod der "når
      // aldrig målet" ud for det hele.
      const shifted = (delta) => {
        const c = this.planCurveFor({ burnDelta: delta })
        if (!c?.arriveOn) return null
        return Math.round((Date.parse(c.arriveOn) - base) / 86400000)
      }

      // Engangs-ting: kalorierne delt med dagens underskud
      const once = (kcal) => Math.round((kcal / perDay) * 10) / 10

      return {
        // Måneden måldatoen falder i — så overskriften kan sige, hvor lang
        // "resten af vejen" faktisk er
        until: curve.arriveOn,
        // Kalorierne er det egentlige. Tiden er bare den ene af to måder at
        // betale dem på — den anden er mindre mad, fordi appen sætter dagsmålet
        // ned, når forbrændingen falder.
        once: [
          { text: `Én træning på ${SESSION_MINUTES} min`, kcal: Math.round(one), days: -once(one), bad: false },
          { text: 'Én dag 500 kcal over målet', kcal: -500, days: once(500), bad: true },
          { text: 'Én dag 1000 kcal over målet', kcal: -1000, days: once(1000), bad: true },
        ],
        daily: [
          { text: '100 kcal mere om dagen', kcal: -700, days: shifted(-100), bad: true },
          { text: '100 kcal mindre om dagen', kcal: 700, days: shifted(100), bad: false },
          { text: `Én træning på ${SESSION_MINUTES} min om ugen`, kcal: Math.round(one), days: shifted(one / 7), bad: false },
          { text: `Tre træninger på ${SESSION_MINUTES} min om ugen`, kcal: Math.round(one * 3), days: shifted((one * 3) / 7), bad: false },
        ],
      }
    },

    // Ugens bevægelse: minutter i alt, og hvor mange dage der var noget.
    // Der er INTET mål at holde det op imod — træning er ikke et krav i planen,
    // så en uge kan ikke "mangle" noget. Alt, hvad der står her, er ekstra og
    // lægger sig på hygge-kontoen (se planBalance).
    // moveWeekOf(dato): ugen omkring en dato (bevægelses-kortet kan vise en
    // anden uge, når en dag er åbnet i kalenderen). moveWeek: denne uge.
    moveWeekOf(state) {
      return (dateStr) => {
        const start = weekStart(dateStr)
        const end = addDays(start, 6)
        let minutes = 0
        let days = 0
        for (const [date, entry] of Object.entries(state.movement)) {
          if (date < start || date > end) continue
          const m = Math.round(Number(entry?.minutes)) || 0
          minutes += m
          if (m > 0) days++
        }
        return { minutes, days }
      }
    },

    moveWeek() {
      return this.moveWeekOf(localToday())
    },

    // Det næste skridt på vejen: næste hele 5 kg under din vægt (eller målvægten,
    // hvis den er nærmere), og hvornår planen når derned herfra.
    //
    // Hvorfor ikke datoen for selve målvægten: jo lettere man bliver, jo mindre
    // forbrænder man, så de sidste kilo går langsommere og langsommere. Det gør
    // den dato så følsom, at 50 kcal om dagen flytter den flere år — og så
    // præcist kan intet forbrug måles. Det næste skridt flytter sig højst et par
    // uger for de samme 50 kcal.
    //
    // Regnes fra der, hvor DU er, ikke hvor planen er: er du foran, kommer
    // skridtet tidligere. Tiden fra én vægt til en anden afhænger kun af vægten,
    // så det er planens egne dage fra din vægt ned til skridtet.
    planNextStep(state) {
      const curve = this.plan
      const latest = this.latestWeight
      const goal = Number(state.goals.goal_kg)
      if (!curve || !latest || !(goal > 0)) return null
      const kg = Number(latest.kg)
      if (kg <= goal) return null
      // Skridtet regnes fra din LAVESTE vejning siden planen startede. Har du
      // først været under 90, står der 85 — også selvom vægten dagen efter
      // viser 90,4 igen. Ellers ville skridtet skifte frem og tilbage med
      // vægtens daglige udsving.
      const since = curve.days[0].date
      const lowest = Math.min(kg, ...this.weighIns.filter((w) => w.measured_on >= since).map((w) => Number(w.kg)))
      const mark = Math.max(goal, Math.ceil(lowest / 5) * 5 - 5)
      const from = curve.days.findIndex((d) => d.kg <= kg)
      const to = curve.days.findIndex((d) => d.kg <= mark)
      if (to < 0) return { kg: mark, on: null }
      return { kg: mark, on: addDays(latest.measured_on, to - Math.max(0, from)) }
    },

    // Hvornår du når målvægten, hvis du fortsætter som de sidste tre måneder —
    // som et SPÆND af år, ikke en måned.
    //
    // Tempoet måles på vejningerne fra de seneste 90 dage. Det rummer det, du
    // faktisk spiser (hyggedage med) og den træning, du faktisk laver. Det måles
    // IKKE fra planens start: så ville datoen forsvinde i fire uger, hver gang
    // der blev lagt en ny plan, selvom vægten og vanerne er de samme som dagen før.
    // De første to uger efter man begyndte at logge er ikke med (se lib/burn.js).
    //
    // Hvorfor et spænd: de sidste kilo går så langsomt, at 0,05 kg om ugen i
    // tempoet i dag flytter datoen for målvægten et år. Spændet er tempoet plus
    // og minus to gange dets usikkerhed. Den usikkerhed bliver mindre, jo flere
    // vejninger der er, så spændet snævrer ind af sig selv.
    // Giver null, indtil der er 4 ugers vejninger — før er tempoet for tilfældigt.
    goalRange(state) {
      const goal = Number(state.goals.goal_kg)
      const latest = this.latestWeight
      if (!latest || !(goal > 0) || Number(latest.kg) <= goal) return null
      const back = addDays(latest.measured_on, -90)
      const burn = this.measuredBurn
      const from = burn.ready && burn.from > back ? burn.from : back
      const since = [...this.weighIns].reverse().filter((w) => w.measured_on >= from)
      const t = since.length >= 6 ? trend(since) : null
      if (!t || t.days < 28 || !(t.kgPerWeek > 0)) return null
      const at = (kgPerWeek) =>
        kgPerWeek > 0
          ? paceArrival({ on: latest.measured_on, kg: Number(latest.kg), targetKg: goal, kgPerWeek })?.on ?? null
          : null
      const early = at(t.kgPerWeek + 2 * t.se)
      if (!early) return null
      return { early, late: at(t.kgPerWeek - 2 * t.se), kgPerWeek: t.kgPerWeek, se: t.se }
    },

    // Foran eller bagud i forhold til planen. Sammenlignes på den dag, du sidst
    // vejede dig: ellers ville planen gå videre ned hver dag, mens din vægt står
    // stille indtil næste vejning, og så ville du glide "bagud" uden grund.
    planToday() {
      const curve = this.plan
      const latest = this.latestWeight
      if (!curve || !latest) return null
      const start = curve.days[0].date
      const on = latest.measured_on < start ? start : latest.measured_on
      const status = planStatus(curve, on, Number(latest.kg))
      return status ? { ...status, on } : null
    },

    // Det grundlag fiber-målet regnes ud fra: køn, og forbruget anslået ud fra
    // køn, vægt, højde og alder (null, når krops-tallene ikke er udfyldt)
    fiberBasis(state) {
      const kg = this.currentWeight
      return { ...state.profile, kg, kcalNeed: bodyBurn({ ...state.profile, kg }) }
    },

    // Vægten uden fedt, ud fra fedtprocenten og vægten ved kropstjekket.
    // Mangler vægten fra tjekket, bruges vejningen tættest på — og ellers den
    // nuværende vægt. null uden en fedtprocent.
    leanMass(state) {
      const p = state.profile
      if (!p.body_fat_pct) return null
      return leanMass(p.body_fat_pct, p.body_check_kg || this.bodyWeight)
    },

    // Dagens mål for protein, kulhydrat, fedt og fibre i gram: hendes egne tal,
    // ellers et udgangspunkt. Protein ud fra vægten uden fedt, når der er et
    // kropstjek (ellers 25 % af kalorierne), fedt 30 %, kulhydrat resten, og
    // fibre ud fra køn og kroppens forbrug
    macroGoals(state) {
      const defaults = defaultMacroGoals(this.dailyGoal, { ...this.fiberBasis, leanKg: this.leanMass })
      const out = {}
      for (const k of MACROS) out[k] = state.goals[`${k}_goal`] ?? defaults[k]
      return out
    },

    // Protein, kulhydrat og fedt for en dag — og hvor mange af dagens
    // måltider der overhovedet havde tal for det
    macrosFor(state) {
      return (date) => sumMacros(state.entries.filter((e) => e.eaten_on === date))
    },

    todayMacros() {
      return this.macrosFor(localToday())
    },

    // Protein og fibre samlet over en periode (fra og med from, til og med to):
    // fået mod det, hun skulle have haft på de dage, der er logget — se lib/balance.js
    balanceBetween(state) {
      return (from, to) => balance(state.entries.filter((e) => e.eaten_on >= from && e.eaten_on <= to), this.macroGoals)
    },

    // Gram protein/fibre hun er bagud over de sidste 7 dage (ikke i dag) — så
    // forslaget kan blive stående dagen efter en dag, hvor det haltede
    carryBehind() {
      const today = localToday()
      const b = this.balanceBetween(addDays(today, -7), addDays(today, -1))
      const out = {}
      for (const k of REACH_GOALS) out[k] = Math.max(0, b[k].behind)
      return out
    },

    // Små sande beskeder "til dig" ud fra hendes egne tal, mest relevante
    // først — se lib/encourage.js. Beskeder hun har sagt "tak" til, holder pause
    notes(state) {
      const today = localToday()
      return encouragements({
        today,
        weighIns: [...this.weighIns].reverse(),
        entries: state.entries,
        dayBudget: this.dayBudget,
        goal: this.dailyGoal,
        burn: this.measuredBurn,
        movement: state.movement,
        weekBalance: this.balanceBetween(weekStart(today), today),
        lost: this.weightLost,
        measurements: this.measureList,
        hidden: state.noteHidden,
      })
    },

    // Målingerne med målebånd, ældste først
    measureList(state) {
      return measurementList(state.measurements)
    },

    // Den ene besked, der vises lige nu (null = ingen)
    currentNote() {
      return this.notes[0] ?? null
    },

    // Til hurtig logning: senest brugte øverst
    recentFoods(state) {
      return [...state.foods].sort((a, b) => {
        if (a.last_used_at && b.last_used_at) return a.last_used_at < b.last_used_at ? 1 : -1
        if (a.last_used_at) return -1
        if (b.last_used_at) return 1
        return a.name.localeCompare(b.name, 'da')
      })
    },

    // Til madlisten: alfabetisk
    foodsByName(state) {
      return [...state.foods].sort((a, b) => a.name.localeCompare(b.name, 'da'))
    },
  },

  actions: {
    persist() {
      save('cache', {
        foods: this.foods,
        entries: this.entries,
        weights: this.weights,
        goals: this.goals,
        celebrations: this.celebrations,
        profile: this.profile,
        dayActivity: this.dayActivity,
        movement: this.movement,
        measurements: this.measurements,
        notify: this.notify,
        nudgeHiddenOn: this.nudgeHiddenOn,
        noteHidden: this.noteHidden,
        dismissedStarters: this.dismissedStarters,
      })
    },

    queue(type, payload) {
      this.outbox.push({ opId: crypto.randomUUID(), type, payload, queuedAt: now() })
      save('outbox', this.outbox)
      this.flush()
    },

    // Tomme valgfrie felter udelades af payload, så en database uden de
    // nyeste kolonner ikke afviser almindelige varer og måltider
    foodPayload(food) {
      return withoutEmpty(food, ['per_unit', 'piece_size', 'protein', 'carbs', 'fat', 'fiber', 'barcode', 'ingredients'])
    },

    entryPayload(entry) {
      return withoutEmpty(entry, ['protein', 'carbs', 'fat', 'fiber'])
    },

    // protein/carbs/fat/fiber: gram på samme grundlag som kcal. barcode: så en
    // skannet vare genkendes næste gang. ingredients: sat når varen er en ret
    // bygget af flere varer ({ items, total_weight, portions })
    addFood({ name, kcal, per_unit = null, piece_size = null, protein = null, carbs = null, fat = null, fiber = null, barcode = null, ingredients = null }) {
      const food = {
        id: crypto.randomUUID(),
        name,
        kcal,
        per_unit,
        piece_size,
        protein,
        carbs,
        fat,
        fiber,
        barcode,
        ingredients,
        last_used_at: null,
        created_at: now(),
      }
      this.foods.push(food)
      this.persist()
      this.queue('upsert_food', this.foodPayload(food))
      return food
    },

    updateFood(id, { name, kcal, per_unit = null, piece_size = null, protein = null, carbs = null, fat = null, fiber = null, barcode = null, ingredients = null }) {
      const food = this.foods.find((f) => f.id === id)
      if (!food) return
      food.name = name
      food.kcal = kcal
      food.per_unit = per_unit
      food.piece_size = piece_size
      food.protein = protein
      food.carbs = carbs
      food.fat = fat
      food.fiber = fiber
      food.barcode = barcode
      food.ingredients = ingredients
      this.persist()
      this.queue('upsert_food', this.foodPayload(food))
    },

    deleteFood(id) {
      // Husk navnet, så en slettet standard-vare ikke foreslås igen
      const food = this.foods.find((f) => f.id === id)
      if (food) {
        const name = food.name.toLowerCase()
        if (!this.dismissedStarters.includes(name)) this.dismissedStarters.push(name)
      }
      this.foods = this.foods.filter((f) => f.id !== id)
      this.persist()
      this.queue('delete_food', { id })
    },

    // eaten_on kan gives, hvis man taster et glemt måltid ind på en tidligere
    // dag; ellers lander det på dagens lokale kalenderdag
    // protein/carbs/fat/fiber: de gram der faktisk blev spist (regnet ud af mængden)
    logEntry({ name, kcal, protein = null, carbs = null, fat = null, fiber = null, foodId = null, eaten_on = localToday() }) {
      const entry = {
        id: crypto.randomUUID(),
        food_name: name,
        kcal,
        protein,
        carbs,
        fat,
        fiber,
        eaten_on, // lokal kalenderdag — kl. 00:30 tæller stadig som "i nat"
        created_at: now(),
      }
      this.entries.push(entry)
      const food = foodId ? this.foods.find((f) => f.id === foodId) : null
      if (food) food.last_used_at = entry.created_at
      this.persist()
      this.queue('upsert_entry', this.entryPayload(entry))
      if (food) this.queue('upsert_food', this.foodPayload(food))
    },

    // Skjul forslagene (protein/fibre halter bagefter) for resten af dagen
    // "Tak" på en besked "til dig": den holder pause et par dage, så den næste kommer frem
    hideNote(key) {
      this.noteHidden = { ...this.noteHidden, [key]: localToday() }
      this.persist()
    },

    hideNudgeToday() {
      this.nudgeHiddenOn = localToday()
      this.persist()
    },

    deleteEntry(id) {
      this.entries = this.entries.filter((e) => e.id !== id)
      this.persist()
      this.queue('delete_entry', { id })
    },

    // Én vejning pr. dag — vejer hun sig igen samme dag, rettes dagens tal.
    // date kan gives, hvis man vil taste en tidligere vejning ind.
    logWeight(kg, date = localToday()) {
      let weight = this.weights.find((w) => w.measured_on === date)
      if (weight) {
        weight.kg = kg
      } else {
        weight = { id: crypto.randomUUID(), kg, measured_on: date, created_at: now() }
        this.weights.push(weight)
      }
      this.persist()
      this.queue('upsert_weight', { ...weight })
    },

    // Fjern en vejning helt, fx hvis den er taget på en anden vægt end den
    // normale. Et forkert tal er værre end intet tal: det trækker i både
    // ugeforskellen og i det målte forbrug.
    removeWeight(date) {
      const weight = this.weights.find((w) => w.measured_on === date)
      if (!weight) return
      this.weights = this.weights.filter((w) => w.measured_on !== date)
      this.persist()
      this.queue('delete_weight', { id: weight.id, date })
    },

    setGoals(changes) {
      this.goals = { ...this.goals, ...changes }
      this.persist()
      // Alle felter sendes — også tomme, så et slettet protein-mål også
      // nulstilles på serveren (kræver at databasen har de nye kolonner)
      this.queue('upsert_goals', { ...this.goals })
    },

    // Krops-tal — gemmes lokalt og sendes op, så de matcher på alle enheder
    setProfile(changes) {
      this.profile = { ...this.profile, ...changes }
      this.persist()
      this.queue('upsert_profile', { ...this.profile })
    },

    // Sæt (eller ryd) aktiviteten for en enkelt dag. Svarer valget til dit
    // generelle niveau, fjernes markeringen igen — så følger dagen bare det
    // generelle niveau uden ekstra plads.
    setDayActivity(date, level) {
      const next = { ...this.dayActivity }
      const had = date in next
      if (!level || level === this.profile.activity) {
        delete next[date]
        this.dayActivity = next
        this.persist()
        if (had) this.queue('delete_day_activity', { date })
      } else {
        next[date] = level
        this.dayActivity = next
        this.persist()
        this.queue('upsert_day_activity', { date, level })
      }
    },

    // Læg minutter TIL dagens bevægelse i stedet for at erstatte dem. To gange
    // 30 minutter er også en time, og man logger den anden tur senere på dagen.
    // Er slagsen en anden end den, der står, gemmes begge, fx "vr og gåtur".
    addMovement(date, minutes, kind = null, km = null, kcal = null) {
      const n = Math.round(Number(minutes))
      if (!(n > 0)) return
      const had = this.movement[date]
      if (!had) return this.setMovement(date, n, kind, km, kcal)
      const total = (Math.round(Number(had.minutes)) || 0) + n
      const kmTotal = (Number(had.km) || 0) + (Number(km) || 0)
      // Slagsene samles uden gentagelser: to gåture samme dag er stadig "gang"
      const parts = String(had.kind || '')
        .split(' og ')
        .map((k) => k.trim())
        .filter(Boolean)
      const next = String(kind || '').trim()
      if (next && !parts.includes(next)) parts.push(next)
      // Urets kcal lægges også sammen. Har kun den ene tur et tal fra uret,
      // regnes den anden med appens skøn, så dagen stadig har begge ture med.
      const kcalTotal = kcalWithOneMore(had, { minutes: n, kind, km, kcal }, this.bodyWeight)
      this.setMovement(date, total, parts.join(' og ') || null, kmTotal, kcalTotal)
    },

    // Sæt (eller ryd, med minutes = null) dagens bevægelse: minutter, evt. slags,
    // evt. km og evt. urets kcal for træningen
    setMovement(date, minutes, kind = null, km = null, kcal = null) {
      const next = { ...this.movement }
      const had = date in next
      const hadKcal = Number(next[date]?.kcal) > 0
      const n = Math.round(Number(minutes))
      if (!n || n <= 0) {
        delete next[date]
        this.movement = next
        this.persist()
        if (had) this.queue('delete_movement', { date })
      } else {
        const k = Number(km) > 0 ? Number(km) : null
        const w = Math.round(Number(kcal)) > 0 ? Math.round(Number(kcal)) : null
        next[date] = { minutes: n, kind: kind || null, km: k, kcal: w }
        this.movement = next
        this.persist()
        // kcal sendes kun med, når der er et tal — eller når et tal skal væk
        // igen. Så bliver en helt almindelig dag stadig gemt, også hvis
        // kcal-kolonnen ikke er lagt ind i databasen endnu (se sql/schema.sql).
        const payload = { date, minutes: n, kind: kind || null, km: k }
        if (w || hadKcal) payload.kcal = w
        this.queue('upsert_movement', payload)
      }
    },

    // Gem (eller ret) dagens mål med målebånd. values: { waist_cm, hip_cm,
    // thigh_cm, arm_cm } — et tomt felt er bare ikke målt. Er ALLE tomme,
    // fjernes målingen. Én måling pr. dag, ligesom vejningerne.
    saveMeasurement(date, values) {
      const row = {}
      for (const k of SITE_KEYS) row[k] = values[k] ?? null
      if (SITE_KEYS.every((k) => row[k] == null)) return this.removeMeasurement(date)
      this.measurements = { ...this.measurements, [date]: row }
      this.persist()
      this.queue('upsert_measurement', { measured_on: date, ...row })
    },

    removeMeasurement(date) {
      if (!(date in this.measurements)) return
      const next = { ...this.measurements }
      delete next[date]
      this.measurements = next
      this.persist()
      this.queue('delete_measurement', { date })
    },

    // Fast notifikation med dagens kalorier — til/fra pr. enhed (kun lokalt)
    setNotify(on) {
      this.notify = on
      this.persist()
    },

    // Slå hyggedag til/fra for en dato — over-farven på den dag dæmpes så en
    // planlagt festdag ikke ser ud som en fejl
    toggleCelebration(date) {
      const existing = this.celebrations.find((c) => c.date === date)
      if (existing) {
        this.celebrations = this.celebrations.filter((c) => c.date !== date)
        this.persist()
        this.queue('delete_celebration', { id: existing.id })
      } else {
        const celebration = { id: crypto.randomUUID(), date }
        this.celebrations.push(celebration)
        this.persist()
        this.queue('upsert_celebration', { ...celebration })
      }
    },

    reset() {
      this.foods = []
      this.entries = []
      this.weights = []
      this.goals = { kcal_goal: 1500, goal_kg: null, protein_goal: null, carbs_goal: null, fat_goal: null, fiber_goal: null, loss_per_week: null, plan_start_on: null, plan_start_kg: null, min_kcal: null, plan_minutes: null, plan_days: null }
      this.celebrations = []
      this.profile = { ...EMPTY_PROFILE }
      this.dayActivity = {}
      this.movement = {}
      this.measurements = {}
      this.notify = false
      this.nudgeHiddenOn = null
      this.noteHidden = {}
      this.dismissedStarters = []
      this.outbox = []
      remove('cache')
      remove('outbox')
    },

    // Send køen, én ændring ad gangen, ældste først
    async flush() {
      if (this.flushing) return
      this.flushing = true
      try {
        const { data: { session } } = await supabase.auth.getSession()
        if (!session) return

        while (this.outbox.length) {
          const op = this.outbox[0]
          let result
          try {
            result = await this.send(op)
          } catch {
            return // ingen net — køen venter til næste forsøg
          }
          if (result.error) {
            const { error, status } = result
            if (status === 401 || error.code === 'PGRST301') return // session udløbet — vent på nyt login
            if (!error.code) return // intet svar fra serveren — sandsynligvis netværk
            // Serveren har aktivt afvist ændringen — den bliver aldrig god,
            // så den droppes for ikke at blokere resten af køen
            console.warn('foodie: server afviste en ændring, springer den over', op, error)
          }
          this.outbox.shift()
          save('outbox', this.outbox)
        }

        await this.refresh()
      } finally {
        this.flushing = false
      }
    },

    send(op) {
      switch (op.type) {
        case 'upsert_food':
          return supabase.from('foods').upsert(op.payload)
        case 'delete_food':
          return supabase.from('foods').delete().eq('id', op.payload.id)
        case 'upsert_entry':
          return supabase.from('entries').upsert(op.payload)
        case 'delete_entry':
          return supabase.from('entries').delete().eq('id', op.payload.id)
        case 'upsert_weight':
          return supabase.from('weights').upsert(op.payload)
        case 'delete_weight':
          // Slet på dato, ikke på id — en vejning tastet på to enheder kan
          // have fået hvert sit id, og der må kun være én pr. dag
          return supabase.from('weights').delete().eq('measured_on', op.payload.date)
        case 'upsert_goals':
          // Én række pr. bruger — databasen sætter selv user_id ud fra login
          return supabase.from('goals').upsert(op.payload, { onConflict: 'user_id' })
        case 'upsert_celebration':
          return supabase.from('celebrations').upsert(op.payload)
        case 'delete_celebration':
          return supabase.from('celebrations').delete().eq('id', op.payload.id)
        case 'upsert_profile':
          // Én række pr. bruger — databasen sætter selv user_id ud fra login
          return supabase.from('profiles').upsert(op.payload, { onConflict: 'user_id' })
        case 'upsert_day_activity':
          // Én række pr. dag — databasen sætter selv user_id ud fra login
          return supabase.from('day_activity').upsert(op.payload, { onConflict: 'user_id,date' })
        case 'delete_day_activity':
          return supabase.from('day_activity').delete().eq('date', op.payload.date)
        case 'upsert_movement':
          // Én række pr. dag — databasen sætter selv user_id ud fra login
          return supabase.from('movement').upsert(op.payload, { onConflict: 'user_id,date' })
        case 'delete_movement':
          return supabase.from('movement').delete().eq('date', op.payload.date)
        case 'upsert_measurement':
          // Én række pr. dag — databasen sætter selv user_id ud fra login
          return supabase.from('body_measurements').upsert(op.payload, { onConflict: 'user_id,measured_on' })
        case 'delete_measurement':
          return supabase.from('body_measurements').delete().eq('measured_on', op.payload.date)
        default:
          return { error: { code: 'unknown_op' } }
      }
    },

    // Hent alt fra serveren og erstat cachen — men KUN når køen er tom,
    // ellers ville usendte ændringer forsvinde fra skærmen
    async refresh() {
      if (this.outbox.length) return
      try {
        const [foods, entries, weights, goals, celebrations, profiles, dayActivity, movement, measurements] = await Promise.all([
          supabase.from('foods').select('*'),
          supabase.from('entries').select('*'),
          supabase.from('weights').select('*'),
          supabase.from('goals').select('*'),
          supabase.from('celebrations').select('*'),
          supabase.from('profiles').select('*'),
          supabase.from('day_activity').select('*'),
          supabase.from('movement').select('*'),
          supabase.from('body_measurements').select('*'),
        ])
        if (foods.error || entries.error) return
        this.foods = foods.data
        this.entries = entries.data
        // De nye tabeller kan mangle i en ældre database — så beholdes de lokale tal
        if (!weights.error) this.weights = weights.data
        if (!celebrations.error) this.celebrations = celebrations.data
        if (!goals.error && goals.data.length) {
          const g = goals.data[0]
          this.goals = {
            kcal_goal: g.kcal_goal,
            goal_kg: g.goal_kg,
            protein_goal: g.protein_goal ?? null,
            carbs_goal: g.carbs_goal ?? null,
            fat_goal: g.fat_goal ?? null,
            fiber_goal: g.fiber_goal ?? null,
            loss_per_week: g.loss_per_week ?? null,
            plan_start_on: g.plan_start_on ?? null,
            plan_start_kg: g.plan_start_kg ?? null,
            min_kcal: g.min_kcal ?? null,
            plan_minutes: g.plan_minutes ?? null,
            plan_days: g.plan_days ?? null,
          }
        }
        // Krops-tal: behold et lokalt tal, hvor serveren ikke har nogen — så et
        // tal tastet her ikke forsvinder, før det er nået at blive sendt op
        if (!profiles.error && profiles.data.length) {
          const p = profiles.data[0]
          const next = { ...EMPTY_PROFILE }
          for (const k of Object.keys(EMPTY_PROFILE)) next[k] = p[k] ?? this.profile[k] ?? null
          this.profile = next
        }
        // Dag-aktivitet: læg serverens dage oveni de lokale (serveren vinder pr. dag)
        if (!dayActivity.error) {
          const serverDays = Object.fromEntries(dayActivity.data.map((d) => [d.date, d.level]))
          this.dayActivity = { ...this.dayActivity, ...serverDays }
        }
        // Bevægelse: samme princip — serverens dage lægges oveni de lokale
        if (!movement.error) {
          const serverDays = Object.fromEntries(movement.data.map((m) => [m.date, { minutes: m.minutes, kind: m.kind ?? null, km: m.km ?? null, kcal: m.kcal ?? null }]))
          this.movement = { ...this.movement, ...serverDays }
        }
        // Målebånd: serverens tal erstatter de lokale. Det er sikkert, for
        // refresh kører kun, når køen er tom — og så kan en måling, der er
        // slettet på en anden telefon, også forsvinde her
        if (!measurements.error) {
          const num = (v) => (v == null ? null : Number(v))
          this.measurements = Object.fromEntries(
            measurements.data.map((m) => [m.measured_on, Object.fromEntries(SITE_KEYS.map((k) => [k, num(m[k])]))]),
          )
        }
        this.persist()
      } catch {
        /* offline — cachen gælder stadig */
      }
    },
  },
})
