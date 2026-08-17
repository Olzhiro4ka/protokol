/**
 * Демонстрационные данные. Загружаются двумя путями: командой npm run seed и
 * кнопкой в мастере первого запуска – данные одни и те же, повторять их в двух
 * местах нельзя.
 *
 * Здесь ничего не импортируется из electron: seed идёт обычным node, а
 * better-sqlite3 собран на Node-API и работает и там, и в Electron.
 *
 * Протокол № 1/ГД от 30.01.2017 воспроизведён дословно по спецификации и
 * служит эталоном для проверки генератора Word. Остальные десять протоколов
 * расставлены по месяцам вокруг сегодняшнего дня, чтобы счётчики просрочки
 * и сроков на этой неделе показывали не нули.
 */
import type { LabelColor, ParticipantRole, TaskStatus } from '../../shared/types'
import { addDays, today } from '../../shared/dates'
import { ctx, saveSettings } from '../db/context'
import { createPerson, initialsName, listPeople } from '../db/repositories/people'
import { createProtocol, setProtocolStatus } from '../db/repositories/protocols'
import { createTask, setTaskStatus } from '../db/repositories/tasks'
import {
  createRule,
  createTag,
  listTags,
  recomputeAll,
  setProtocolTag
} from '../db/repositories/tags'
import {
  ensureOrganization,
  listMeetingTypes,
  saveMeetingType,
  saveTemplate
} from '../db/repositories/dictionaries'
import { reindexAll } from '../db/repositories/search'

/** Сколько всего появилось – показывается в сообщении после загрузки. */
export interface DemoResult {
  protocols: number
  tasks: number
  people: number
}

const ORG = {
  fullName: 'Акционерное общество «Ресурс»',
  shortName: 'АО «Ресурс»',
  city: 'Москва'
}

const PEOPLE = [
  ['Рябовский', 'Пётр', 'Петрович', 'генеральный директор', 'p.ryabovsky@resurs.ru'],
  ['Астахова', 'Вера', 'Сергеевна', 'помощник генерального директора', 'v.astahova@resurs.ru'],
  [
    'Павлюченко',
    'Игорь',
    'Юрьевич',
    'заместитель генерального директора',
    'i.pavlyuchenko@resurs.ru'
  ],
  ['Победин', 'Иван', 'Михайлович', 'директор по производству', 'i.pobedin@resurs.ru'],
  ['Иванов', 'Сергей', 'Владимирович', 'директор по реализации', 's.ivanov@resurs.ru'],
  ['Малыгина', 'Марина', 'Викторовна', 'директор по правовым вопросам', 'm.malygina@resurs.ru'],
  [
    'Землянина',
    'Анна',
    'Владимировна',
    'директор по управлению персоналом',
    'a.zemlyanina@resurs.ru'
  ],
  ['Павлова', 'Елена', 'Анатольевна', 'начальник планового отдела', 'e.pavlova@resurs.ru']
] as const

const MEETING_TYPES = [
  ['Совещание у генерального директора', 'совещания у генерального директора', 'ГД'],
  ['Заседание закупочной комиссии', 'заседания закупочной комиссии', 'ЗК'],
  ['Совещание по охране труда', 'совещания по охране труда', 'ОТ'],
  ['Бюджетная комиссия', 'заседания бюджетной комиссии', 'БК'],
  ['Кадровая комиссия', 'заседания кадровой комиссии', 'КД']
] as const

const TAGS: [string, LabelColor, string][] = [
  ['на контроле у ГД', 1, 'Протоколы, за исполнением которых следит генеральный директор.'],
  ['бюджет', 2, 'Протоколы, где обсуждаются доходы, расходы и корректировки бюджета.'],
  ['кадры', 4, 'Аттестация, обучение, приём и перевод сотрудников.'],
  ['закупки', 5, 'Закупочные процедуры и договоры поставки.'],
  ['требует юридической проверки', 7, 'Вопросы, по которым нужно заключение юриста.']
]

