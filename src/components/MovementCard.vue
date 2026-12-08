<script setup>
import { ref, computed } from 'vue'
import { useDataStore } from '../stores/data'
import { useCollapse } from '../lib/useCollapse'
import { localToday } from '../lib/dates'
import { MOVE_MINUTES, MOVE_KINDS, kindText, isKnownKind, weekDates } from '../lib/movement'

// Dagens bevægelse: tryk på minutterne — eller skriv dem selv — og evt. hvad
// det var, så er dagen sat. Der er intet ugemål: træning er ikke et krav i
// planen, så kortet viser bare, hvad der er lavet. Prikkerne viser, hvilke dage
// der var noget. Bevægelsen ændrer ikke dagens kalorie-mål, men lægger sig på
// hygge-kontoen — se lib/movement.js og lib/activityKcal.js.
// date: hvilken dag der sættes kryds for (i dag, eller en åben dag i kalenderen)
const props = defineProps({
  date: { type: String, default: null },
  when: { type: String, default: 'i dag' }, // ordet i teksten: "i dag" / "den dag"
})

const data = useDataStore()
const box = useCollapse('movement')
// Trykker man på en af ugens prikker, viser kortet DEN dag i stedet, så man kan
// se og rette, hvad man lavede. null = den dag kortet ellers hører til.
const picked = ref(null)
const date = computed(() => picked.value || props.date || localToday())

// Ordet midt i sætningen: "i dag", "den dag" — eller ugedagen, når man har
// trykket sig frem til en anden dag
const WEEKDAYS = ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag']
const whenText = computed(() => {
  if (!picked.value) return props.when
  if (picked.value === localToday()) return 'i dag'
  const i = (new Date(picked.value + 'T00:00:00').getDay() + 6) % 7
  return WEEKDAYS[i]
})

function pick(d) {
  if (d > localToday()) return // fremtiden kan man ikke logge
  picked.value = picked.value === d ? null : d
  editing.value = false
  adding.value = false
  kind.value = null
  other.value = ''
  minutes.value = ''
  km.value = ''
  kcal.value = ''
}
const entry = computed(() => data.movement[date.value] || null)

const moveWeek = computed(() => data.moveWeekOf(date.value))

const kind = ref(null) // valgt slags (knap), inden minutterne sættes
const other = ref('') // fri tekst, når slags er "Andet" (fx svømning)
const minutes = ref('') // selvskrevne minutter
const km = ref('') // km på en gåtur (valgfrit)
const kcal = ref('') // urets aktive kcal for træningen (valgfrit)
const editing = ref(false)
const adding = ref(false) // en tur mere samme dag: minutterne lægges til

// Det der gemmes som slags: teksten fra "Andet", hvis der er skrevet noget,
// ellers den valgte knap
const chosenKind = computed(() => {
  if (kind.value === 'andet' && other.value.trim()) return other.value.trim().toLowerCase()
  return kind.value
})

// Km gemmes kun på en gåtur — andre slags regnes altid på minutter
const chosenKm = computed(() => {
  if (chosenKind.value !== 'gang') return null
  const n = Number(String(km.value).replace(',', '.'))
  return n > 0 ? n : null
})

// Urets kcal: står der et tal, bruger hygge-kontoen det i stedet for at gætte
// ud fra minutterne (se lib/activityKcal.js)
const chosenKcal = computed(() => {
  const n = Math.round(Number(String(kcal.value).replace(',', '.')))
  return n > 0 ? n : null
})

const customMinutes = computed(() => {
  const n = Math.round(Number(minutes.value))
  return n > 0 ? n : 0
})

const weekdays = ['Ma', 'Ti', 'On', 'To', 'Fr', 'Lø', 'Sø']
const today = localToday()
const week = computed(() =>
  weekDates(date.value).map((d, i) => {
    const e = data.movement[d] || null
    const m = e ? Number(e.minutes) || 0 : 0
    return { date: d, label: weekdays[i], minutes: m, done: m > 0, isDay: d === date.value, future: d > today }
  }),
)
// Tekst om ugen: hvad der er lavet. Der er intet mål at mangle noget i.
const weekNote = computed(() => {
  const w = moveWeek.value
  return w.minutes ? `${w.minutes} min denne uge` : 'ingen bevægelse endnu denne uge'
})

function set(m) {
  const n = Math.round(Number(m))
  if (!n || n <= 0) return
  if (adding.value) data.addMovement(date.value, n, chosenKind.value, chosenKm.value, chosenKcal.value)
  else data.setMovement(date.value, n, chosenKind.value ?? entry.value?.kind ?? null, chosenKm.value, chosenKcal.value)
  kind.value = null
  other.value = ''
  minutes.value = ''
  km.value = ''
  kcal.value = ''
  editing.value = false
  adding.value = false
}

// En tur mere samme dag: samme felter, men minutterne lægges oveni
function startAdd() {
  kind.value = null
  other.value = ''
  minutes.value = ''
  km.value = ''
  kcal.value = ''
  adding.value = true
  editing.value = true
}

function setCustom() {
  set(minutes.value)
}

function clear() {
  data.setMovement(date.value, null)
  editing.value = false
}

