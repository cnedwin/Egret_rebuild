// SPDX-License-Identifier: Apache-2.0
// How `egret-migrate` finds the scripts of a Cocos project in a build of it for the web, and tells by what was counted
// there which places of the sources ran. Every script here was written for these checks, in the two shapes that builds
// have: as Babel writes it, and pressed together as Terser does it. They run in Node, which counts as a browser does.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { Session } from 'node:inspector/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import vm from 'node:vm';
import { readAssets } from '../../tools/egret-migrate/origins/cocos3/metas.mjs';
import { readCocosProject } from '../../tools/egret-migrate/origins/cocos3/project.mjs';
import { cutBundles, mapScript, staleOf } from '../../tools/egret-migrate/origins/cocos3/scripts.mjs';
import { countsOf, createRunCheck } from '../../tools/egret-migrate/rewrite/coverage.mjs';
import { fileOf, idOf, made, short as shortId } from '../fixtures/migrate-cocos/editor.mjs';

const compiler = process.env.EGRET_MIGRATE_TYPESCRIPT,
  compiles = { skip: !compiler && 'Set EGRET_MIGRATE_TYPESCRIPT to a TypeScript 5 package.' },
  ts = compiler && createRequire(import.meta.url)(compiler);

const HELPERS = './rollupPluginModLoBabelHelpers.js',
  /** What every source here imports, and the names that it has in the scripts of either shape. */
  IMPORTS = `import { _decorator, Component } from 'cc';
import { EDITOR } from 'cc/env';
import stage, { note, later as after, ready, never } from './stage';
const { ccclass, property } = _decorator;
`,
  LONG = {
    [HELPERS]: {
      ...{ _inheritsLoose: 'inheritsLoose', _createClass: 'createClass', _asyncToGenerator: 'asyncToGenerator' },
      ...{ _regeneratorRuntime: 'regeneratorRuntime', _assertThisInitialized: 'assertThisInitialized' },
      _initializerDefineProperty: 'initializerDefineProperty',
      _applyDecoratedDescriptor: 'applyDecoratedDescriptor'
    },
    cc: { cclegacy: 'cclegacy', _decorator: '_decorator', Component: 'Component' },
    './stage.ts': { stage: 'default', note: 'note', after: 'later', ready: 'ready', never: 'never' }
  },
  SHORT = {
    [HELPERS]: {
      ...{ e: 'inheritsLoose', n: 'createClass', a: 'asyncToGenerator', i: 'assertThisInitialized' },
      ...{ r: 'initializerDefineProperty', o: 'applyDecoratedDescriptor' }
    },
    cc: { c: 'cclegacy', s: '_decorator', u: 'Component' },
    './stage.ts': { d: 'default', l: 'note', p: 'later', f: 'ready', h: 'never' }
  };

/** The id by which a build knows the script of a name. */
const scriptId = name => shortId(idOf(`assets/scripts/${name}.ts`), 5);
/** A script as a build holds it, whose `body` does what the source says. */
function long(name, body, id = scriptId(name)) {
  const own = Object.values(LONG),
    setter = one => `function (module) {
      ${Object.entries(one)
        .map(([to, from]) => `${to} = module.${from};`)
        .join('\n      ')}
    }`;
  return `System.register("chunks:///_virtual/${name}.ts", ['${Object.keys(LONG).join("', '")}'], function (exports) {
  var ${own.flatMap(Object.keys).join(', ')};
  return {
    setters: [${own.map(setter).join(', ')}],
    execute: function () {
      cclegacy._RF.push({}, "${id}", "${name}", undefined);
      ${body}
      cclegacy._RF.pop();
    }
  };
});`;
}
/** The same in one line, with short names. */
function short(name, body, id = scriptId(name)) {
  const own = Object.values(SHORT),
    setter = one => `function(t){${Object.entries(one).map(([to, from]) => `${to}=t.${from}`)}}`;
  return `System.register("chunks:///_virtual/${name}.ts",${JSON.stringify(Object.keys(SHORT))},(function(t){var ${own.flatMap(Object.keys)};return{setters:[${own.map(setter)}],execute:function(){c._RF.push({},"${id}","${name}",void 0);${body.replace(/\n\s*/g, '')}c._RF.pop()}}}));`;
}

