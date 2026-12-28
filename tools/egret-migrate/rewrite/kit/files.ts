/** Reads files of the game that are no pictures: skeletons, maps, sounds. */

/** How many milliseconds it waits each time before it asks again. */
const PAUSES = [0, 400, 1200];
/** What a server says when it may do better in a moment. */
const mayCome = (status: number): boolean => status >= 500 || status === 408 || status === 429;

interface Kinds {
  arrayBuffer: ArrayBuffer;
  json: any;
  text: string;
}
/**
 * A file, read to its end: `await readFile(url, 'json')`. The network of a phone may be gone for a moment, so a file that
 * does not come is asked for three times more, as Egret 5 did. The engine does the same for pictures.
 */
export async function readFile<As extends keyof Kinds>(url: string, as: As): Promise<Kinds[As]> {
  for (let tries = 0; ; tries++) {
    let isOver = false;
    try {
      const reply = await fetch(url);
      if (reply.ok) return (await reply[as]()) as Kinds[As];
      isOver = !mayCome(reply.status);
      throw new Error(`${url} answers ${reply.status}`);
    } catch (error) {
      if (isOver || tries === PAUSES.length) throw error;
    }
    await new Promise<void>(next => setTimeout(next, PAUSES[tries]));
  }
}
