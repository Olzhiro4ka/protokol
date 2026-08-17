/**
 * Русский стеммер по алгоритму Snowball.
 *
 * Нужен поиску: запрос «министерство» обязан находить «министерства»
 * и «министерству», запрос «Малыгина» – «Малыгиной». Никаких словарей и
 * никаких обращений наружу, только правила отсечения окончаний.
 *
 * Термины алгоритма:
 *   RV – часть слова после первой гласной;
 *   R1 – часть после первой согласной, идущей за гласной;
 *   R2 – то же самое внутри R1.
 * Все окончания ищутся в RV, кроме словообразовательных – те в R2.
 */

const VOWELS = 'аеиоуыэюя'

function isVowel(letter: string): boolean {
  return VOWELS.includes(letter)
}

/** Группы окончаний. Внутри группы выигрывает самое длинное совпадение. */
const PERFECTIVE_GERUND_1 = ['вшись', 'вши', 'в']
const PERFECTIVE_GERUND_2 = ['ившись', 'ывшись', 'ивши', 'ывши', 'ив', 'ыв']

const ADJECTIVE = [
  'ими',
  'ыми',
  'его',
  'ого',
  'ему',
  'ому',
  'ее',
  'ие',
  'ые',
  'ое',
  'ей',
  'ий',
  'ый',
  'ой',
  'ем',
  'им',
  'ым',
  'ом',
  'их',
  'ых',
  'ую',
  'юю',
  'ая',
  'яя',
  'ою',
  'ею'
]

const PARTICIPLE_1 = ['ющ', 'ем', 'нн', 'вш', 'щ']
const PARTICIPLE_2 = ['ующ', 'ивш', 'ывш']

const REFLEXIVE = ['ся', 'сь']

const VERB_1 = [
  'ешь',
  'нно',
  'ете',
  'йте',
  'ла',
  'на',
  'ли',
  'ем',
  'ло',
  'но',
  'ет',
  'ют',
  'ны',
  'ть',
  'й',
  'л',
  'н'
]
const VERB_2 = [
  'ейте',
  'уйте',
  'ила',
  'ыла',
  'ена',
  'ите',
  'или',
  'ыли',
  'ило',
  'ыло',
  'ено',
  'ует',
  'уют',
  'ены',
  'ить',
  'ыть',
  'ишь',
  'ей',
  'уй',
  'ил',
  'ыл',
  'им',
  'ым',
  'ен',
  'ят',
  'ит',
  'ыт',
  'ую',
  'ю'
]

const NOUN = [
  'иями',
  'ями',
  'ами',
  'иях',
  'ией',
  'иям',
  'ием',
  'ях',
  'ев',
  'ов',
  'ие',
  'ье',
  'еи',
  'ии',
  'ей',
  'ой',
  'ий',
  'ям',
  'ем',
  'ам',
  'ом',
  'ах',
  'ию',
  'ью',
  'ия',
  'ья',
  'а',
  'е',
  'и',
  'й',
  'о',
  'у',
  'ы',
  'ь',
  'ю',
  'я'
]

const SUPERLATIVE = ['ейше', 'ейш']
const DERIVATIONAL = ['ость', 'ост']

/** Ищет самое длинное окончание группы в хвосте слова, начиная с позиции from. */
function findEnding(word: string, from: number, endings: string[]): string | null {
  let best: string | null = null
  for (const ending of endings) {
    if (word.length - ending.length < from) continue
    if (!word.endsWith(ending)) continue
    if (best === null || ending.length > best.length) best = ending
  }
  return best
}

/**
 * Окончания групп 1 обязаны стоять после «а» или «я»: это часть алгоритма,
 * различающая «читав» и «пугав».
 */
function findEndingAfterAYa(word: string, from: number, endings: string[]): string | null {
  const found = findEnding(word, from, endings)
  if (found === null) return null
  const before = word[word.length - found.length - 1]
  if (before !== 'а' && before !== 'я') return null
  return found
}

function cut(word: string, ending: string): string {
  return word.slice(0, word.length - ending.length)
}

