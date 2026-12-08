<script setup>
import { computed } from 'vue'
import { useDataStore } from '../stores/data'
import { useCollapse } from '../lib/useCollapse'
import { localToday, formatDayLabel, formatFullDate } from '../lib/dates'

// Planen mod målvægten, samlet ét sted: hvad du skal gøre i dag, og om du
// ligger foran eller bagud. Kurven bag tallene ligger i lib/plan.js.
// Planen handler kun om maden. Træning er aldrig et krav — den er ekstra, og
// hver træning bringer én foran.
const data = useDataStore()
const box = useCollapse('plan')
const why = useCollapse('planwhy', false)
const today = localToday()

const plan = computed(() => data.plan)
const status = computed(() => data.planToday)

const fmtKg = (n) => n.toLocaleString('da-DK', { maximumFractionDigits: 1 })
const MONTHS = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december']

// Måldatoen som "juni 2028" — dag og dato ville love en præcision, der ikke er der
function asMonth(d) {
  if (!d) return null
  const [y, m] = d.split('-')
  return `${MONTHS[Number(m) - 1]} ${y}`
}
// Det næste skridt på 5 kg — se planNextStep i stores/data.js
const step = computed(() => data.planNextStep)

// Hvornår målvægten nås i dit tempo de sidste tre måneder, som et spænd af år —
// se goalRange i stores/data.js. Spændet snævrer ind, jo flere vejninger der er.
const range = computed(() => data.goalRange)
const rangeText = computed(() => {
  const r = range.value
  if (!r) return null
  const a = r.early.slice(0, 4)
  const b = r.late?.slice(0, 4)
  if (!b) return `tidligst i ${a}`
  return a === b ? `i ${a}` : `et sted mellem ${a} og ${b}`
})
const fmt2 = (n) => n.toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Det låste grundlag: forbruget den dag planen startede, uden den træning, der
// var med i målingen
const basis = computed(() => data.planBasis)
const fmt = (n) => Math.round(n).toLocaleString('da-DK')
const startLabel = computed(() => (data.goals.plan_start_on ? formatFullDate(data.goals.plan_start_on).replace(/^\S+ d\. /, '') : ''))

// Ugens bevægelse i minutter — se moveWeek i stores/data.js. Der er intet mål.
const week = computed(() => data.moveWeek)

// Dagens ting, der kan krydses af
const ateToday = computed(() => data.todayTotal)
const goalToday = computed(() => data.dailyGoal)
const withinGoal = computed(() => ateToday.value > 0 && ateToday.value <= goalToday.value)
const weighedRecently = computed(() => data.daysSinceWeighIn != null && data.daysSinceWeighIn <= 1)

function startPlan() {
  const kg = data.currentWeight
  if (!kg) return
  data.setGoals({ plan_start_on: today, plan_start_kg: kg })
}

// Planen står fast. Vil man have den lagt om på de nyeste tal, er det et valg,
// man selv træffer — det sker aldrig af sig selv.
function restartPlan() {
  const ok = confirm(
    'Lav en ny plan fra i dag?\n\nDen starter fra din seneste vejning og bygger på dit forbrug, som det er målt nu. ' +
      'Hygge-kontoen starter forfra på 0.',
  )
  if (ok) startPlan()
}
</script>