interface SeedParticipant {
  lastName: string
  role: ParticipantRole
  note?: string
}

interface SeedTask {
  itemNumber: string
  assignee: string
  text: string
  dueOffset: number | null
  /** Точная дата вместо смещения – для эталонного протокола. */
  dueDate?: string
  status: TaskStatus
  result?: string
}

/**
 * Выступивший: одна фамилия, если реплика записана в общем тексте блока,
 * или пара «фамилия – реплика», если за человеком записано его собственное
 * выступление.
 */
type SeedSpoke = string | [lastName: string, text: string]

interface SeedAgenda {
  title: string
  /** Докладчиков может быть несколько. */
  speakers: string[]
  listened: string
  spoke: string
  spokePeople: SeedSpoke[]
  decided: string
  tasks: SeedTask[]
}

interface SeedProtocol {
  number: string
  date: string
  typeCode: string
  status: 'draft' | 'signed' | 'archived'
  participants: SeedParticipant[]
  agenda: SeedAgenda[]
  tags: string[]
}

function build(): SeedProtocol[] {
  const now = today()
  /** Дата, отстоящая от сегодняшнего дня на указанное число дней. */
  const day = (offset: number): string => addDays(now, offset)

  const board: SeedParticipant[] = [
    { lastName: 'Рябовский', role: 'chair' },
    { lastName: 'Астахова', role: 'secretary' },
    { lastName: 'Павлюченко', role: 'present' },
    { lastName: 'Победин', role: 'present' },
    { lastName: 'Иванов', role: 'present' },
    { lastName: 'Малыгина', role: 'present' },
    { lastName: 'Землянина', role: 'present' }
  ]

  const reference: SeedProtocol = {
    number: '1/ГД',
    date: '2017-01-30',
    typeCode: 'ГД',
    status: 'signed',
    participants: board,
    tags: ['на контроле у ГД', 'требует юридической проверки'],
    agenda: [
      {
        title:
          'Ознакомление с приказом Министерства имущественных отношений от 09.01.2017 № 2/01-23н',
        speakers: ['Павлюченко'],
        listened:
          'И.Ю. Павлюченко. 16.01.2017 вступил в силу приказ Министерства имущественных отношений от 09.01.2017 № 2/01-23н «О предоставлении в пользование земельных участков».',
        spoke:
          'Выступившие отметили необходимость внесения изменений в имущественную политику АО «Ресурс».',
        spokePeople: ['Победин', 'Малыгина'],
        decided:
          '1. Принять к сведению приказ Министерства имущественных отношений от 09.01.2017 № 2/01-23н «О предоставлении в пользование земельных участков».\n' +
          '2. Малыгиной М.В. сделать запрос в Министерство имущественных отношений для уточнения п. 3.1 приказа до 01.02.2017.',
        tasks: [
          {
            itemNumber: '2',
            assignee: 'Малыгина',
            text: 'Сделать запрос в Министерство имущественных отношений для уточнения п. 3.1 приказа',
            dueOffset: null,
            dueDate: '2017-02-01',
            status: 'done',
            result: 'Запрос направлен 31.01.2017, исх. № 14'
          }
        ]
      }
    ]
  }

  const rest: SeedProtocol[] = [
    {
      number: '2/ГД',
      date: day(-330),
      typeCode: 'ГД',
      status: 'archived',
      participants: board,
      tags: ['бюджет'],
      agenda: [
        {
          title: 'Об итогах исполнения бюджета за прошедший год',
          speakers: ['Павлова'],
          listened:
            'Е.А. Павлова. Бюджет исполнен на 97,4 процента. Отклонение вызвано переносом закупки кабельной продукции на следующий период.',
          spoke: 'Отмечена необходимость уточнить план закупок до утверждения бюджета.',
          spokePeople: ['Иванов'],
          decided:
            '1. Принять к сведению отчёт об исполнении бюджета.\n' +
            '2. Павловой Е.А. подготовить уточнённый план закупок в течение 20 дней.',
          tasks: [
            {
              itemNumber: '2',
              assignee: 'Павлова',
              text: 'Подготовить уточнённый план закупок',
              dueOffset: -310,
              status: 'done',
              result: 'План передан в бюджетную комиссию'
            }
          ]
        }
      ]
    },
    {
      number: '3/ЗК',
      date: day(-300),
      typeCode: 'ЗК',
      status: 'signed',
      participants: [
        { lastName: 'Победин', role: 'chair' },
        { lastName: 'Астахова', role: 'secretary' },
        { lastName: 'Иванов', role: 'present' },
        { lastName: 'Малыгина', role: 'present' },
        { lastName: 'Павлова', role: 'present' }
      ],
      tags: ['закупки'],
      agenda: [
        {
          title: 'О закупке запасных частей для производственного оборудования',
          speakers: ['Победин'],
          listened:
            'И.М. Победин. Поступили три коммерческих предложения. Наименьшая цена у ООО «Техснаб», срок поставки шесть недель.',
          spoke: 'Предложено проверить договор поставки на предмет штрафных санкций.',
          spokePeople: ['Малыгина'],
          decided:
            '1. Признать победителем ООО «Техснаб».\n' +
            '2. Малыгиной М.В. проверить проект договора поставки до конца месяца.\n' +
            '3. Иванову С.В. согласовать график поставки в течение 14 дней.',
          tasks: [
            {
              itemNumber: '2',
              assignee: 'Малыгина',
              text: 'Проверить проект договора поставки',
              dueOffset: -285,
              status: 'done',
              result: 'Замечания переданы, договор подписан'
            },
            {
              itemNumber: '3',
              assignee: 'Иванов',
              text: 'Согласовать график поставки',
              dueOffset: -286,
              status: 'done'
            },
            {
              itemNumber: '3',
              assignee: 'Павлова',
              text: 'Включить закупку запасных частей в план платежей',
              dueOffset: -280,
              status: 'cancelled',
              result: 'Отменено: закупка перенесена на следующий период'
            }
          ]
        }
      ]
    },
    {
      number: '4/ОТ',
      date: day(-260),
      typeCode: 'ОТ',
      status: 'signed',
      participants: [
        { lastName: 'Землянина', role: 'chair' },
        { lastName: 'Астахова', role: 'secretary' },
        { lastName: 'Победин', role: 'present' },
        { lastName: 'Павлюченко', role: 'present' }
      ],
      tags: ['кадры'],
      agenda: [
        {
          title: 'О результатах проверки состояния охраны труда в цехе № 2',
          speakers: ['Землянина'],
          listened:
            'А.В. Землянина. Проверка выявила два нарушения: отсутствие ограждения у станка и просроченный инструктаж у четырёх работников.',
          spoke: 'Отмечено, что ограждение заказано и поступит в течение месяца.',
          spokePeople: ['Победин'],
          decided:
            '1. Победину И.М. установить ограждение у станка в течение 30 дней.\n' +
            '2. Земляниной А.В. провести внеплановый инструктаж до конца месяца.',
          tasks: [
            {
              itemNumber: '1',
              assignee: 'Победин',
              text: 'Установить ограждение у станка в цехе № 2',
              dueOffset: -230,
              status: 'done'
            },
            {
              itemNumber: '2',
              assignee: 'Землянина',
              text: 'Провести внеплановый инструктаж по охране труда',
              dueOffset: -245,
              status: 'done',
              result: 'Инструктаж проведён, журнал заполнен'
            }
          ]
        }
      ]
    },
    {
      number: '5/ГД',
      date: day(-200),
      typeCode: 'ГД',
      status: 'signed',
      participants: board,
      tags: ['на контроле у ГД', 'требует юридической проверки'],
      agenda: [
        {
          title: 'О претензии ООО «Стройсервис» по договору аренды',
          speakers: ['Малыгина', 'Павлюченко'],
          listened:
            'М.В. Малыгина, И.Ю. Павлюченко. Поступила претензия ООО «Стройсервис» в части аренды земельного участка под складом № 3 на сумму 1,8 млн рублей.',
          spoke: '',
          spokePeople: [
            ['Павлюченко', 'Предложено подготовить мотивированный отказ по существу претензии.'],
            [
              'Иванов',
              'Предложено проверить расчёт арендной платы за весь период действия договора.'
            ]
          ],
          decided:
            '1. Малыгиной М.В. подготовить заключение по претензии ООО «Стройсервис» в течение 30 дней.\n' +
            '2. Павловой Е.А. проверить расчёт арендной платы за прошедший период до конца месяца.',
          tasks: [
            {
              itemNumber: '1',
              assignee: 'Малыгина',
              text: 'Подготовить заключение по претензии ООО «Стройсервис»',
              dueOffset: -12,
              status: 'in_progress'
            },
            {
              itemNumber: '2',
              assignee: 'Павлова',
              text: 'Проверить расчёт арендной платы за прошедший период',
              dueOffset: -180,
              status: 'done'
            }
          ]
        },
        {
          title: 'О порядке согласования договоров аренды земельных участков',
          speakers: ['Малыгина'],
          listened:
            'М.В. Малыгина. Действующий порядок не предусматривает обязательного согласования с производственной службой.',
          spoke: 'Предложено дополнить порядок согласованием с директором по производству.',
          spokePeople: ['Победин'],
          decided:
            '1. Малыгиной М.В. подготовить изменения в порядок согласования договоров аренды в течение 40 дней.\n' +
            '2. Победину И.М. представить перечень участков, требующих переоформления, до конца месяца.',
          tasks: [
            {
              itemNumber: '1',
              assignee: 'Малыгина',
              text: 'Подготовить изменения в порядок согласования договоров аренды',
              dueOffset: -160,
              status: 'done',
              result: 'Изменения утверждены приказом № 41'
            },
            {
              itemNumber: '2',
              assignee: 'Победин',
              text: 'Представить перечень участков, требующих переоформления',
              dueOffset: 4,
              status: 'in_progress'
            }
          ]
        }
      ]
    },
    {
      number: '6/КД',
      date: day(-150),
      typeCode: 'КД',
      status: 'signed',
      participants: [
        { lastName: 'Землянина', role: 'chair' },
        { lastName: 'Астахова', role: 'secretary' },
        { lastName: 'Рябовский', role: 'present' },
        { lastName: 'Павлюченко', role: 'present' },
        { lastName: 'Иванов', role: 'absent', note: 'командировка' }
      ],
      tags: ['кадры'],
      agenda: [
        {
          title: 'Об аттестации руководителей структурных подразделений',
          speakers: ['Землянина'],
          listened:
            'А.В. Землянина. Аттестацию прошли одиннадцать руководителей, двое направлены на повторную аттестацию.',
          spoke:
            'Предложено составить программу обучения для направленных на повторную аттестацию.',
          spokePeople: ['Павлюченко'],
          decided:
            '1. Утвердить результаты аттестации.\n' +
            '2. Земляниной А.В. утвердить график обучения по охране труда в течение 45 дней.',
          tasks: [
            {
              itemNumber: '2',
              assignee: 'Землянина',
              text: 'Утвердить график обучения по охране труда',
              dueOffset: 2,
              status: 'in_progress'
            }
          ]
        }
      ]
    },
    {
      number: '7/ЗК',
      date: day(-120),
      typeCode: 'ЗК',
      status: 'signed',
      participants: [
        { lastName: 'Победин', role: 'chair' },
        { lastName: 'Астахова', role: 'secretary' },
        { lastName: 'Иванов', role: 'present' },
        { lastName: 'Малыгина', role: 'present' },
        { lastName: 'Павлова', role: 'present' }
      ],
      tags: ['закупки', 'бюджет'],
      agenda: [
        {
          title: 'О закупке кабельной продукции на III квартал',
          speakers: ['Иванов'],
          listened:
            'С.В. Иванов. Потребность в кабельной продукции составляет 12 километров, предложение поступило от двух поставщиков.',
          spoke:
            'Отмечено, что цена второго поставщика ниже, но срок поставки больше на три недели.',
          spokePeople: ['Победин', 'Павлова'],
          decided:
            '1. Принять к сведению сравнение предложений.\n' +
            '2. Малыгиной М.В. направить проект договора поставки кабельной продукции в течение 10 дней.\n' +
            '3. Павловой Е.А. включить закупку в план на III квартал до конца месяца.',
          tasks: [
            {
              itemNumber: '2',
              assignee: 'Малыгина',
              text: 'Направить проект договора поставки кабельной продукции',
              dueOffset: 5,
              status: 'new'
            },
            {
              itemNumber: '3',
              assignee: 'Павлова',
              text: 'Включить закупку кабельной продукции в план на III квартал',
              dueOffset: -100,
              status: 'done'
            }
          ]
        }
      ]
    },
    {
      number: '8/ГД',
      date: day(-90),
      typeCode: 'ГД',
      status: 'signed',
      participants: board,
      tags: ['на контроле у ГД'],
      agenda: [
        {
          title: 'О вводе в эксплуатацию склада № 3',
          speakers: ['Победин'],
          listened:
            'И.М. Победин. Работы по складу № 3 завершены, документы на земельный участок переданы в Росреестр.',
          spoke: 'Предложено принять склад в эксплуатацию после получения акта готовности.',
          spokePeople: ['Павлюченко'],
          decided:
            '1. Победину И.М. представить акт готовности склада № 3 к приёмке в течение 20 дней.\n' +
            '2. Иванову С.В. подготовить план размещения товарных запасов до конца месяца.',
          tasks: [
            {
              itemNumber: '1',
              assignee: 'Победин',
              text: 'Представить акт готовности склада № 3 к приёмке',
              dueOffset: -9,
              status: 'new'
            },
            {
              itemNumber: '2',
              assignee: 'Иванов',
              text: 'Подготовить план размещения товарных запасов на складе № 3',
              dueOffset: 9,
              status: 'in_progress'
            }
          ]
        },
        {
          title: 'Об исполнении ранее выданных поручений',
          speakers: ['Астахова'],
          listened:
            'В.С. Астахова. Из двенадцати поручений исполнено девять, три находятся в работе с продлённым сроком.',
          spoke: 'Предложено выносить просроченные поручения на каждое совещание.',
          spokePeople: ['Рябовский'],
          decided:
            '1. Принять к сведению справку об исполнении поручений.\n' +
            '2. Астаховой В.С. подготовить сводку просроченных поручений в течение 14 дней.\n' +
            '3. Павлюченко И.Ю. внести изменения в имущественную политику АО «Ресурс» в течение 60 дней.',
          tasks: [
            {
              itemNumber: '2',
              assignee: 'Астахова',
              text: 'Подготовить сводку просроченных поручений',
              dueOffset: -75,
              status: 'done'
            },
            {
              itemNumber: '3',
              assignee: 'Павлюченко',
              text: 'Внести изменения в имущественную политику АО «Ресурс»',
              dueOffset: 7,
              status: 'in_progress'
            }
          ]
        }
      ]
    },
    {
      number: '9/БК',
      date: day(-60),
      typeCode: 'БК',
      status: 'draft',
      participants: [
        { lastName: 'Рябовский', role: 'chair' },
        { lastName: 'Астахова', role: 'secretary' },
        { lastName: 'Павлова', role: 'present' },
        { lastName: 'Иванов', role: 'present' },
        { lastName: 'Малыгина', role: 'invited' }
      ],
      tags: ['бюджет'],
      agenda: [
        {
          title: 'О корректировке бюджета на второе полугодие',
          speakers: ['Павлова'],
          listened:
            'Е.А. Павлова. Расходы на аренду земельных участков во втором полугодии увеличиваются на 4,2 млн рублей.',
          spoke: 'Предложено покрыть рост за счёт резерва и пересмотреть график платежей.',
          spokePeople: ['Иванов'],
          decided:
            '1. Принять к сведению расчёт увеличения расходов.\n' +
            '2. Иванову С.В. подготовить сводку по дебиторской задолженности в течение 30 дней.\n' +
            '3. Павловой Е.А. представить уточнённый график платежей до конца месяца.',
          tasks: [
            {
              itemNumber: '2',
              assignee: 'Иванов',
              text: 'Подготовить сводку по дебиторской задолженности',
              dueOffset: 1,
              status: 'in_progress'
            },
            {
              itemNumber: '3',
              assignee: 'Павлова',
              text: 'Представить уточнённый график платежей',
              dueOffset: -30,
              status: 'cancelled',
              result: 'Отменено: график утверждён на бюджетной комиссии'
            }
          ]
        },
        {
          title: 'О расходах на содержание складского комплекса',
          speakers: ['Победин'],
          listened:
            'И.М. Победин. Расходы на содержание складского комплекса выросли на 11 процентов из-за ввода склада № 3.',
          spoke: 'Предложено пересмотреть нормативы на освещение и отопление.',
          spokePeople: ['Павлова'],
          decided:
            '1. Победину И.М. пересмотреть нормативы расхода электроэнергии в течение 45 дней.\n' +
            '2. Принять к сведению справку о расходах.',
          tasks: [
            {
              itemNumber: '1',
              assignee: 'Победин',
              text: 'Пересмотреть нормативы расхода электроэнергии на складе',
              dueOffset: 12,
              status: 'new'
            }
          ]
        }
      ]
    },
    {
      number: '10/ОТ',
      date: day(-30),
      typeCode: 'ОТ',
      status: 'draft',
      participants: [
        { lastName: 'Землянина', role: 'chair' },
        { lastName: 'Астахова', role: 'secretary' },
        { lastName: 'Победин', role: 'present' },
        { lastName: 'Павлюченко', role: 'present' }
      ],
      tags: ['кадры'],
      agenda: [
        {
          title: 'О результатах внеплановой проверки по охране труда',
          speakers: ['Землянина'],
          listened:
            'А.В. Землянина. Внеплановая проверка проведена в цехах № 1 и № 2, выявлено одно нарушение по срокам поверки оборудования.',
          spoke: 'Предложено провести повторный осмотр оборудования после поверки.',
          spokePeople: ['Победин'],
          decided:
            '1. Победину И.М. провести повторный осмотр оборудования цеха № 2 в течение 25 дней.\n' +
            '2. Земляниной А.В. подготовить отчёт о нарушениях до конца месяца.',
          tasks: [
            {
              itemNumber: '1',
              assignee: 'Победин',
              text: 'Провести повторный осмотр оборудования цеха № 2',
              dueOffset: 3,
              status: 'new'
            },
            {
              itemNumber: '2',
              assignee: 'Землянина',
              text: 'Подготовить отчёт о выявленных нарушениях',
              dueOffset: -4,
              status: 'new'
            },
            {
              itemNumber: '2',
              assignee: 'Астахова',
              text: 'Разослать отчёт о нарушениях руководителям подразделений',
              dueOffset: 5,
              status: 'new'
            }
          ]
        }
      ]
    },
    {
      number: '11/ГД',
      date: day(-8),
      typeCode: 'ГД',
      status: 'signed',
      participants: board,
      tags: ['на контроле у ГД'],
      agenda: [
        {
          title: 'Об итогах полугодия по реализации продукции',
          speakers: ['Иванов'],
          listened:
            'С.В. Иванов. План реализации выполнен на 103 процента, наибольший прирост дало направление кабельной продукции.',
          spoke:
            'Предложено согласовать план отгрузок на следующий квартал с учётом складских остатков.',
          spokePeople: ['Победин', 'Павлова'],
          decided:
            '1. Принять к сведению итоги полугодия.\n' +
            '2. Иванову С.В. согласовать план отгрузок на III квартал в течение 7 дней.\n' +
            '3. Малыгиной М.В. проверить типовой договор реализации до конца месяца.',
          tasks: [
            {
              itemNumber: '2',
              assignee: 'Иванов',
              text: 'Согласовать план отгрузок на III квартал',
              dueOffset: -1,
              status: 'new'
            },
            {
              itemNumber: '3',
              assignee: 'Малыгина',
              text: 'Проверить типовой договор реализации продукции',
              dueOffset: 6,
              status: 'new'
            }
          ]
        },
        {
          title: 'О подготовке к отопительному сезону',
          speakers: ['Победин'],
          listened:
            'И.М. Победин. Работы по подготовке котельной выполнены на 80 процентов, задержка по поставке насосов.',
          spoke: 'Предложено согласовать замену насосов на аналогичные по характеристикам.',
          spokePeople: ['Иванов', 'Павлова'],
          decided:
            '1. Победину И.М. завершить подготовку котельной в течение 21 дня.\n' +
            '2. Иванову С.В. согласовать замену насосов до конца месяца.\n' +
            '3. Земляниной А.В. провести обучение персонала котельной в течение 30 дней.',
          tasks: [
            {
              itemNumber: '1',
              assignee: 'Победин',
              text: 'Завершить подготовку котельной к отопительному сезону',
              dueOffset: 13,
              status: 'new'
            },
            {
              itemNumber: '2',
              assignee: 'Иванов',
              text: 'Согласовать замену насосов на аналогичные по характеристикам',
              dueOffset: -3,
              status: 'new'
            },
            {
              itemNumber: '3',
              assignee: 'Землянина',
              text: 'Провести обучение персонала котельной',
              dueOffset: 20,
              status: 'new'
            }
          ]
        }
      ]
    }
  ]

  return [reference, ...rest]
}