/** What the scripts import, as far as they need it to run. */
const nothing = () => {},
  MODULES = {
    [HELPERS]: {
      inheritsLoose(one, other) {
        one.prototype = Object.create(other.prototype);
      },
      createClass(one, members) {
        for (const { key, ...member } of members) Object.defineProperty(one.prototype, key, member);
      },
      assertThisInitialized: one => one,
      applyDecoratedDescriptor: (to, name, decorators, given) => given,
      initializerDefineProperty(one, name, { initializer }) {
        one[name] = initializer.call(one);
      },
      asyncToGenerator: waiting =>
        function (...given) {
          const steps = waiting.apply(this, given);
          (function go(value) {
            const step = steps.next(value);
            if (!step.done) step.value.then(go);
          })();
        },
      regeneratorRuntime: () => ({
        mark: waiting => waiting,
        wrap(run) {
          const at = { next: 0, stop: () => (at.done = true), abrupt: () => (at.done = true) };
          return {
            next(sent) {
              at.sent = sent;
              return { value: run(at), done: at.done };
            }
          };
        }
      })
    },
    cc: {
      cclegacy: { _RF: { push: nothing, pop: nothing } },
      _decorator: { ccclass: () => one => one, property: () => nothing },
      Component: function () {}
    },
    './stage.ts': {
      ...{ default: { name: 'stage', label: {}, box: {} }, note: one => one, later: nothing },
      ...{ ready: async one => one, never: () => new Promise(nothing) }
    }
  };

/** Runs a script and calls what it exports as `play`. Gives what was counted, as a browser tells it of a page. */
async function count(text) {
  const session = new Session(),
    filename = `${randomUUID()}.js`,
    exported = {};
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  const System = {
    register(name, from, make) {
      const { setters, execute } = make((one, value) =>
        typeof one === 'string' ? (exported[one] = value) : Object.assign(exported, one)
      );
      setters.forEach((set, n) => set(MODULES[from[n]]));
      execute();
    }
  };
  vm.runInNewContext(text, { System }, { filename });
  exported.play();
  await new Promise(setImmediate);
  const { result } = await session.post('Profiler.takePreciseCoverage');
  session.disconnect();
  return [{ source: text, functions: result.find(one => one.url === filename).functions }];
}

/**
 * What a source does and what builds make of it. The marks in a source tell which places run when somebody plays: `ran`,
 * `not`, or `gone` where a build leaves nothing that tells it. A `?` is behind what is gone only once it is pressed.
 */
