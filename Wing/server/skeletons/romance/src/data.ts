// The game's content, as tables the creator can edit in Wing. These rows stand in until the game has its own.
import type { WingContext } from '@egret/wing/runtime';
import { type Activity, type Chapter, type Gift, type Person, state } from './state.ts';

const PEOPLE: Person[] = [
  {
    id: 'lin',
    name: '林晚',
    color: 0xe57373,
    likes: 'close',
    gift: 'book',
    values: 'study',
    places: ['图书馆', '教室', '', '天台']
  },
  {
    id: 'su',
    name: '苏遥',
    color: 0x64b5f6,
    likes: 'polite',
    gift: 'flower',
    values: 'charm',
    places: ['', '花园', '咖啡馆', '']
  },
  {
    id: 'bai',
    name: '白露',
    color: 0x81c784,
    likes: 'quiet',
    gift: 'tea',
    values: 'fitness',
    places: ['操场', '', '湖边', '操场']
  }
];

const CHOICES: Chapter['choices'] = [
  { text: '坐到她身边', tone: 'close' },
  { text: '礼貌地打个招呼', tone: 'polite' },
  { text: '安静地陪着', tone: 'quiet' }
];

const CHAPTERS: Chapter[] = [
  { person: 'lin', need: 0, lines: ['林晚抬头看了你一眼。', '「这本书你也看过？」'], choices: CHOICES },
  { person: 'lin', need: 30, lines: ['天台的风很大。', '「我想把喜欢的书都读完。」'], choices: CHOICES },
  { person: 'su', need: 0, lines: ['苏遥在修剪花枝。', '「小心，别踩到花苗。」'], choices: CHOICES },
  { person: 'su', need: 30, lines: ['咖啡馆里只剩你们两个。', '「你今天怎么有空？」'], choices: CHOICES },
  { person: 'bai', need: 0, lines: ['白露刚跑完一圈。', '「……要一起跑吗？」'], choices: CHOICES },
  { person: 'bai', need: 30, lines: ['湖面很静。', '「我不太会说话。」'], choices: CHOICES }
];

const ACTIVITIES: Activity[] = [
  { id: 'class', name: '上课', stat: 'study', gain: 3, money: 0 },
  { id: 'train', name: '训练', stat: 'fitness', gain: 3, money: 0 },
  { id: 'work', name: '打工', stat: 'charm', gain: 1, money: 40 },
  { id: 'shop', name: '逛商店', stat: '', gain: 0, money: 0 }
];

const GIFTS: Gift[] = [
  { id: 'novel', name: '小说', kind: 'book', price: 30 },
  { id: 'rose', name: '玫瑰', kind: 'flower', price: 30 },
  { id: 'oolong', name: '乌龙茶', kind: 'tea', price: 30 }
];

/** Fills the state from the tables, as a new game starts; the record is kept across games. */
export function loadData(wing: WingContext): void {
  state.people = wing.table<Person>('people', PEOPLE).map(row => ({ ...row, places: [...row.places] }));
  state.chapters = wing.table<Chapter>('chapters', CHAPTERS).map(row => ({ ...row }));
  state.activities = wing.table<Activity>('activities', ACTIVITIES).map(row => ({ ...row }));
  state.gifts = wing.table<Gift>('gifts', GIFTS).map(row => ({ ...row }));
  state.days = wing.tune('days', 10);
  state.confessNeed = wing.tune('confessNeed', 60);
  state.money = wing.tune('startMoney', 40);
  state.day = 1;
  state.part = 0;
  state.stats = { study: 0, fitness: 0, charm: 0 };
  state.bag = [];
  state.affection = Object.fromEntries(state.people.map(person => [person.id, 0]));
  state.seen = Object.fromEntries(state.people.map(person => [person.id, 0]));
  state.talk = null;
  state.talks = 0;
  state.gifted = 0;
  state.actions = 0;
  state.ending = null;
  state.outcome = 'playing';
  state.log = [];
}