<template>
  <section v-if="data.goals.goal_kg" class="card plan" :class="{ collapsed: !box.open }">
    <p class="eyebrow card-head" v-bind="box.head">min plan</p>

    <template v-if="plan && status">
      <p class="plan-line" :class="status.ahead ? 'good-text' : 'over-text'">
        <template v-if="status.diff === 0">Du er præcis på planen 🎯</template>
        <template v-else-if="status.ahead">Du er {{ fmtKg(Math.abs(status.diff)) }} kg foran planen 🎉</template>
        <template v-else>Du er {{ fmtKg(status.diff) }} kg bagud</template>
      </p>
      <p v-if="status.on === today" class="plan-sub">
        Planen siger {{ fmtKg(status.expected) }} kg i dag. Du vejer {{ fmtKg(status.actual) }} kg.
      </p>
      <p v-else class="plan-sub">
        Du vejede {{ fmtKg(status.actual) }} kg {{ formatDayLabel(status.on) }}. Planen sagde {{ fmtKg(status.expected) }} kg den dag.
      </p>
      <p v-if="step?.on" class="plan-sub">
        Dit næste skridt er {{ fmtKg(step.kg) }} kg. Med maden alene når du det omkring
        <strong>{{ asMonth(step.on) }}</strong>, og hver træning rykker det tættere på.
      </p>
      <p v-if="rangeText" class="plan-sub">
        Fortsætter du som de sidste tre måneder, når du {{ fmtKg(Number(data.goals.goal_kg)) }} kg <strong>{{ rangeText }}</strong>.
      </p>

      <ul class="plan-steps">
        <li :class="{ done: withinGoal }">
          <span class="plan-mark">{{ withinGoal ? '✓' : '○' }}</span>
          Spis {{ goalToday }} kcal
          <span class="plan-note">{{ ateToday }} kcal indtil nu</span>
        </li>
        <li :class="{ done: weighedRecently }">
          <span class="plan-mark">{{ weighedRecently ? '✓' : '○' }}</span>
          Vej dig hver anden dag
          <span class="plan-note">{{ weighedRecently ? 'du er ajour' : 'det er et stykke siden' }}</span>
        </li>
        <!-- Træning er ikke et punkt, der kan mangle: uden træning står der et
             plus og ikke en tom cirkel -->
        <li :class="{ done: week.minutes > 0 }">
          <span class="plan-mark">{{ week.minutes > 0 ? '✓' : '+' }}</span>
          Træning er ekstra
          <span class="plan-note">
            <template v-if="week.minutes > 0">{{ week.minutes }} min denne uge</template>
            <template v-else>ikke et krav</template>
          </span>
        </li>
      </ul>


      <button type="button" class="link plan-why" @click="why.toggle()">
        {{ why.open ? 'skjul forklaringen' : 'hvordan virker planen?' }}
      </button>

      <div v-show="why.open" class="plan-explain">
        <p>
          <strong>Planen handler kun om maden.</strong> Linjen viser, hvad dit dagsmål giver, hvis du slet
          ikke træner. Spiser du dit dagsmål, følger du linjen. Træning er ikke et krav: hver gang du træner,
          kommer du foran, og kalorierne lægger sig på hygge-kontoen. En uge uden træning trækker ikke noget fra.
        </p>
        <p>
          <strong>Intet er regnet ind på forhånd.</strong> Linjen er ét regnestykke: dit forbrug uden træning
          minus dit dagsmål. Der ligger ingen hyggedage gemt i den. En dag over målet ses på hygge-kontoen
          som et minus den dag, det sker, og en dag under målet som et plus. En dag, du har markeret som
          hyggedag, tæller også med, men på sin egen linje, så du kan se, hvad den kostede i dage.
        </p>
        <p>
          <strong>Hvad appen ikke ved.</strong> Den kan ikke måle, hvor mange kalorier én træning kostede, så
          den regner med et ca.-tal pr. minut. Cirkeltræning tæller halvanden gang så meget som resten, og
          gåture med km regnes ud fra distancen. Det rigtige tal kommer fra din vægt:
          appen ser, hvad du har spist, og hvad vægten gjorde, og regner baglæns. Det tager et par uger,
          men det er den eneste måling, der er ægte.
        </p>
        <p v-if="basis">
          <strong>Planen står fast.</strong> Den blev lagt den {{ startLabel }} ud fra dit forbrug, som det var
          målt dengang: ca. {{ fmt(basis.measured) }} kcal om dagen<template v-if="basis.training">. Heraf kom
          ca. {{ fmt(basis.training) }} fra den træning, du lavede i den periode, så uden træning er det ca.
          {{ fmt(basis.kcal) }}, og det er det tal, linjen er tegnet på</template>.
          Den bliver ikke tegnet om, når du vejer dig, eller når dit målte forbrug ændrer sig. Så det eneste,
          der flytter "foran" og "bagud", er din egen vægt. Ændrer du dit dagsmål under "Mine mål", regnes
          den om fra samme startdag.
        </p>
        <p v-if="basis">
          <strong>Hygge-kontoen og "foran/bagud" måler to forskellige ting.</strong> Kontoen tæller, hvad du
          har spist og trænet i forhold til planen. "Foran/bagud" er, hvad vægten har gjort. Vægten svinger
          et halvt kilo eller mere fra dag til dag af vand, så de to følges kun ad over flere uger.
        </p>
        <p v-if="range">
          <strong>Hvornår du når {{ fmtKg(Number(data.goals.goal_kg)) }} kg</strong> er regnet ud fra, hvad
          vægten har gjort de sidste tre måneder: ca. {{ fmt2(range.kgPerWeek) }} kg om ugen. Det rummer alt,
          hvad du faktisk har spist, hyggedage med, og al den træning, du faktisk har lavet, med det den reelt
          har forbrændt. Det eneste, der er lagt til, er at det går lidt langsommere, jo lettere du bliver.
          Der står et spænd og ikke en måned, fordi tempoet kun kan måles på ±{{ fmt2(2 * range.se) }} kg
          om ugen, og de sidste kilo er så langsomme, at det flytter datoen et år eller mere.
        </p>
        <p v-if="basis">
          <button type="button" class="link" @click="restartPlan">Lav en ny plan fra i dag</button>
        </p>
      </div>
    </template>

    <!-- En plan fra før reglerne blev lavet om: vis ikke dens tal, bed om en ny -->
    <template v-else-if="data.planOutdated">
      <p class="plan-sub">
        <strong>Planen er lavet om.</strong> Den handler nu kun om maden: spis dit dagsmål, så følger du
        linjen. Træning er ikke længere et krav. Hver gang du træner, kommer du foran, og det lægger sig på
        hygge-kontoen.
      </p>
      <p class="plan-sub">
        Din plan fra {{ startLabel }} er lagt efter de gamle regler, så den skal startes forfra. Den nye
        starter fra din seneste vejning og bygger på dit forbrug, som det er målt nu. "Foran/bagud" og
        hygge-kontoen begynder på 0.
      </p>
      <button type="button" class="btn-primary" :disabled="!data.currentWeight" @click="startPlan">
        Start den nye plan i dag
      </button>
    </template>

    <template v-else-if="!data.goals.plan_start_on">
      <p class="plan-sub">
        Sæt et vægttab pr. uge under "Mine mål", og start planen her. Så regner appen selv ud,
        hvad du skal veje undervejs, og hvornår du når {{ fmtKg(Number(data.goals.goal_kg)) }} kg.
      </p>
      <button type="button" class="btn-primary" :disabled="!data.currentWeight || !data.goals.loss_per_week" @click="startPlan">
        Start planen i dag
      </button>
    </template>

    <p v-else class="plan-sub">
      Planen er sat i gang. Så snart appen har målt dit forbrug over et par ugers vejninger,
      viser den her, om du er foran eller bagud.
    </p>
  </section>
</template>
