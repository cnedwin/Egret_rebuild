// The rules, apart from the screens that show them: the days and their parts, what an activity raises, buying a gift,
// a talk and its chapter, how a person takes a tone or a gift, and the confession at the end. A later system (a
// wardrobe, more chapters, endings of each person, jobs, an album) changes these rules here.
import { giftOf, note, PARTS, personOf, state, type Tone } from './state.ts';

/** Starts a game: the first morning. */
export function startGame(): void {
  state.record.plays += 1;
  note(`第 1 天 · ${PARTS[0]}`);
}

/** Moves on a part of the day, and to the next day after the night; after the last day comes the festival. */
export function nextPart(): void {
  state.actions += 1;
  state.part += 1;
  if (state.part >= PARTS.length) {
    state.part = 0;
    state.day += 1;
  }
  if (state.day > state.days) confess();
}

/** Spends the part of the day on an activity: raises its stat and earns or spends its money. */
export function doActivity(id: string, random: () => number): void {
  const activity = state.activities.find(entry => entry.id === id);
  if (!activity || state.outcome !== 'playing') return;
  if (activity.id === 'shop') {
    const affordable = state.gifts.filter(gift => gift.price <= state.money);
    const gift = affordable[Math.floor(random() * affordable.length)];
    if (gift) {
      state.money -= gift.price;
      state.bag.push(gift.id);
      note(`买了${gift.name}`);
    } else note('钱不够买礼物');
  } else {
    if (activity.stat) state.stats[activity.stat] += activity.gain;
    state.money += activity.money;
    note(`${activity.name}：${activity.stat ? `+${activity.gain}` : ''}${activity.money ? ` 金钱 +${activity.money}` : ''}`);
  }
  nextPart();
}

/** Starts a talk with a person where she is: the next chapter of her story when her affection has reached it. */
export function startTalk(id: string): void {
  const person = personOf(id);
  if (!person || state.outcome !== 'playing') return;
  const told = state.chapters.filter(chapter => chapter.person === id);
  const next = told[state.seen[id] ?? 0];
  const chapter = next && (state.affection[id] ?? 0) >= next.need ? next : null;
  state.talk = { person: id, chapter, line: 0, step: 'lines', reaction: '' };
}

/** The lines of the talk: its chapter's, or a few words on a day without one. */
export function talkLines(): string[] {
  const talk = state.talk;
  if (!talk) return [];
  return talk.chapter?.lines ?? [`${personOf(talk.person)?.name ?? ''}向你点了点头。`];
}

/** Goes on to the next line, and to the choice after the last. */
export function nextLine(): void {
  const talk = state.talk;
  if (!talk || talk.step !== 'lines') return;
  talk.line += 1;
  if (talk.line >= talkLines().length) talk.step = 'choose';
}

/** How a person takes a tone: the one she likes best pleases her, a polite one a little, another cools her. */
export function toneGain(person: string, tone: Tone): number {
  const likes = personOf(person)?.likes;
  if (tone === likes) return 8;
  return tone === 'polite' ? 2 : -3;
}

/** Answers in a tone: her affection moves by how she takes it and by what she values in the player. */
export function choose(tone: Tone): void {
  const talk = state.talk;
  const person = personOf(talk?.person ?? '');
  if (!talk || !person || talk.step !== 'choose') return;
  const gain = toneGain(person.id, tone);
  const valued = gain > 0 ? Math.floor(state.stats[person.values] / 10) : 0;
  state.affection[person.id] = Math.max(0, (state.affection[person.id] ?? 0) + gain + valued);
  if (talk.chapter) state.seen[person.id] = (state.seen[person.id] ?? 0) + 1;
  state.talks += 1;
  talk.reaction = gain > 0 ? `${person.name}笑了。` : `${person.name}沉默了一下。`;
  talk.step = 'react';
  note(`${person.name}：好感 ${state.affection[person.id]}`);
}

/** Gives the first gift in the bag to the person talked to: a gift of the kind she likes pleases her more. */
export function giveGift(): void {
  const talk = state.talk;
  const person = personOf(talk?.person ?? '');
  const id = state.bag.shift();
  const gift = id ? giftOf(id) : undefined;
  if (!talk || !person || !gift) return;
  const liked = gift.kind === person.gift;
  state.affection[person.id] = (state.affection[person.id] ?? 0) + (liked ? 10 : 2);
  state.gifted += 1;
  talk.reaction = liked ? `${person.name}收下了${gift.name}，很开心。` : `${person.name}收下了${gift.name}。`;
  note(talk.reaction);
}

/** Ends the talk: it took this part of the day. */
export function endTalk(): void {
  state.talk = null;
  nextPart();
}

/** At the festival the player confesses to the person they know best: she says yes when her affection is enough. */
export function confess(): void {
  const best = [...state.people].sort((a, b) => (state.affection[b.id] ?? 0) - (state.affection[a.id] ?? 0))[0];
  const yes = Boolean(best) && (state.affection[best.id] ?? 0) >= state.confessNeed;
  state.ending = { person: best?.id ?? '', yes };
  state.outcome = yes ? 'won' : 'lost';
  if (yes && best && !state.record.endings.includes(best.id)) state.record.endings.push(best.id);
}
