// SPDX-License-Identifier: Apache-2.0
// The parts of a Windows executable (PE) that packaging changes: its
// subsystem, by which Windows opens a console beside a program or not, and its
// icon, which Explorer, the taskbar and the game's window show. The icon goes
// into a resource section of its own after the last section, so no byte the
// linker wrote moves; the resources the executable already has are carried
// into that section, apart from icons, which the new icon replaces. These
// functions run on any system, so a package for Windows can be made anywhere.
// Staging a build for Steam reads the libraries the executable imports and
// whether it was signed after packaging.

/** The subsystems a package gives its executable. */
export const SUBSYSTEMS = Object.freeze({windows: 2, console: 3});

const RT_ICON = 3;
const RT_GROUP_ICON = 14;
const IMPORT_DIRECTORY = 1;
const RESOURCE_DIRECTORY = 2;
const CERTIFICATE_DIRECTORY = 4;
const DELAY_IMPORT_DIRECTORY = 13;
/** Initialized, readable data. */
const RESOURCE_SECTION = 0x40000040;

const align = (value, to) => Math.ceil(value / to) * to;

/** Where the headers and sections of a PE file lie, refusing a file that is not one. */
export function peLayout(bytes) {
  const refuse = () => {
    throw Error('The host is not a valid Windows executable');
  };
  if (bytes.length < 0x40 || bytes.readUInt16LE(0) !== 0x5a4d) refuse();
  const pe = bytes.readUInt32LE(0x3c);
  if (pe + 24 > bytes.length || bytes.readUInt32LE(pe) !== 0x4550) refuse();
  const count = bytes.readUInt16LE(pe + 6), optional = pe + 24, table = optional + bytes.readUInt16LE(pe + 20);
  if (optional + 72 > bytes.length) refuse();
  const magic = bytes.readUInt16LE(optional);
  if (magic !== 0x10b && magic !== 0x20b) refuse();
  // The data directories follow the fixed fields, which are longer in PE32+ than in PE32.
  const directories = optional + (magic === 0x20b ? 112 : 96);
  if (directories > table || table + count * 40 > bytes.length) refuse();
  const sections = Array.from({length: count}, (_, index) => {
    const at = table + index * 40;
    return {virtualSize: bytes.readUInt32LE(at + 8), virtualAddress: bytes.readUInt32LE(at + 12),
      rawSize: bytes.readUInt32LE(at + 16), rawPointer: bytes.readUInt32LE(at + 20)};
  });
  const layout = {pe, optional, table, sections, directories,
    directoryCount: Math.min(bytes.readUInt32LE(directories - 4), (table - directories) / 8),
    sectionAlignment: bytes.readUInt32LE(optional + 32), fileAlignment: bytes.readUInt32LE(optional + 36),
    imageSize: bytes.readUInt32LE(optional + 56), headerSize: bytes.readUInt32LE(optional + 60)};
  if (!layout.sectionAlignment || !layout.fileAlignment) refuse();
  return layout;
}

/** A data directory's address and size, or null where it is empty. */
function directory(bytes, layout, index) {
  if (index >= layout.directoryCount) return null;
  const at = layout.directories + index * 8, address = bytes.readUInt32LE(at), size = bytes.readUInt32LE(at + 4);
  return address && size ? {address, size} : null;
}

/** The file offset of a relative virtual address that lies in a section's file data. */
function offsetOf(layout, address) {
  for (const section of layout.sections) {
    const into = address - section.virtualAddress;
    if (into >= 0 && into < section.rawSize) return section.rawPointer + into;
  }
  throw Error('A resource lies outside the sections of the executable');
}

/** The executable's subsystem, by name where it is one of SUBSYSTEMS. */
export function subsystemOf(bytes) {
  const value = bytes.readUInt16LE(peLayout(bytes).optional + 68);
  return Object.keys(SUBSYSTEMS).find(name => SUBSYSTEMS[name] === value) ?? value;
}

/** Give the executable in `bytes` the subsystem named. */
export function setSubsystem(bytes, name) {
  if (!SUBSYSTEMS[name]) throw Error(`Unknown subsystem: ${name}`);
  bytes.writeUInt16LE(SUBSYSTEMS[name], peLayout(bytes).optional + 68);
}

