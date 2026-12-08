<script setup>
import { computed } from 'vue'
import { useDataStore } from '../stores/data'
import { useCollapse } from '../lib/useCollapse'

// Hygge-kontoen som sit eget kort på forsiden. Det er den, man kigger på hver
// dag — resten af planen hører til på Plan-fanen.
// Intet er lagt ind på forhånd: kontoen viser kun det, der faktisk er sket.
// Under målet og træning giver plus, over målet giver minus.
//
// Hyggedage TÆLLER MED i tallet. Men det, de har kostet, står på sin egen
// linje og i sin egen boks, sammen med hvad kontoen ville stå i uden dem.
// Så kan man se, at et minus kommer fra en fødselsdag og ikke fra hverdagen,
// og at det kun er et par dage.
const data = useDataStore()
const box = useCollapse('bank')

const balance = computed(() => data.planBalance)
const fmtKcal = (n) => Math.abs(n).toLocaleString('da-DK')
const signed = (n) => `${n >= 0 ? '+' : '−'}${fmtKcal(n)}`
// "1 dage" er forkert dansk — ental når tallet er præcis 1
function sayDays(n) {
  const v = Math.abs(n)
  const text = v.toLocaleString('da-DK', { maximumFractionDigits: 1 })
  return `${text} ${v === 1 ? 'dag' : 'dage'}`
}

// Står kontoen i minus KUN på grund af hyggedagene? Så er det ikke en advarsel,
// og tallet får hygge-farven i stedet for den gule
const treatOnly = computed(() => balance.value.total < 0 && balance.value.everyday >= 0)
const tone = computed(() => (balance.value.total >= 0 ? 'good-text' : treatOnly.value ? 'hygge-text' : 'over-text'))
const unit = computed(() =>
  balance.value.total >= 0 ? 'vundet' : treatOnly.value ? 'brugt på hyggedage' : 'brugt forud',
)

// De nyeste hyggedage først. Listen holdes kort, så kortet ikke vokser hele året.
const SHOWN = 6
const treats = computed(() => [...(balance.value?.treats || [])].reverse())
const shownTreats = computed(() => treats.value.slice(0, SHOWN))
const olderTreats = computed(() => Math.max(0, treats.value.length - SHOWN))
// "24. dec." — kort dato til de små mærker
function shortDay(dateStr) {
  return new Date(`${dateStr}T12:00:00`).toLocaleDateString('da-DK', { day: 'numeric', month: 'short' })
}
</script>

<template>
  <section v-if="balance" class="card bank" :class="{ collapsed: !box.open }">
    <p class="eyebrow card-head" v-bind="box.head">
      hygge-konto
      <span v-if="!box.open" class="card-head-note" :class="tone">{{ signed(balance.total) }} kcal</span>
    </p>

    <p class="plan-bank-top">
      <span class="plan-bank-num" :class="tone">{{ signed(balance.total) }}</span>
      <span class="plan-bank-unit">kcal {{ unit }}</span>
    </p>

    <p v-if="!balance.loggedDays" class="plan-sub">
      Begynder i morgen. Spiser du under dit mål, lægger forskellen sig her. Det samme gør alt, hvad
      du træner. Spiser du over, trækkes det fra.
    </p>
    <p v-else-if="balance.daysWon > 0" class="plan-sub">
      Det er <strong>{{ sayDays(balance.daysWon) }}</strong> hurtigere mod målet, end planen regnede med.
    </p>
    <p v-else-if="balance.daysWon < 0" class="plan-sub">
      Det svarer til <strong>{{ sayDays(balance.daysWon) }}</strong> længere til målet.
    </p>
    <p v-else class="plan-sub">Du ligger præcis på planen.</p>

    <p class="plan-bank-split">
      <span>mad {{ signed(balance.food) }} kcal</span>
      <span>træning {{ signed(balance.move) }} kcal</span>
      <span v-if="balance.treat < 0">hyggedage {{ signed(balance.treat) }} kcal</span>
    </p>
    <p v-if="balance.loggedDays" class="plan-bank-split">
      <span>{{ balance.loggedDays }} af {{ balance.days }} dage logget</span>
      <span>{{ balance.movedDays }} dage med træning</span>
    </p>

    <div v-if="treats.length" class="bank-treats">
      <p class="bank-treats-head">
        🎉 {{ treats.length }} {{ treats.length === 1 ? 'hyggedag' : 'hyggedage' }}<template v-if="balance.treat < 0">,
        talt med i kontoen</template>
      </p>
      <ul class="bank-treat-list">
        <li v-for="t in shownTreats" :key="t.date" class="bank-treat">
          {{ shortDay(t.date) }} ·
          {{ t.over === null ? 'ikke logget' : `${fmtKcal(t.over)} over` }}
        </li>
        <li v-if="olderTreats" class="bank-treat">+ {{ olderTreats }} tidligere</li>
      </ul>
      <p v-if="balance.treat < 0" class="bank-treats-sum">
        Tilsammen {{ fmtKcal(balance.treat) }} kcal over målet<template v-if="balance.treatDays">, det
        er ca. <strong>{{ sayDays(balance.treatDays) }}</strong></template>.
        Uden hyggedagene står kontoen i <strong>{{ signed(balance.everyday) }} kcal</strong>.
      </p>
    </div>

    <!-- Hele kontoen er de tre regler her. Der er ikke andet i tallet. -->
    <ul class="bank-rules">
      <li>Spiser du under dit mål på {{ fmtKcal(data.dailyGoal) }} kcal, går forskellen ind på kontoen.</li>
      <li>Spiser du over, tages det fra kontoen.</li>
      <li>Træner du, går det, træningen brugte, ind på kontoen.</li>
    </ul>
    <p class="plan-sub">En dag gøres op, når den er slut. Intet er lagt ind på forhånd.</p>
  </section>
</template>