const CASES = {
  'a class with fields, accessors and decorators': {
    source: `@ccclass('Row')
class Row extends Component {
  @property(Component) box = /*ran*/ note('box');
  static made = /*ran*/ note('made');
  private all: string[] = [/*ran*/ note('first')];
  private onTap = (): void => {
    /*not*/ note('tap');
  };
  constructor(private title = /*ran*/ note('title')) {
    super();
    /*ran*/ note('new');
  }
  get size(): number {
    /*ran*/ return this.all.length;
  }
  set size(to: number) {
    /*not*/ this.all.length = to;
  }
  load(): void {
    /*ran*/ note('load', this.size);
  }
  update(): void {
    /*not*/ note('update');
  }
}
export function play(): void {
  /*ran*/ new Row().load();
}
`,
    long: `exports('play', play);
      var _dec, _dec2, _class, _class2, _descriptor, _class3;
      var ccclass = _decorator.ccclass,
        property = _decorator.property;
      var Row = (_dec = ccclass('Row'), _dec2 = property(Component), _dec(_class = (_class2 = (_class3 = /*#__PURE__*/function (_Component) {
        _inheritsLoose(Row, _Component);
        function Row(title) {
          var _this;
          if (title === void 0) {
            title = note('title');
          }
          _this = _Component.call(this) || this;
          _initializerDefineProperty(_this, "box", _descriptor, _assertThisInitialized(_this));
          _this.all = [note('first')];
          _this.onTap = function () {
            note('tap');
          };
          _this.title = title;
          note('new');
          return _this;
        }
        var _proto = Row.prototype;
        _proto.load = function load() {
          note('load', this.size);
        };
        _proto.update = function update() {
          note('update');
        };
        _createClass(Row, [{
          key: "size",
          get: function get() {
            return this.all.length;
          },
          set: function set(to) {
            this.all.length = to;
          }
        }]);
        return Row;
      }(Component), _class3.made = note('made'), _class3), _descriptor = _applyDecoratedDescriptor(_class2.prototype, "box", [_dec2], {
        configurable: true,
        enumerable: true,
        writable: true,
        initializer: function initializer() {
          return note('box');
        }
      }), _class2)) || _class);
      function play() {
        new Row().load();
      }`,
    short: `var g,m,v,w,y,b;t("play",(function(){(new R).load()}));
      var C=s.ccclass,S=s.property,R=(g=C("Row"),m=S(u),g((w=o((y=(b=function(t){
      function o(e){var n;return void 0===e&&(e=l("title")),n=t.call(this)||this,r(n,"box",w,i(n)),n.all=[l("first")],n.onTap=function(){l("tap")},n.title=e,l("new"),n}
      e(o,t);var a=o.prototype;return a.load=function(){l("load",this.size)},a.update=function(){l("update")},
      n(o,[{key:"size",get:function(){return this.all.length},set:function(t){this.all.length=t}}]),o}(u),b.made=l("made"),b)).prototype,"box",[m],
      {configurable:!0,enumerable:!0,writable:!0,initializer:function(){return l("box")}}),v=y))||v);`
  },
  'loops whose callbacks keep what they go through': {
    source: `export function play(): void {
  for (const row of ['a', 'b']) {
    /*ran*/ note(row);
    after(() => /*not*/ note('late', row));
  }
  for (let n = 0; n < 2; n++) {
    if (n > 5) {
      /*not*/ note('far');
      continue;
    }
    after(() => {
      /*not*/ note('later', n);
    });
  }
  /*ran*/ note('done');
}
`,
    long: `exports('play', play);
      function play() {
        var _loop = function _loop() {
          var row = _arr[_i];
          note(row);
          after(function () {
            return note('late', row);
          });
        };
        for (var _i = 0, _arr = ['a', 'b']; _i < _arr.length; _i++) {
          _loop();
        }
        var _loop2 = function _loop2(n) {
          if (n > 5) {
            note('far');
            return 1; // continue
          }
          after(function () {
            note('later', n);
          });
        };
        for (var n = 0; n < 2; n++) {
          if (_loop2(n)) continue;
        }
        note('done');
      }`,
    short: `t("play",(function(){for(var t=function(){var t=n[e];l(t),p((function(){return l("late",t)}))},e=0,n=["a","b"];e<n.length;e++)t();
      for(var r=function(t){if(t>5)return l("far"),1;p((function(){l("later",t)}))},o=0;o<2;o++)r(o);l("done")}));`
  },
  'functions that wait': {
    source: `export async function play(): Promise<void> {
  /*ran*/ note('first');
  const found = await /*ran*/ ready('found');
  /*ran*/ note(found);
  (async () => {
    /*ran*/ note('aside');
    await /*ran*/ never();
    /*not*/ note('aside, later');
  })();
  if (!found) {
    /*not*/ note('lost');
    return;
  }
  /*ran*/ note(found || 'none');
  await /*ran*/ never();
  /*not*/ note(found || 'nothing');
  /*not*/ note('last');
}
`,
    long: `exports('play', play);
      function play() {
        return _play.apply(this, arguments);
      }
      function _play() {
        _play = _asyncToGenerator( /*#__PURE__*/_regeneratorRuntime().mark(function _callee2() {
          var found;
          return _regeneratorRuntime().wrap(function _callee2$(_context2) {
            while (1) switch (_context2.prev = _context2.next) {
              case 0:
                note('first');
                _context2.next = 3;
                return ready('found');
              case 3:
                found = _context2.sent;
                note(found);
                _asyncToGenerator( /*#__PURE__*/_regeneratorRuntime().mark(function _callee() {
                  return _regeneratorRuntime().wrap(function _callee$(_context) {
                    while (1) switch (_context.prev = _context.next) {
                      case 0:
                        note('aside');
                        _context.next = 3;
                        return never();
                      case 3:
                        note('aside, later');
                      case 4:
                      case "end":
                        return _context.stop();
                    }
                  }, _callee);
                }))();
                if (found) {
                  _context2.next = 9;
                  break;
                }
                note('lost');
                return _context2.abrupt("return");
              case 9:
                note(found || 'none');
                _context2.next = 12;
                return never();
              case 12:
                note(found || 'nothing');
                note('last');
              case 14:
              case "end":
                return _context2.stop();
            }
          }, _callee2);
        }));
        return _play.apply(this, arguments);
      }`,
    short: `function g(){return(g=a((function*(){l("first");var t=yield f("found");l(t),a((function*(){l("aside"),yield h(),l("aside, later")}))(),
      t?(l(t||"none"),yield h(),l(t||"nothing"),l("last")):l("lost")}))).apply(this,arguments)}t("play",(function(){return g.apply(this,arguments)}));`
  },
  'choices, chains and defaults': {
    source: `export function play(box = /*ran*/ note(null), isReady = /*ran*/ note(true), done?: () => void): void {
  box?.hide(/*not*/ note('hidden'));
  const name = box?.name ?? /*ran*/ note('nobody');
  isReady ? /*ran*/ note('yes') : /*not*/ note('no');
  isReady || /*not*/ note('never');
  isReady && /*ran*/ note('always');
  if (!isReady) {
    /*not*/ note('wait');
    /*not*/ stage.stop('one');
  } else {
    /*ran*/ note('go');
    /*ran*/ note('on');
  }
  switch (name) {
    case 'nobody':
      /*ran*/ note('one');
      break;
    default:
      /*not*/ note('other');
  }
  try {
    /*ran*/ note('try');
  } catch {
    /*not*/ note('caught');
  }
  if (done) {
    /*not*/ done();
  }
}
`,
    long: `exports('play', play);
      function play(box, isReady, done) {
        var _box$name;
        if (box === void 0) {
          box = note(null);
        }
        if (isReady === void 0) {
          isReady = note(true);
        }
        box == null || box.hide(note('hidden'));
        var name = (_box$name = box == null ? void 0 : box.name) != null ? _box$name : note('nobody');
        isReady ? note('yes') : note('no');
        isReady || note('never');
        isReady && note('always');
        if (!isReady) {
          note('wait');
          stage.stop('one');
        } else {
          note('go');
          note('on');
        }
        switch (name) {
          case 'nobody':
            note('one');
            break;
          default:
            note('other');
        }
        try {
          note('try');
        } catch (_unused) {
          note('caught');
        }
        if (done) {
          done();
        }
      }`,
    short: `t("play",(function(t,e,n){var r;void 0===t&&(t=l(null)),void 0===e&&(e=l(!0)),null==t||t.hide(l("hidden"));
      var o=null!=(r=null==t?void 0:t.name)?r:l("nobody");
      switch(l(e?"yes":"no"),e||l("never"),e&&l("always"),e?(l("go"),l("on")):(l("wait"),d.stop("one")),o){case"nobody":l("one");break;default:l("other")}
      try{l("try")}catch(t){l("caught")}n&&n()}));`
  },
  'branches that are pressed together': {
    source: `export function play(): void {
  /*ran*/ show(true);
  /*ran*/ paint(true);
  /*ran*/ open('');
}
function show(isReady: boolean): void {
  if (!isReady) /*not*/ note('wait');
  else /*ran*/ note('go');
  if (!isReady) {
    /*not*/ note('stop');
    /*not*/ stage.name.trim();
  } else {
    /*ran*/ note('start');
    stage.name.trim();
  }
}
function paint(isOn: boolean): void {
  if (!isOn) {
    /*not*/ stage.label.text = 'off';
    /*not*/ stage.box.active = false;
  } else {
    /*ran*/ stage.label.text = 'on';
    /*ran*/ stage.box.active = true;
  }
}
function open(name: string): void {
  if (name) {
    /*not*/ note(name);
  } else {
    /*ran*/ note('nowhere');
    return;
  }
  /*not*/ note('open');
}
`,
    long: `exports('play', play);
      function play() {
        show(true);
        paint(true);
        open('');
      }
      function show(isReady) {
        if (!isReady) note('wait');else note('go');
        if (!isReady) {
          note('stop');
          stage.name.trim();
        } else {
          note('start');
          stage.name.trim();
        }
      }
      function paint(isOn) {
        if (!isOn) {
          stage.label.text = 'off';
          stage.box.active = false;
        } else {
          stage.label.text = 'on';
          stage.box.active = true;
        }
      }
      function open(name) {
        if (name) {
          note(name);
        } else {
          note('nowhere');
          return;
        }
        note('open');
      }`,
    short: `t("play",(function(){g(!0),m(!0),v("")}));function g(t){l(t?"go":"wait"),l(t?"start":"stop"),d.name.trim()}
      function m(t){t?(d.label.text="on",d.box.active=!0):(d.label.text="off",d.box.active=!1)}function v(t){t?(l(t),l("open")):l("nowhere")}`
  },
  'what stands behind a return': {
    source: `export function play(): void {
  /*ran*/ pick(2);
}
function pick(n: number): void {
  if (n > 1) return;
  /*not*/ note('few' + (n || 'none'));
  /*not*/ note('less');
}
`,
    long: `exports('play', play);
      function play() {
        pick(2);
      }
      function pick(n) {
        if (n > 1) return;
        note('few' + (n || 'none'));
        note('less');
      }`,
    short: `t("play",(function(){g(2)}));function g(t){t>1||(l("few"+(t||"none")),l("less"))}`
  },
  'what a build leaves out': {
    source: `export function play(...all: string[]): void {
  /*ran*/ const seconds = 2;
  if (EDITOR) {
    /*gone*/ note('editor');
    return;
  }
  after(() => /*not*/ note('paused'), seconds * /*ran*/ note(1000));
  /*ran*/ note(all.join(','), Kind.Big);
  /*ran?*/ note('a' + 'b');
  rest();
}
function rest(): void {
  /*ran?*/ note('rest');
}
enum Kind {
  Small,
  Big = /*ran*/ note(5)
}
class Spare {
  start(): void {
    /*gone*/ note('spare');
  }
}
`,
    long: `exports('play', play);
      function play() {
        var seconds = 2;
        for (var _len = arguments.length, all = new Array(_len), _key = 0; _key < _len; _key++) {
          all[_key] = arguments[_key];
        }
        after(function () {
          return note('paused');
        }, seconds * note(1000));
        note(all.join(','), Kind.Big);
        note('a' + 'b');
        rest();
      }
      function rest() {
        note('rest');
      }
      var Kind = /*#__PURE__*/function (Kind) {
        Kind[Kind["Small"] = 0] = "Small";
        Kind[Kind["Big"] = note(5)] = "Big";
        return Kind;
      }(Kind || {});`,
    short: `t("play",(function(){for(var t=arguments.length,e=new Array(t),n=0;n<t;n++)e[n]=arguments[n];
      p((function(){return l("paused")}),2*l(1e3)),l(e.join(","),g.Big),l("ab"),l("rest")}));
      var g=function(t){return t[t.Small=0]="Small",t[t.Big=l(5)]="Big",t}(g||{});`
  }
};