/** Whether the executable carries a signature: its certificate table is not empty. */
export function isSigned(bytes) {
  return directory(bytes, peLayout(bytes), CERTIFICATE_DIRECTORY) !== null;
}

/** Refuse a signed executable, whose signature any change would break. */
export function refuseSigned(bytes) {
  if (isSigned(bytes))
    throw Error('The host is signed, and packaging would break its signature: sign the executable of the package instead');
}

/**
 * The libraries the executable imports, as its import directory names them,
 * then those it loads on first use. Windows must find each of them when the
 * program starts or first calls into it.
 */
export function importsOf(bytes) {
  const layout = peLayout(bytes), names = [];
  const fileAt = address => {
    try {
      return offsetOf(layout, address);
    } catch {
      throw RangeError('address');
    }
  };
  const name = address => {
    const at = fileAt(address), end = bytes.indexOf(0, at);
    if (end < 0 || end - at > 260) throw RangeError('name');
    return bytes.toString('latin1', at, end);
  };
  // Each import descriptor is 20 bytes, with the library's name at 12; a delay-load descriptor is 32 bytes, with
  // the name at 4, given as a relative address when the lowest bit of its attributes is set. A zero entry ends each.
  const read = (index, size, nameAt, usable) => {
    const where = directory(bytes, layout, index);
    if (!where) return;
    for (let at = fileAt(where.address); ; at += size) {
      if (at + size > bytes.length) throw RangeError('directory');
      if (bytes.subarray(at, at + size).every(byte => byte === 0)) return;
      if (usable(at)) names.push(name(bytes.readUInt32LE(at + nameAt)));
    }
  };
  try {
    read(IMPORT_DIRECTORY, 20, 12, () => true);
    read(DELAY_IMPORT_DIRECTORY, 32, 4, at => (bytes.readUInt32LE(at) & 1) === 1);
    return names;
  } catch (error) {
    if (error instanceof RangeError) throw Error('The imports of the executable cannot be read');
    throw error;
  }
}

/**
 * The resources of the executable, in the order of its resource directory:
 * {type, name, language, codePage, data}, a type or a name being a number or
 * a string.
 */
export function resourcesOf(bytes) {
  const layout = peLayout(bytes), where = directory(bytes, layout, RESOURCE_DIRECTORY);
  if (!where) return [];
  try {
    const base = offsetOf(layout, where.address), found = [];
    const key = id => {
      if (!(id & 0x80000000)) return id;
      const at = base + (id & 0x7fffffff), length = bytes.readUInt16LE(at);
      if (at + 2 + length * 2 > bytes.length) throw RangeError('name');
      return bytes.toString('utf16le', at + 2, at + 2 + length * 2);
    };
    const entries = at => {
      if (at + 16 > bytes.length) throw RangeError('directory');
      return Array.from({length: bytes.readUInt16LE(at + 12) + bytes.readUInt16LE(at + 14)}, (_, index) => {
        const entry = at + 16 + index * 8, to = bytes.readUInt32LE(entry + 4);
        return {key: key(bytes.readUInt32LE(entry)), table: (to & 0x80000000) !== 0, at: base + (to & 0x7fffffff)};
      });
    };
    for (const type of entries(base).filter(entry => entry.table))
      for (const name of entries(type.at).filter(entry => entry.table))
        for (const language of entries(name.at).filter(entry => !entry.table)) {
          const from = offsetOf(layout, bytes.readUInt32LE(language.at)), size = bytes.readUInt32LE(language.at + 4);
          if (from + size > bytes.length) throw RangeError('data');
          found.push({type: type.key, name: name.key, language: language.key,
            codePage: bytes.readUInt32LE(language.at + 8), data: Buffer.from(bytes.subarray(from, from + size))});
        }
    return found;
  } catch (error) {
    if (error instanceof RangeError) throw Error('The resources of the executable cannot be read');
    throw error;
  }
}

