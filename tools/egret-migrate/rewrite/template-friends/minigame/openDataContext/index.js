// The ranking of friends. WeChat and Douyin run this program beside the game, in their open data domain: it alone may
// read what friends have scored, and it draws on a canvas that the game shows and cannot read. The game sends it:
//
//   { command: 'open', key: 'score', title: '好友排行' }   to list the scores that players keep under `key`
//   { command: 'next' } and { command: 'previous' }       to turn the page
//   { command: 'close' }                                  to empty the canvas
//
// The game gives the canvas its size, which empties it, and sends 'open' again. So every drawing goes by the size of now.
const host = typeof wx !== 'undefined' ? wx : tt;
const canvas = typeof sharedCanvas !== 'undefined' ? sharedCanvas : host.getSharedCanvas();
const pen = canvas.getContext('2d');

const KEY = 'score';
const WORDS = { title: '好友排行', wait: '正在读取…', none: '还没有好友的成绩', failed: '没有读到好友的成绩' };
const COLORS = { panel: '#fffaf0', stripe: '#f4e9d8', text: '#4a3a2a', faint: '#a08c74', places: ['#d8891c', '#8b95a5', '#b0703c'] };

/** The key and the title of the ranking while it is open. */
let asked = null;
/** Those who have a score, the best first, or null until they are read. */
let friends = null;
let hasFailed = false;
let page = 0;
let isDue = false;
const faces = new Map();

host.onMessage(message => {
  const { command, key = KEY, title = WORDS.title } = message || {};
  if (command === 'open') {
    if (!asked || asked.key !== key) {
      friends = null;
      page = 0;
    }
    asked = { key, title };
    hasFailed = false;
    read(key);
  } else if (command === 'next' || command === 'previous') page += command === 'next' ? 1 : -1;
  else if (command === 'close') asked = null;
  else return;
  draw();
});

function read(key) {
  const isWanted = () => asked && asked.key === key;
  const given = {
    keyList: [key],
    success(found) {
      if (!isWanted()) return;
      friends = (found.data || [])
        .map(friend => ({
          name: friend.nickname || friend.nickName || '',
          face: friend.avatarUrl || '',
          score: scoreOf(friend.KVDataList, key)
        }))
        .filter(friend => friend.score !== null)
        .sort((a, b) => b.score - a.score);
      draw();
    },
    fail() {
      if (!isWanted()) return;
      hasFailed = true;
      draw();
    }
  };
  if (host.getFriendCloudStorage) host.getFriendCloudStorage(given);
  else if (host.getCloudStorageByRelation) host.getCloudStorageByRelation(Object.assign({ type: 'friend' }, given));
  else given.fail();
}
/** A score is kept as a number in words, or as WeChat lists one itself: `{"wxgame":{"score":16}}`. */
function scoreOf(kept, key) {
  const { value } = (kept || []).find(one => one.key === key) || {};
  if (value === undefined || value === '') return null;
  if (isFinite(value)) return Number(value);
  try {
    const { score } = JSON.parse(value).wxgame;
    return isFinite(score) ? Number(score) : null;
  } catch (error) {
    return null;
  }
}

function draw() {
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.clearRect(0, 0, canvas.width, canvas.height);
  if (!asked || !canvas.width || !canvas.height) return;
  // A panel is 600 wide, or wider and at least 480 high: everything below is in these units.
  const scale = Math.min(canvas.width / 600, canvas.height / 480);
  const width = canvas.width / scale;
  const height = canvas.height / scale;
  const [head, row, foot] = [84, 92, 48];
  pen.scale(scale, scale);
  pen.fillStyle = COLORS.panel;
  pen.fillRect(0, 0, width, height);
  pen.textBaseline = 'middle';
  write(asked.title, width / 2, head / 2, 34, COLORS.text, 'center', width - 60);
  const list = friends || [];
  if (!list.length) {
    const words = friends ? WORDS.none : hasFailed ? WORDS.failed : WORDS.wait;
    return write(words, width / 2, height / 2, 28, COLORS.faint, 'center', width - 60);
  }
  const most = Math.max(1, Math.floor((height - head - foot) / row));
  const pages = Math.ceil(list.length / most);
  page = Math.max(0, Math.min(page, pages - 1));
  list.slice(page * most, (page + 1) * most).forEach((friend, i) => {
    const place = page * most + i;
    const top = head + i * row;
    const middle = top + row / 2;
    pen.fillStyle = COLORS.stripe;
    if (i % 2 === 0) pen.fillRect(16, top, width - 32, row);
    write(String(place + 1), 58, middle, 32, COLORS.places[place] || COLORS.faint, 'center', 64);
    drawFace(friend.face, 100, middle - 32, 64);
    const wide = write(String(friend.score), width - 36, middle, 32, COLORS.text, 'right', width / 3);
    write(friend.name, 184, middle, 28, COLORS.text, 'left', width - 184 - 36 - 20 - wide);
  });
  if (pages > 1) write(`${page + 1} / ${pages}`, width / 2, height - foot / 2, 24, COLORS.faint, 'center', width);
}
/** Writes a line that is cut where it is too long, and tells how wide it is. */
function write(text, x, y, size, color, align, most) {
  pen.font = `${size}px sans-serif`;
  pen.fillStyle = color;
  pen.textAlign = align;
  const letters = Array.from(text);
  let shown = text;
  while (letters.length && pen.measureText(shown).width > most) {
    letters.pop();
    shown = letters.join('') + '…';
  }
  pen.fillText(shown, x, y);
  return pen.measureText(shown).width;
}
/** The picture of a friend in a circle, or a plain circle until it is there. */
function drawFace(url, x, y, size) {
  let face = faces.get(url);
  if (!face && url) {
    face = { image: host.createImage(), isReady: false };
    faces.set(url, face);
    face.image.onload = () => {
      face.isReady = true;
      // Many come at once: they are drawn together.
      if (!isDue) requestAnimationFrame(() => void ((isDue = false), draw()));
      isDue = true;
    };
    face.image.src = url;
  }
  pen.save();
  pen.beginPath();
  pen.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  pen.fillStyle = COLORS.faint;
  pen.fill();
  pen.clip();
  if (face && face.isReady) pen.drawImage(face.image, x, y, size, size);
  pen.restore();
}
