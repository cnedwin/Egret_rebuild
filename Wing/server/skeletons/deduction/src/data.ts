// The game's content, as tables the creator can edit in Wing. These cases stand in until the game has its own: two
// small ones, so that the whole flow runs; the game's scale is in its plan. A case is worked out, not guessed: what its
// clues rule out leaves each blank one word, the right one. Where a blank has a choice of words, a wrong one comes
// first, so that trying them in turn is not right at once.
import type { WingContext } from '@egret/wing/runtime';
import { type Case, type Category, state } from './state.ts';

const CATEGORIES: Category[] = [
  { id: 'person', name: '人名', color: 0xc0392b },
  { id: 'object', name: '器物', color: 0x2e86c1 },
  { id: 'mark', name: '痕迹', color: 0x27ae60 },
  { id: 'motive', name: '情由', color: 0x8e44ad }
];

const CASES: Case[] = [
  {
    id: 'well',
    title: '井边的伞',
    story: '茶商落井身亡，县里说是失足。井边留着一把红油伞。',
    clues: [
      {
        id: 'umbrella',
        label: '红油伞',
        x: 0.25,
        y: 0.45,
        word: '红油伞',
        category: 'object',
        says: '伞柄上刻着一个「周」字',
        rulesOut: { who: ['李厨娘'] }
      },
      { id: 'cook', label: '厨娘', x: 0.15, y: 0.7, word: '李厨娘', category: 'person' },
      { id: 'clerk', label: '账房', x: 0.5, y: 0.35, word: '周账房', category: 'person' },
      { id: 'cart', label: '货车', x: 0.84, y: 0.35, word: '车辙', category: 'mark' },
      {
        id: 'heel',
        label: '井沿',
        x: 0.72,
        y: 0.55,
        word: '拖痕',
        category: 'mark',
        says: '青苔上是鞋跟拖出的印子',
        rulesOut: { how: ['车辙'] }
      },
      { id: 'ledger', label: '账簿', x: 0.4, y: 0.65, word: '亏空', category: 'motive' }
    ],
    blanks: [
      {
        id: 'who',
        prompt: '推人入井的是',
        category: 'person',
        answer: '周账房',
        hints: ['看看井边留下的东西', '红油伞', '伞柄上刻的是谁的姓？']
      },
      {
        id: 'how',
        prompt: '井沿留下的是',
        category: 'mark',
        answer: '拖痕',
        hints: ['看看井的右边', '井沿的石头', '失足的人会留下拖着走的痕迹吗？']
      },
      {
        id: 'why',
        prompt: '他这么做是因为',
        category: 'motive',
        answer: '亏空',
        hints: ['看看地上的东西', '账簿', '账上少了什么？']
      }
    ]
  },
  {
    id: 'kiln',
    title: '窑口的灰',
    story: '窑工死在窑口，说是被烟熏死。他手里攥着一枚铜钱。',
    clues: [
      { id: 'coin', label: '铜钱', x: 0.3, y: 0.5, word: '铜钱', category: 'object' },
      { id: 'apprentice', label: '学徒', x: 0.15, y: 0.35, word: '小顺', category: 'person' },
      { id: 'master', label: '窑主', x: 0.6, y: 0.3, word: '钱窑主', category: 'person' },
      { id: 'ash', label: '炉灰', x: 0.75, y: 0.6, word: '新灰', category: 'mark' },
      {
        id: 'debt',
        label: '借据',
        x: 0.45,
        y: 0.7,
        word: '欠债',
        category: 'motive',
        says: '借据上按着窑主的手印',
        rulesOut: { who: ['小顺'] }
      }
    ],
    blanks: [
      {
        id: 'who',
        prompt: '害死窑工的是',
        category: 'person',
        answer: '钱窑主',
        hints: ['看看窑前的地上', '借据', '谁借了他的钱？']
      },
      {
        id: 'mark',
        prompt: '窑口的灰是',
        category: 'mark',
        answer: '新灰',
        hints: ['看看窑口右边', '炉灰', '熏死的人身边，灰该是冷的还是新的？']
      }
    ]
  }
];

/** Fills the state from the tables, as a new game starts. */
export function loadData(wing: WingContext): void {
  state.categories = wing.table<Category>('categories', CATEGORIES).map(row => ({ ...row }));
  state.cases = wing.table<Case>('cases', CASES).map(row => ({ ...row }));
  state.open = 0;
  state.closed = 0;
  state.checks = 0;
  state.hintsUsed = 0;
  state.outcome = 'playing';
  state.log = [];
  openCase(0);
}

/** Opens a case: nothing examined, an empty pouch and dossier. */
export function openCase(index: number): void {
  state.open = index;
  state.examined = [];
  state.pouch = [];
  state.filled = {};
  state.refused = [];
  state.hintLevel = {};
  state.lastCheck = '';
}