/** Resource keys in the order a resource directory keeps them: names case-blind, then numbers. */
function compareKeys(a, b) {
  if (typeof a !== typeof b) return typeof a === 'string' ? -1 : 1;
  if (typeof a === 'number') return a - b;
  const [x, y] = [a.toUpperCase(), b.toUpperCase()];
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * A resource section at relative address `address` holding `resources`: the
 * tables of types, names and languages, then the data entries, the names and
 * the data, as the PE format lays them out.
 */
export function resourceSection(resources, address) {
  const tree = new Map();
  for (const resource of resources) {
    if (!tree.has(resource.type)) tree.set(resource.type, new Map());
    const names = tree.get(resource.type);
    if (!names.has(resource.name)) names.set(resource.name, new Map());
    names.get(resource.name).set(resource.language, resource);
  }
  const sorted = map => [...map.entries()].sort(([a], [b]) => compareKeys(a, b));
  const types = sorted(tree).map(([type, names]) =>
    [type, sorted(names).map(([name, languages]) => [name, sorted(languages).map(([, resource]) => resource)])]);
  // The root table, then each type's table of names followed by the tables of languages under it.
  const tableSize = count => 16 + 8 * count;
  let size = tableSize(types.length);
  const tables = types.map(([, names]) => {
    const nameTable = size;
    size += tableSize(names.length);
    const languageTables = names.map(([, list]) => {
      const at = size;
      size += tableSize(list.length);
      return at;
    });
    return {nameTable, languageTables};
  });
  const leaves = types.flatMap(([, names]) => names.flatMap(([, list]) => list));
  const entries = size;
  size += 16 * leaves.length;
  const strings = new Map();
  for (const [type, names] of types)
    for (const key of [type, ...names.map(([name]) => name)])
      if (typeof key === 'string' && !strings.has(key)) {
        strings.set(key, size);
        size += 2 + 2 * key.length;
      }
  size = align(size, 8);
  const dataAt = leaves.map(leaf => {
    const at = size;
    size = align(size + leaf.data.length, 8);
    return at;
  });
  const out = Buffer.alloc(size);
  for (const [key, at] of strings) {
    out.writeUInt16LE(key.length, at);
    out.write(key, at + 2, 'utf16le');
  }
  leaves.forEach((leaf, index) => {
    const at = entries + 16 * index;
    out.writeUInt32LE(address + dataAt[index], at);
    out.writeUInt32LE(leaf.data.length, at + 4);
    out.writeUInt32LE(leaf.codePage ?? 0, at + 8);
    leaf.data.copy(out, dataAt[index]);
  });
  const below = at => (0x80000000 | at) >>> 0;
  const write = (at, keys, target) => {
    const named = keys.filter(key => typeof key === 'string').length;
    out.writeUInt16LE(named, at + 12);
    out.writeUInt16LE(keys.length - named, at + 14);
    keys.forEach((key, index) => {
      out.writeUInt32LE(typeof key === 'string' ? below(strings.get(key)) : key, at + 16 + 8 * index);
      out.writeUInt32LE(target(index), at + 20 + 8 * index);
    });
  };
  write(0, types.map(([type]) => type), index => below(tables[index].nameTable));
  let leaf = 0;
  types.forEach(([, names], index) => {
    const {nameTable, languageTables} = tables[index];
    write(nameTable, names.map(([name]) => name), name => below(languageTables[name]));
    names.forEach(([, list], name) =>
      write(languageTables[name], list.map(resource => resource.language), () => entries + 16 * leaf++));
  });
  return out;
}

/** The pictures of an ICO file: the first 12 bytes of each one's directory entry, and its data. */
export function icoPictures(bytes) {
  if (bytes.length < 6 || bytes.readUInt16LE(0) !== 0 || bytes.readUInt16LE(2) !== 1) throw Error('Not an ICO file');
  const count = bytes.readUInt16LE(4);
  if (!count || bytes.length < 6 + count * 16) throw Error('The ICO directory does not fit the file');
  return Array.from({length: count}, (_, index) => {
    const at = 6 + index * 16, size = bytes.readUInt32LE(at + 8), offset = bytes.readUInt32LE(at + 12);
    if (!size || offset + size > bytes.length) throw Error(`Picture ${index + 1} lies outside the ICO file`);
    return {head: bytes.subarray(at, at + 12), data: bytes.subarray(offset, offset + size)};
  });
}

/**
 * The executable with the pictures of an ICO file as its icon: icon group 1,
 * whose pictures are icon resources 1 to n, in the neutral language. The new
 * resource section follows the last section in the file and in memory.
 */
export function withIcon(bytes, ico) {
  refuseSigned(bytes);
  const layout = peLayout(bytes), pictures = icoPictures(ico);
  if (layout.directoryCount <= RESOURCE_DIRECTORY) throw Error('The executable has no resource directory entry');
  const group = Buffer.alloc(6 + 14 * pictures.length);
  group.writeUInt16LE(1, 2);
  group.writeUInt16LE(pictures.length, 4);
  pictures.forEach((picture, index) => {
    picture.head.copy(group, 6 + 14 * index);
    group.writeUInt16LE(index + 1, 6 + 14 * index + 12);
  });
  const resources = resourcesOf(bytes).filter(resource => resource.type !== RT_ICON && resource.type !== RT_GROUP_ICON);
  pictures.forEach((picture, index) => resources.push({type: RT_ICON, name: index + 1, language: 0, data: picture.data}));
  resources.push({type: RT_GROUP_ICON, name: 1, language: 0, data: group});
  // Room for one more section header, which must hold nothing yet.
  const header = layout.table + layout.sections.length * 40;
  const firstData = Math.min(layout.headerSize, ...layout.sections.map(section => section.rawPointer).filter(Boolean));
  if (header + 40 > firstData || bytes.subarray(header, header + 40).some(byte => byte !== 0))
    throw Error('The executable has no room in its headers for another section');
  const address = align(Math.max(layout.imageSize, layout.headerSize,
    ...layout.sections.map(section => section.virtualAddress + Math.max(section.virtualSize, section.rawSize))),
  layout.sectionAlignment);
  const body = resourceSection(resources, address);
  const rawPointer = align(bytes.length, layout.fileAlignment), rawSize = align(body.length, layout.fileAlignment);
  const out = Buffer.alloc(rawPointer + rawSize);
  bytes.copy(out);
  body.copy(out, rawPointer);
  out.write('.rsrc', header, 'latin1');
  out.writeUInt32LE(body.length, header + 8);
  out.writeUInt32LE(address, header + 12);
  out.writeUInt32LE(rawSize, header + 16);
  out.writeUInt32LE(rawPointer, header + 20);
  out.writeUInt32LE(RESOURCE_SECTION, header + 36);
  out.writeUInt16LE(layout.sections.length + 1, layout.pe + 6);
  out.writeUInt32LE(out.readUInt32LE(layout.optional + 8) + rawSize, layout.optional + 8);
  out.writeUInt32LE(align(address + body.length, layout.sectionAlignment), layout.optional + 56);
  out.writeUInt32LE(address, layout.directories + RESOURCE_DIRECTORY * 8);
  out.writeUInt32LE(body.length, layout.directories + RESOURCE_DIRECTORY * 8 + 4);
  return out;
}

/** The edges of the pictures of icon group 1, or null when the executable has no such group. */
export function iconGroupOf(bytes) {
  const group = resourcesOf(bytes).find(resource => resource.type === RT_GROUP_ICON && resource.name === 1)?.data;
  if (!group || group.length < 6) return null;
  const count = group.readUInt16LE(4);
  if (group.length < 6 + 14 * count) return null;
  return Array.from({length: count}, (_, index) => group[6 + 14 * index] || 256);
}

/** Write the checksum of the PE file into its optional header, as the image tools of Windows compute it. */
export function setChecksum(bytes) {
  const at = peLayout(bytes).optional + 64;
  bytes.writeUInt32LE(0, at);
  let sum = 0;
  const even = bytes.length & ~1;
  for (let index = 0; index < even; index += 2) {
    sum += bytes[index] | (bytes[index + 1] << 8);
    sum = (sum & 0xffff) + (sum >>> 16);
  }
  if (bytes.length & 1) sum += bytes[bytes.length - 1];
  sum = (sum & 0xffff) + (sum >>> 16);
  sum = (sum & 0xffff) + (sum >>> 16);
  bytes.writeUInt32LE((sum + bytes.length) >>> 0, at);
}