/**
 * Заполняет уже открытую базу демонстрационными данными.
 *
 * В непустую базу демонстрация не грузится: перемешать её с настоящими
 * протоколами – значит потом вычищать вручную, а отличить одни от других
 * будет нечем.
 */
export function loadDemoData(): DemoResult {
  const db = ctx().db
  const existing = db.prepare('SELECT COUNT(*) AS count FROM protocols').get() as { count: number }
  if (existing.count > 0) {
    throw new Error(
      'В базе уже есть протоколы, демонстрационные данные не загружаются. ' +
        'Сначала удалите данные в настройках или начните с пустой папки.'
    )
  }

  // Реквизиты берутся демонстрационные, остальные настройки остаются как были.
  saveSettings({ ...ctx().settings, organization: ORG })
  ensureOrganization(ORG.fullName, ORG.shortName, ORG.city)

  for (const [lastName, firstName, middleName, position, email] of PEOPLE) {
    createPerson({
      lastName,
      firstName,
      middleName,
      position,
      email,
      phone: '',
      active: true
    })
  }
  const people = listPeople()
  const byLastName = new Map(people.map((person) => [person.lastName, person]))

  MEETING_TYPES.forEach(([name, genitive, code], index) => {
    saveMeetingType({ id: null, name, genitive, code, sortOrder: index })
  })
  const types = listMeetingTypes()
  const byCode = new Map(types.map((type) => [type.code, type]))

  for (const [name, color, description] of TAGS) {
    createTag(name, color, description)
  }
  const tagsByName = new Map(listTags().map((tag) => [tag.name, tag]))

  // Шаблон совещания с постоянным составом.
  const gd = byCode.get('ГД')
  saveTemplate({
    id: null,
    name: 'Совещание у ГД – постоянный состав',
    meetingTypeId: gd?.id ?? null,
    agenda: ['О ходе исполнения ранее выданных поручений'],
    participants: [
      { personId: byLastName.get('Рябовский')?.id ?? '', role: 'chair' },
      { personId: byLastName.get('Астахова')?.id ?? '', role: 'secretary' },
      { personId: byLastName.get('Павлюченко')?.id ?? '', role: 'present' },
      { personId: byLastName.get('Победин')?.id ?? '', role: 'present' },
      { personId: byLastName.get('Иванов')?.id ?? '', role: 'present' },
      { personId: byLastName.get('Малыгина')?.id ?? '', role: 'present' },
      { personId: byLastName.get('Землянина')?.id ?? '', role: 'present' }
    ]
  })

  const now = today()

  for (const seed of build()) {
    const type = byCode.get(seed.typeCode)
    const protocolId = createProtocol({
      number: seed.number,
      date: seed.date,
      meetingTypeId: type?.id ?? null,
      orgFullName: ORG.fullName,
      orgShortName: ORG.shortName,
      city: ORG.city,
      templateId: null,
      participants: seed.participants.map((participant) => {
        const person = byLastName.get(participant.lastName)
        return {
          personId: person?.id ?? null,
          role: participant.role,
          name: person ? initialsName(person) : participant.lastName,
          position: person?.position ?? '',
          note: participant.note ?? ''
        }
      }),
      agenda: seed.agenda.map((item) => ({
        id: null,
        title: item.title,
        speakers: item.speakers.map((lastName) => {
          const person = byLastName.get(lastName)
          return { personId: person?.id ?? null, name: person ? initialsName(person) : lastName }
        }),
        listened: item.listened,
        spoke: item.spoke,
        spokePeople: item.spokePeople.map((entry) => {
          const [lastName, text] = typeof entry === 'string' ? [entry, ''] : entry
          const person = byLastName.get(lastName)
          return {
            personId: person?.id ?? null,
            name: person ? initialsName(person) : lastName,
            text
          }
        }),
        decided: item.decided
      }))
    })

    const itemIds = (
      db
        .prepare('SELECT id FROM agenda_items WHERE protocol_id = ? ORDER BY position')
        .all(protocolId) as { id: string }[]
    ).map((row) => row.id)

    seed.agenda.forEach((item, index) => {
      for (const task of item.tasks) {
        const person = byLastName.get(task.assignee)
        const created = createTask({
          protocolId,
          agendaItemId: itemIds[index] ?? null,
          itemNumber: task.itemNumber,
          assigneeId: person?.id ?? null,
          assigneeName: person ? `${person.lastName} ${initials(person)}` : task.assignee,
          text: task.text,
          dueDate: task.dueDate ?? (task.dueOffset === null ? null : addDays(now, task.dueOffset)),
          status: 'new',
          result: ''
        })
        if (task.status !== 'new') {
          setTaskStatus(created.id, task.status, task.result ?? '')
        }
      }
    })

    for (const tagName of seed.tags) {
      const tag = tagsByName.get(tagName)
      if (tag) setProtocolTag(protocolId, tag.id, true)
    }

    if (seed.status !== 'draft') setProtocolStatus(protocolId, seed.status)
  }

  // Два правила автопокраски – как в макете экрана «Метки».
  const control = tagsByName.get('на контроле у ГД')
  const legal = tagsByName.get('требует юридической проверки')
  if (control) createRule(control.id, 'has_overdue_task', '', true)
  if (legal) createRule(legal.id, 'text_contains', 'договор', true)

  reindexAll()
  recomputeAll()

  const protocols = db.prepare('SELECT COUNT(*) AS count FROM protocols').get() as { count: number }
  const tasks = db.prepare('SELECT COUNT(*) AS count FROM tasks').get() as { count: number }
  return { protocols: protocols.count, tasks: tasks.count, people: people.length }
}

function initials(person: { firstName: string; middleName: string }): string {
  return [person.firstName.charAt(0), person.middleName.charAt(0)]
    .filter(Boolean)
    .map((letter) => `${letter}.`)
    .join('')
}
