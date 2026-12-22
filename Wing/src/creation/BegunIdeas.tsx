// SPDX-License-Identifier: Apache-2.0
import { isGuided, nameOf, type Idea } from './ideas';
import type { NewGame } from './useNewGame';

/** Where an idea stands on the first screen, and the word of the button that goes on with it. */
function lineOf(idea: Idea): [string, string] {
  const name = nameOf(idea);
  if (idea.work) return [`AI 正在${idea.work.step === 'step' ? '准备分步创作' : '写说明'}：${name}`, '接着看'];
  if (isGuided(idea)) return [`分步创作做到一半：${name}`, '接着做'];
  if (idea.failed?.step === 'game' && idea.failed.why) return [`没做成：${name}`, '接着看'];
  return [`${idea.draft ? '上次写到一半' : '还没有开工'}：${name}`, '接着看'];
}

/**
 * The ideas begun before and not made, each on a line of its own, above a new one. A game that is being made is not
 * among them: the topbar tells of it. Neither is a page that another writing of its idea is to take the place of.
 */
export function BegunIdeas({ game }: { game: NewGame }) {
  const begun = game.ideas.filter(
    idea => idea.work?.step !== 'game' && !game.ideas.some(other => other.from === idea.id)
  );
  if (!begun.length) return null;
  return (
    <ul className="spark-begun" aria-label="还没做成游戏的点子" data-testid="spark-begun">
      {begun.map(idea => {
        const [line, goOn] = lineOf(idea);
        const name = nameOf(idea);
        return (
          <li key={idea.id}>
            <span>{line}</span>
            <button
              type="button"
              className="btn-outline"
              aria-label={`${goOn}：${name}`}
              data-testid="spark-begun-open"
              onClick={() => game.show(idea.id)}
            >
              {goOn}
            </button>
            {!idea.work && (
              <button
                type="button"
                aria-label={`不要了：${name}`}
                data-testid="spark-begun-drop"
                onClick={() => game.askToGiveUp(idea.id)}
              >
                不要了
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** What an idea waits for: its name, and what is to be done about it. */
function signOf(idea: Idea): [string, string] {
  const name = nameOf(idea);
  if (isGuided(idea)) return [`分步创作${name}`, '做到一半'];
  if (idea.failed?.step === 'game' && idea.failed.why) return [name, '没做成'];
  return [name, idea.draft ? '等你看一眼' : '还没开工'];
}

/**
 * The topbar's signs of what waits for the creator in the new-game window: a page to nod at, or an idea that came to
 * nothing, and a guided creation, each opened with a click. They stay until the creator has seen to them.
 */
export function IdeaSigns({ game }: { game: NewGame }) {
  if (!game.waiting.length) return null;
  return (
    <div className="idea-signs">
      {game.waiting.map(idea => {
        const [name, waits] = signOf(idea);
        return (
          <button
            key={idea.id}
            type="button"
            className="builds-chip idea-sign"
            data-testid={isGuided(idea) ? 'guided-sign' : 'brief-sign'}
            aria-label={`${name}${waits}`}
            title={`${name}${waits}`}
            onClick={() => game.show(idea.id)}
          >
            <span className="idea-sign-name">{name}</span>
            <span>{waits} ›</span>
          </button>
        );
      })}
    </div>
  );
}