/** Runs a script. Tells what the marks in its source say of the places behind them, and what was found there. */
async function judge(source, text) {
  const check = createRunCheck({
    ...{ ts, source, script: { text, mappings: mapScript(source, text, ts) } },
    runs: countsOf(await count(text), text)
  });
  return [...source.matchAll(/\/\*(ran|not|gone)(\??)\*\/ (?=(.*))/g)].map(
    ({ 0: { length }, 1: said, 2: mark, 3: place, index }) => ({
      ...{ said, place, isPressed: mark === '?' },
      found: { true: 'ran', false: 'not' }[check(index + length)] ?? 'gone'
    })
  );
}
for (const [name, { source, ...shapes }] of Object.entries(CASES))
  for (const [shape, make] of Object.entries({ long, short }))
    test(`what ran is told without a map: ${name}, ${shape}`, compiles, async () => {
      const told = await judge(IMPORTS + source, make('Main', shapes[shape]));
      assert.deepEqual(
        told.map(({ found, place }) => `${found} ${place}`),
        told.map(({ said, place, isPressed }) => `${isPressed && shape === 'short' ? 'gone' : said} ${place}`)
      );
    });

test('a table of any length does not keep the rest from being found', compiles, async () => {
  const rows = Array.from({ length: 3000 }, (_, n) => `{ id: ${n}, name: 'row ${n}' }`),
    source = `${IMPORTS}export const all = [${rows.join(', ')}];
export function play(): void {
  /*ran*/ note('all', all.length);
}
export function rest(): void {
  /*not*/ note('rest', all.length);
}
`,
    // One row is of another time.
    text = long(
      'Table',
      `exports({ play: play, rest: rest });
      var all = exports('all', [${rows.with(1500, `{ id: 'old' }`).join(', ')}]);
      function play() {
        note('all', all.length);
      }
      function rest() {
        note('rest', all.length);
      }`
    );
  for (const { said, found } of await judge(source, text)) assert.equal(found, said);
});