interface Regions {
  rv: number
  r2: number
}

function regions(word: string): Regions {
  let rv = word.length
  for (let i = 0; i < word.length; i++) {
    if (isVowel(word[i]!)) {
      rv = i + 1
      break
    }
  }

  // R1 – после первой согласной, которая идёт за гласной.
  let r1 = word.length
  for (let i = 1; i < word.length; i++) {
    if (!isVowel(word[i]!) && isVowel(word[i - 1]!)) {
      r1 = i + 1
      break
    }
  }

  let r2 = word.length
  for (let i = r1 + 1; i < word.length; i++) {
    if (!isVowel(word[i]!) && isVowel(word[i - 1]!)) {
      r2 = i + 1
      break
    }
  }

  return { rv, r2 }
}

/** Шаг 1: деепричастие, возвратность, прилагательное, глагол или существительное. */
function step1(word: string, rv: number): string {
  const gerund1 = findEndingAfterAYa(word, rv, PERFECTIVE_GERUND_1)
  if (gerund1) return cut(word, gerund1)

  const gerund2 = findEnding(word, rv, PERFECTIVE_GERUND_2)
  if (gerund2) return cut(word, gerund2)

  let current = word
  const reflexive = findEnding(current, rv, REFLEXIVE)
  if (reflexive) current = cut(current, reflexive)

  const participle1 = findEndingAfterAYa(current, rv, PARTICIPLE_1)
  const participle2 = findEnding(current, rv, PARTICIPLE_2)
  const adjective = findEnding(current, rv, ADJECTIVE)

  if (adjective) {
    const stem = cut(current, adjective)
    // Причастие может стоять перед окончанием прилагательного: «читающего».
    const inner1 = findEndingAfterAYa(stem, rv, PARTICIPLE_1)
    if (inner1) return cut(stem, inner1)
    const inner2 = findEnding(stem, rv, PARTICIPLE_2)
    if (inner2) return cut(stem, inner2)
    return stem
  }

  if (participle2) return cut(current, participle2)
  if (participle1) return cut(current, participle1)

  const verb1 = findEndingAfterAYa(current, rv, VERB_1)
  if (verb1) return cut(current, verb1)

  const verb2 = findEnding(current, rv, VERB_2)
  if (verb2) return cut(current, verb2)

  const noun = findEnding(current, rv, NOUN)
  if (noun) return cut(current, noun)

  return current
}

/**
 * Приводит слово к основе. Не-русские слова и цифры возвращаются как есть:
 * номер протокола «2/01-23н» искажать нельзя.
 */
export function stem(input: string): string {
  const lower = input.toLowerCase().replace(/ё/g, 'е')
  if (!/^[а-я]+$/.test(lower)) return lower
  if (lower.length < 3) return lower

  const { rv, r2 } = regions(lower)

  let word = step1(lower, rv)

  // Шаг 2: убрать «и».
  if (word.length > rv && word.endsWith('и')) word = word.slice(0, -1)

  // Шаг 3: словообразовательное окончание, но только в R2.
  const derivational = findEnding(word, r2, DERIVATIONAL)
  if (derivational) word = cut(word, derivational)

  // Шаг 4: нн → н, превосходная степень, мягкий знак.
  if (word.endsWith('нн')) {
    word = word.slice(0, -1)
  } else {
    const superlative = findEnding(word, rv, SUPERLATIVE)
    if (superlative) {
      word = cut(word, superlative)
      if (word.endsWith('нн')) word = word.slice(0, -1)
    }
  }
  if (word.endsWith('ь')) word = word.slice(0, -1)

  return word
}

/** Разбивает текст на слова так же, как это делает токенизатор FTS5. */
export function tokenize(text: string): string[] {
  const matches = text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .match(/[a-zа-я0-9]+/g)
  return matches ?? []
}

/** Строка основ для столбца stem поисковой таблицы. */
export function stemText(text: string): string {
  return tokenize(text)
    .map((token) => stem(token))
    .join(' ')
}