// Ret dagen: en selvskrevet slags lander i "Andet"-feltet igen
function startEdit() {
  const k = entry.value?.kind ?? null
  if (k && !isKnownKind(k)) {
    kind.value = 'andet'
    other.value = k
  } else {
    kind.value = k
    other.value = ''
  }
  minutes.value = entry.value?.minutes ?? ''
  km.value = entry.value?.km ? Number(entry.value.km).toLocaleString('da-DK') : ''
  kcal.value = entry.value?.kcal ?? ''
  adding.value = false
  editing.value = true
}
</script>

<template>
  <section class="card movement" :class="{ collapsed: !box.open }">
    <div class="movement-head card-head" v-bind="box.head">
      <p class="eyebrow">bevægelse</p>
      <span class="movement-week-note">{{ weekNote }}</span>
    </div>
    <!-- Står altid fremme, også når dagen er sat og formularen er væk -->
    <p class="movement-goal">Træning er ikke et krav. Alt, hvad du laver, er ekstra.</p>

    <div class="movement-week" role="img" :aria-label="`${moveWeek.minutes} minutter denne uge`">
      <button
        v-for="d in week"
        :key="d.date"
        type="button"
        class="movement-day"
        :class="{ done: d.done, current: d.isDay, future: d.future }"
        :disabled="d.future"
        :aria-label="`${d.label}: ${d.minutes ? d.minutes + ' minutter' : 'ingen bevægelse'}`"
        @click="pick(d.date)"
      >
        <i class="movement-dot"></i>
        <small>{{ d.label }}</small>
      </button>
    </div>

    <p v-if="picked && picked !== localToday()" class="movement-picked">
      Du ser på {{ whenText }}.
      <button type="button" class="link" @click="picked = null">tilbage til i dag</button>
    </p>

    <p v-else-if="picked === localToday() ? false : !entry && picked" class="movement-picked">
      Ingen bevægelse noteret {{ whenText }}.
      <button type="button" class="link" @click="picked = null">tilbage til i dag</button>
    </p>

    <template v-if="entry && !editing">
      <p class="movement-status good-text">
        {{ entry.minutes }} min{{ entry.kind ? ` ${kindText(entry.kind)}` : '' }}{{ entry.km ? `, ${Number(entry.km).toLocaleString('da-DK')} km` : '' }}{{ entry.kcal ? `, ${entry.kcal} kcal` : '' }} {{ whenText }} ✓
      </p>
      <div class="movement-actions">
        <button type="button" class="link" @click="startAdd">en tur mere</button>
        <button type="button" class="link" @click="startEdit">ret</button>
        <button type="button" class="link" @click="clear">fjern</button>
      </div>
    </template>

    <template v-else>
      <div class="unit-choice-options">
        <button
          v-for="k in MOVE_KINDS"
          :key="k.value"
          type="button"
          class="chip"
          :class="{ selected: kind === k.value }"
          @click="kind = kind === k.value ? null : k.value"
        >
          {{ k.label }}
        </button>
      </div>
      <input
        v-if="kind === 'andet'"
        v-model="other"
        type="text"
        class="movement-other"
        placeholder="hvad lavede du? fx svømning"
        aria-label="Hvad lavede du"
      />
      <input
        v-if="kind === 'gang'"
        v-model="km"
        type="text"
        inputmode="decimal"
        class="movement-other"
        placeholder="km (valgfrit), fx 5,5"
        aria-label="Antal km"
      />
      <input
        v-model="kcal"
        type="text"
        inputmode="numeric"
        class="movement-other"
        :placeholder="adding ? 'urets aktive kcal for den nye tur (valgfrit)' : 'urets aktive kcal (valgfrit), fx 250'"
        aria-label="Urets aktive kcal"
      />
      <div class="movement-minutes">
        <span class="count-hint">{{ adding ? 'Hvor længe varede turen mere?' : `Hvor længe ${whenText}?` }}</span>
        <div class="unit-choice-options">
          <button v-for="m in MOVE_MINUTES" :key="m" type="button" class="chip movement-chip" @click="set(m)">{{ m }} min</button>
        </div>
        <form class="movement-custom" @submit.prevent="setCustom">
          <input
            v-model="minutes"
            type="number"
            min="1"
            inputmode="numeric"
            placeholder="eller skriv antal minutter"
            aria-label="Antal minutter"
          />
          <button class="btn-primary" :disabled="!customMinutes">Gem</button>
        </form>
      </div>
      <p v-if="adding && entry" class="weight-note">
        Der står {{ entry.minutes }} minutter i forvejen. De nye lægges oveni, så det bliver til
        {{ entry.minutes + (customMinutes || 0) }} minutter i alt.
      </p>
      <button v-if="editing" type="button" class="link" @click="editing = false; adding = false">annullér</button>
      <p v-else class="weight-note">
        Alle minutter tæller, også en kort tur<template v-if="data.plan">, og det hele lægger sig på hygge-kontoen.
          Appen kan ikke måle, hvad netop din træning kostede, så den regner med et ca.-tal pr. minut.
          Cirkeltræning tæller halvanden gang så meget pr. minut som resten, og en gåtur med km regnes ud fra
          distancen. Skriver du urets aktive kcal, bruges det tal i stedet — men ure viser tit for meget, især
          på gåture.</template><template v-else>.</template>
      </p>
    </template>
  </section>
</template>