const folders = [];
after(() => folders.forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));
/** A project with these files and a build of it, in a folder that goes away with the tests. */
function project(files) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'cocos-scripts-'));
  folders.push(root);
  for (const [name, content] of Object.entries({ ...made('3.8.8'), ...files })) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
  const read = readCocosProject(root);
  return { read, cut: () => cutBundles(path.join(root, 'web'), readAssets(read)) };
}
const script = (name, text = '') => fileOf(`assets/scripts/${name}.ts`, 'typescript', text);

test('each script of a bundle is led to its source by its id', () => {
  const helpers = `System.register("chunks:///_virtual/${HELPERS.slice(2)}", [], function (exports) {});`,
    entry = `System.register("virtual:///prerequisite-imports/main", ["./Main.ts"], function () {});`,
    main = [helpers, long('Main', 'note(1);'), long('Row', 'note(2);'), entry].join('\n\n'),
    levels = short('Level', 'l(3);') + short('Gone', 'l(4);') + short('Main', 'l(5);', scriptId('levels/Main')),
    { cut } = project({
      ...{ ...script('Main'), ...script('Row'), ...script('Level'), ...script('levels/Main') },
      ...{ 'web/assets/main/index.1f3a2.js': main, 'web/assets/resources/config.json': '{}' },
      ...{ 'web/remote/levels/index.js': levels, 'web/assets/internal/index.js': long('Engine', '') }
    }),
    { scripts, unknown } = cut(),
    wholes = { main, levels };
  assert.deepEqual(
    scripts.map(one => [one.bundle, one.file, one.mappings]),
    [
      ['main', 'assets/scripts/Main.ts', undefined],
      ['main', 'assets/scripts/Row.ts', undefined],
      ['levels', 'assets/scripts/Level.ts', undefined],
      // There may be two of a name.
      ['levels', 'assets/scripts/levels/Main.ts', undefined]
    ]
  );
  for (const { bundle, start, end, text } of scripts) assert.equal(wholes[bundle].slice(start, end), text);
  assert.equal(scripts[1].text, long('Row', 'note(2);'));
  assert.equal(scripts[2].text, short('Level', 'l(3);'));
  assert.deepEqual(
    unknown.map(one => [one.bundle, one.name, levels.slice(one.start, one.end)]),
    [['levels', 'Gone', short('Gone', 'l(4);')]]
  );
});

// Break caught: of a game whose code an obfuscator had been through, each script was said to be missing.
test('a bundle that nobody can read is told from one without a script', () => {
  const read = web => project({ ...script('Main'), ...web }).cut(),
    empty = 'System.register("chunks:///_virtual/resources", [], function () {});';
  assert.deepEqual(
    read({
      'web/assets/main/index.js': `var _0x2e56 = [${"'zTwpJ',".repeat(400)}];`,
      'web/assets/resources/index.js': empty
    }),
    { scripts: [], unknown: [], scrambled: ['main'] }
  );
  assert.deepEqual(read({ 'web/assets/main/index.js': empty }).scrambled, []);
  // A library that was taken along has no id.
  const library = `System.register("chunks:///_virtual/proto.js", [], function () {${'f(1);'.repeat(600)}});`;
  assert.deepEqual(read({ 'web/assets/main/index.js': library }).scrambled, []);
});

test('a script that was built with a map keeps its own part of that', () => {
  const section = name => `System.register("chunks:///_virtual/${name}.ts", [], function () {
  c._RF.push({}, "${scriptId(name)}", "${name}");
  ${name}();
  c._RF.pop();
});`,
    { cut } = project({
      ...{ ...script('Main'), ...script('Row') },
      // The second begins in the line in which the first ends.
      'web/assets/main/index.js': `${section('Main')}${section('Row')}\n//# sourceMappingURL=index.js.map`,
      'web/assets/main/index.js.map': { version: 3, mappings: ';;EAGI;;AAMJ,GCTA;;EAKA' }
    });
  assert.deepEqual(
    cut().scripts.map(one => one.mappings),
    [
      [
        [3, 4, 2, 2],
        [9, 0, 4, 0]
      ],
      [
        [0, 0, 0, 0],
        [5, 0, 2, 2]
      ]
    ]
  );
});

test('what sources have and a build does not is told', compiles, () => {
  const source = `import { note } from './stage';
export class Main {
  private best = 3;
  start(): void {
    note('start', this.best);
  }
  stop(): void {
    note('stop', 10);
  }
}
`,
    body = `var Main = exports('Main', /*#__PURE__*/function () {
        function Main() {
          this.best = 3;
        }
        var _proto = Main.prototype;
        _proto.start = function start() {
          note('start', this.best);
        };
        _proto.stop = function stop() {
          note('stop', 10);
        };
        return Main;
      }());`,
    pressed = `t("Main",function(){function t(){this.best=3}var e=t.prototype;return e.start=function(){l("start",this.best)},e.stop=function(){l("stop",10)},t}());`,
    told = (files, text) => {
      const { read, cut } = project({ ...files, 'web/assets/main/index.js': text });
      return staleOf(cut(), read, ts);
    },
    file = 'assets/scripts/Main.ts',
    all = { functions: { all: 3, missing: [] }, texts: { all: 2, missing: [] }, numbers: { all: 2, missing: [] } };
  for (const text of [long('Main', body), short('Main', pressed)])
    assert.deepEqual(told(script('Main', source), text), { missing: [], scripts: [{ file, ...all }] });

  const later = source
    .replace(`'stop', 10`, `'over', 12`)
    .replace('  stop()', `  pause(): void {\n    note('pause');\n  }\n  stop()`);
  assert.deepEqual(
    told(
      {
        ...{ ...script('Main', later), ...script('Row', 'export class Row {}') },
        // The editor has not seen this one so far, and the last is for the compiler alone.
        ...{ 'assets/scripts/New.ts': 'export class New {}', 'assets/scripts/game.d.ts': 'declare const x: 1;' }
      },
      long('Main', body)
    ),
    {
      missing: ['assets/scripts/New.ts', 'assets/scripts/Row.ts'],
      scripts: [
        {
          file,
          functions: { all: 4, missing: [{ name: 'Main.pause', line: 7 }] },
          texts: {
            all: 3,
            missing: [
              { name: 'pause', line: 8 },
              { name: 'over', line: 11 }
            ]
          },
          numbers: { all: 2, missing: [{ name: '12', line: 11 }] }
        }
      ]
    }
  );
});
