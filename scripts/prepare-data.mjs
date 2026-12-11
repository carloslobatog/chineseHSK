#!/usr/bin/env node
/**
 * Script de preparación de datos:
 * Cruza el vocabulario HSK 1–2 (drkameleon/complete-hsk-vocabulary) con
 * Make Me a Hanzi (dictionary.txt + graphics.txt) y CC-CEDICT (MDBG)
 * para generar dos JSON limpios y autocontenidos para uso 100 % offline:
 *
 *   1. public/data/hsk-hanzi.json     -> Metadatos, lecturas, significados, radical, descomposición, etimología y ejemplos
 *   2. public/data/hanzi-strokes.json -> Trazos SVG, medianas y radStrokes para el charDataLoader local de HanziWriter
 *
 * Uso:
 *   npm run prepare-data            (usa caché local en scripts/.cache si ya se descargaron las fuentes)
 *   npm run prepare-data:refresh    (fuerza descarga limpia de las fuentes remotas)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { IDS_OPERATORS, RADICAL_EQUIVALENTS, RADICAL_INFO } from './radicals-es.mjs';

const ROOT_DIR = process.cwd();
const CACHE_DIR = path.join(ROOT_DIR, 'scripts', '.cache');
const OUTPUT_DIR = path.join(ROOT_DIR, 'public', 'data');
const FORCE_REFRESH = process.argv.includes('--refresh');

const SOURCES = {
  hsk: {
    filename: 'complete-hsk.json',
    url: 'https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/complete.json',
  },
  mmahDict: {
    filename: 'mmah-dictionary.txt',
    url: 'https://raw.githubusercontent.com/skishore/makemeahanzi/master/dictionary.txt',
  },
  mmahGraphics: {
    filename: 'mmah-graphics.txt',
    url: 'https://raw.githubusercontent.com/skishore/makemeahanzi/master/graphics.txt',
  },
  cedict: {
    filename: 'cedict_1_0_ts_utf-8_mdbg.txt.gz',
    url: 'https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz',
    binary: true,
  },
};

const CJK_CHAR_REGEX = /^[\u4e00-\u9fff]$/;

const TONE_MARKS = {
  a: ['a', 'ā', 'á', 'ǎ', 'à', 'a'],
  e: ['e', 'ē', 'é', 'ě', 'è', 'e'],
  i: ['i', 'ī', 'í', 'ǐ', 'ì', 'i'],
  o: ['o', 'ō', 'ó', 'ǒ', 'ò', 'o'],
  u: ['u', 'ū', 'ú', 'ǔ', 'ù', 'u'],
  ü: ['ü', 'ǖ', 'ǘ', 'ǚ', 'ǜ', 'ü'],
};

const ETYMOLOGY_LABELS_ES = {
  pictographic: 'Pictográfico',
  ideographic: 'Ideográfico',
  pictophonetic: 'Pictofonético',
};

/**
 * Descarga (o lee desde caché local) un archivo fuente.
 */
async function fetchSource({ filename, url, binary = false }) {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const cachePath = path.join(CACHE_DIR, filename);

  if (!FORCE_REFRESH) {
    try {
      const existing = await fs.readFile(cachePath);
      console.log(`  ↺ Caché local: ${filename} (${(existing.byteLength / 1024).toFixed(0)} KB)`);
      return binary ? existing : existing.toString('utf-8');
    } catch {
      // No existe en caché todavía
    }
  }

  console.log(`  ↓ Descargando ${url} ...`);
  const response = await fetch(url, {
    headers: { 'User-Agent': 'hanzi-hsk-pwa-data-builder/1.0' },
  });
  if (!response.ok) {
    throw new Error(`Fallo al descargar ${url}: HTTP ${response.status} ${response.statusText}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  await fs.writeFile(cachePath, buffer);
  console.log(`  ✓ Guardado ${filename} (${(buffer.byteLength / 1024).toFixed(0)} KB)`);
  return binary ? buffer : buffer.toString('utf-8');
}

/**
 * Convierte una sílaba pinyin numerada (p. ej. "ni3", "lu:4", "ma5") a formato con diacrítico ("nǐ", "lǜ", "ma").
 */
function numberedSyllableToMarked(rawSyllable) {
  const cleaned = rawSyllable.trim().replace(/u:/gi, 'ü').replace(/v/gi, (m, offset, str) => {
    // En CC-CEDICT la ü suele ir como u:, pero ocasionalmente aparece como v tras l/n
    const prev = str[offset - 1]?.toLowerCase();
    return prev === 'l' || prev === 'n' ? (m === 'V' ? 'Ü' : 'ü') : m;
  });

  const match = cleaned.match(/^([a-zA-ZüÜ]+)([1-5])?$/);
  if (!match) {
    return { marked: cleaned, plain: cleaned.toLowerCase(), tone: 5 };
  }

  const letters = match[1];
  const tone = match[2] ? Number(match[2]) : 5;
  const lower = letters.toLowerCase();

  if (tone === 5) {
    return { marked: letters, plain: lower.replace(/ü/g, 'v'), tone: 5 };
  }

  // Reglas estándar de colocación del tono en Pinyin
  let targetIndex = -1;
  if (lower.includes('a')) {
    targetIndex = lower.indexOf('a');
  } else if (lower.includes('e')) {
    targetIndex = lower.indexOf('e');
  } else if (lower.includes('ou')) {
    targetIndex = lower.indexOf('o');
  } else {
    for (let i = lower.length - 1; i >= 0; i -= 1) {
      if ('iouü'.includes(lower[i])) {
        targetIndex = i;
        break;
      }
    }
  }

  if (targetIndex === -1) {
    return { marked: letters, plain: lower, tone };
  }

  const origChar = letters[targetIndex];
  const lowerChar = origChar.toLowerCase();
  const replacement = TONE_MARKS[lowerChar]?.[tone] ?? origChar;
  const finalChar = origChar === origChar.toUpperCase() ? replacement.toUpperCase() : replacement;
  const marked = letters.slice(0, targetIndex) + finalChar + letters.slice(targetIndex + 1);

  return {
    marked,
    plain: lower.replace(/ü/g, 'u'),
    tone,
  };
}

function numberedPinyinToMarked(numberedStr) {
  const parts = numberedStr.trim().split(/\s+/);
  const converted = parts.map(numberedSyllableToMarked);
  return {
    marked: converted.map((c) => c.marked).join(' '),
    plain: converted.map((c) => c.plain).join(' '),
    tones: converted.map((c) => c.tone),
  };
}

function stripPinyinTones(pinyin) {
  return pinyin
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ü/g, 'u')
    .trim();
}

/**
 * Parsea una cadena IDS (Ideographic Description Sequence) de Make Me a Hanzi
 * a un árbol con rutas de índices compatibles con el campo `matches`.
 */
function parseIDS(decomposition) {
  if (!decomposition || decomposition === '？') {
    return null;
  }
  const chars = Array.from(decomposition);
  let cursor = 0;

  function parseNode(pathArr) {
    if (cursor >= chars.length) return null;
    const ch = chars[cursor];
    cursor += 1;
    const op = IDS_OPERATORS[ch];
    if (op) {
      const children = [];
      for (let i = 0; i < op.arity; i += 1) {
        const child = parseNode([...pathArr, i]);
        if (child) children.push(child);
      }
      return {
        type: 'operator',
        symbol: ch,
        code: op.code,
        labelEs: op.labelEs,
        path: pathArr,
        children,
      };
    }
    return {
      type: 'leaf',
      char: ch,
      path: pathArr,
    };
  }

  return parseNode([]);
}

/**
 * Recopila las hojas del árbol IDS en orden de lectura.
 */
function collectIDSLeaves(node, out = []) {
  if (!node) return out;
  if (node.type === 'leaf') {
    if (node.char !== '？') {
      out.push(node);
    }
    return out;
  }
  for (const child of node.children) {
    collectIDSLeaves(child, out);
  }
  return out;
}

/**
 * Determina qué índices de trazo corresponden al radical usando `decomposition` + `matches`.
 */
function computeRadStrokes(char, radical, decomposition, matches, totalStrokes) {
  if (!radical || totalStrokes === 0) return [];
  if (char === radical) {
    // El carácter entero es su propio radical
    return Array.from({ length: totalStrokes }, (_, i) => i);
  }
  if (!Array.isArray(matches) || !decomposition) return [];

  const tree = parseIDS(decomposition);
  if (!tree) return [];

  const equivalents = new Set(RADICAL_EQUIVALENTS[radical] ?? [radical]);
  const leaves = collectIDSLeaves(tree);
  const matchingLeaves = leaves.filter((leaf) => equivalents.has(leaf.char));

  if (matchingLeaves.length === 0) {
    return [];
  }

  const radStrokeSet = new Set();
  for (let strokeIdx = 0; strokeIdx < matches.length; strokeIdx += 1) {
    const matchPath = matches[strokeIdx];
    if (!Array.isArray(matchPath) || matchPath.length === 0) continue;

    for (const leaf of matchingLeaves) {
      if (
        matchPath.length >= leaf.path.length &&
        leaf.path.every((val, idx) => matchPath[idx] === val)
      ) {
        radStrokeSet.add(strokeIdx);
        break;
      }
    }
  }

  return Array.from(radStrokeSet).sort((a, b) => a - b);
}

/**
 * Parsea Make Me a Hanzi NDJSON a un Map<character, obj>.
 */
function parseNDJSON(rawText) {
  const map = new Map();
  const lines = rawText.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (obj.character) {
        map.set(obj.character, obj);
      }
    } catch {
      // Ignorar línea malformada si existiera
    }
  }
  return map;
}

/**
 * Parsea CC-CEDICT completo (descomprimido) devolviendo Map<simplified, Entry[]>.
 */
function parseCedict(gzipBuffer) {
  const text = zlib.gunzipSync(gzipBuffer).toString('utf-8');
  const map = new Map();
  const lineRegex = /^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+\/(.+)\/$/;

  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine || rawLine.startsWith('#')) continue;
    const match = rawLine.match(lineRegex);
    if (!match) continue;

    const [, traditional, simplified, numberedPinyin, rawDefs] = match;
    const definitions = rawDefs
      .split('/')
      .map((d) => d.trim())
      .filter(Boolean);

    const { marked, plain, tones } = numberedPinyinToMarked(numberedPinyin);

    const entry = {
      traditional,
      simplified,
      pinyin: marked,
      numbered: numberedPinyin,
      plain,
      tones,
      definitions,
    };

    const list = map.get(simplified);
    if (list) {
      list.push(entry);
    } else {
      map.set(simplified, [entry]);
    }
  }

  return map;
}

/**
 * Limpia y prioriza definiciones de CC-CEDICT para un carácter individual.
 */
function cleanCedictReadings(entries, preferredPinyins) {
  if (!entries || entries.length === 0) return [];

  const preferredSet = new Set(preferredPinyins.map((p) => p.toLowerCase()));

  const isLowPriorityEntry = (entry) => {
    // Entradas cuyo pinyin empieza por mayúscula suelen ser apellidos o nombres propios
    const isProperNoun = /^[A-Z]/.test(entry.numbered);
    const allMeta = entry.definitions.every(
      (d) =>
        /^surname\b/i.test(d) ||
        /^(old |archaic )?variant of\b/i.test(d) ||
        /^see\s+/i.test(d) ||
        /^abbr\.\s+for\b/i.test(d),
    );
    return isProperNoun || allMeta;
  };

  // Ordenar: primero los que coinciden con HSK/MakeMeAHanzi y no son apellidos/variantes
  const sorted = [...entries].sort((a, b) => {
    const aLow = isLowPriorityEntry(a) ? 1 : 0;
    const bLow = isLowPriorityEntry(b) ? 1 : 0;
    if (aLow !== bLow) return aLow - bLow;

    const aPref = preferredSet.has(a.pinyin.toLowerCase()) ? 0 : 1;
    const bPref = preferredSet.has(b.pinyin.toLowerCase()) ? 0 : 1;
    if (aPref !== bPref) return aPref - bPref;

    return 0;
  });

  // Agrupar lecturas por pinyin (case-insensitive)
  const grouped = new Map();
  for (const entry of sorted) {
    const key = entry.pinyin.toLowerCase();
    const cleanedDefs = entry.definitions
      .filter((d) => !/^CL:/i.test(d) && !/^also pr\./i.test(d))
      .map((d) =>
        d
          .replace(/\s*\(Taiwan pr\.[^)]*\)/gi, '')
          .replace(/\[([a-zA-ZüÜ1-5\s:]+)\]/g, (_, p) => `[${numberedPinyinToMarked(p).marked}]`)
          .trim(),
      )
      .filter(Boolean);

    if (cleanedDefs.length === 0) continue;

    // Evitar contaminar lecturas comunes con la línea de apellido si ya existen otras definiciones
    const nonSurnameDefs = cleanedDefs.filter((d) => !/^surname\b/i.test(d));
    const chosenDefs = nonSurnameDefs.length > 0 ? nonSurnameDefs : cleanedDefs;

    // Solo considerar tradicional si la entrada no es puramente una variante literaria
    const isVariantOnly = chosenDefs.every((d) => /^(old |archaic |unofficial )?variant of\b/i.test(d));

    if (!grouped.has(key)) {
      grouped.set(key, {
        pinyin: entry.pinyin.toLowerCase(),
        numbered: entry.numbered.toLowerCase(),
        tone: entry.tones[0] ?? 5,
        meanings: [],
        traditional: new Set(),
      });
    }

    const bucket = grouped.get(key);
    if (entry.traditional !== entry.simplified && !isVariantOnly) {
      bucket.traditional.add(entry.traditional);
    }
    for (const def of chosenDefs) {
      if (!bucket.meanings.includes(def) && bucket.meanings.length < 4) {
        bucket.meanings.push(def);
      }
    }
  }

  return Array.from(grouped.values())
    .slice(0, 4)
    .map((b) => ({
      pinyin: b.pinyin,
      numbered: b.numbered,
      tone: b.tone,
      meanings: b.meanings,
      traditional: Array.from(b.traditional),
    }));
}

async function main() {
  console.log('=== Preparación de datos HSK 1–2 × Make Me a Hanzi × CC-CEDICT ===');

  // 1. Descargar / leer fuentes
  const [hskRaw, mmahDictRaw, mmahGraphicsRaw, cedictGz] = await Promise.all([
    fetchSource(SOURCES.hsk),
    fetchSource(SOURCES.mmahDict),
    fetchSource(SOURCES.mmahGraphics),
    fetchSource(SOURCES.cedict),
  ]);

  console.log('\nProcesando fuentes...');
  const hskEntries = JSON.parse(hskRaw);
  const mmahDict = parseNDJSON(mmahDictRaw);
  const mmahGraphics = parseNDJSON(mmahGraphicsRaw);
  const cedictMap = parseCedict(cedictGz);

  console.log(`  • Vocabulario HSK total leído: ${hskEntries.length} entradas`);
  console.log(`  • Make Me a Hanzi diccionario: ${mmahDict.size} caracteres`);
  console.log(`  • Make Me a Hanzi gráficos:    ${mmahGraphics.size} caracteres`);
  console.log(`  • CC-CEDICT simplificados:     ${cedictMap.size} entradas únicas`);

  // 2. Extraer vocabulario y Hanzi únicos de HSK 1 y HSK 2 (HSK 2.0: old-1 y old-2)
  const hskWords = [];
  const charMeta = new Map();

  for (const item of hskEntries) {
    const levels = Array.isArray(item.level) ? item.level : [];
    const isHsk1 = levels.includes('old-1');
    const isHsk2 = levels.includes('old-2');
    if (!isHsk1 && !isHsk2) continue;

    const hskLevel = isHsk1 ? 1 : 2;
    const hsk3Level = levels.includes('new-1') ? 1 : levels.includes('new-2') ? 2 : null;
    const word = item.simplified;
    const firstForm = item.forms?.[0];
    const wordPinyin = firstForm?.transcriptions?.pinyin ?? '';
    const wordMeanings = Array.isArray(firstForm?.meanings) ? firstForm.meanings : [];
    const frequency = typeof item.frequency === 'number' ? item.frequency : 999999;

    const wordInfo = {
      word,
      hskLevel,
      hsk3Level,
      pinyin: wordPinyin,
      meanings: wordMeanings,
      frequency,
    };
    hskWords.push(wordInfo);

    for (const ch of Array.from(word)) {
      if (!CJK_CHAR_REGEX.test(ch)) continue;
      if (!charMeta.has(ch)) {
        charMeta.set(ch, {
          char: ch,
          hskLevel,
          hsk3Level,
          minFrequency: frequency,
          words: [wordInfo],
        });
      } else {
        const existing = charMeta.get(ch);
        if (hskLevel < existing.hskLevel) {
          existing.hskLevel = hskLevel;
        }
        if (hsk3Level && (!existing.hsk3Level || hsk3Level < existing.hsk3Level)) {
          existing.hsk3Level = hsk3Level;
        }
        if (frequency < existing.minFrequency) {
          existing.minFrequency = frequency;
        }
        if (!existing.words.some((w) => w.word === word)) {
          existing.words.push(wordInfo);
        }
      }
    }
  }

  // Ordenar caracteres: primero HSK 1, luego HSK 2; dentro de cada nivel por frecuencia de uso
  const sortedChars = Array.from(charMeta.values()).sort((a, b) => {
    if (a.hskLevel !== b.hskLevel) return a.hskLevel - b.hskLevel;
    if (a.minFrequency !== b.minFrequency) return a.minFrequency - b.minFrequency;
    return a.char.localeCompare(b.char, 'zh-Hans-CN');
  });

  // 3. Cruzar cada Hanzi con Make Me a Hanzi y CC-CEDICT
  const items = [];
  const strokesMap = {};

  let matchedMmah = 0;
  let matchedGraphics = 0;
  let matchedCedict = 0;
  let withRadStrokes = 0;

  for (let idx = 0; idx < sortedChars.length; idx += 1) {
    const entry = sortedChars[idx];
    const ch = entry.char;
    const dict = mmahDict.get(ch) ?? null;
    const graphics = mmahGraphics.get(ch) ?? null;
    const cedictEntries = cedictMap.get(ch) ?? [];

    if (dict) matchedMmah += 1;
    if (graphics) matchedGraphics += 1;
    if (cedictEntries.length > 0) matchedCedict += 1;

    // Pinyin preferidos (palabra exacta de 1 carácter en HSK + Make Me a Hanzi)
    const exactSingleWord = entry.words.find((w) => w.word === ch);
    const preferredPinyins = [
      ...(exactSingleWord?.pinyin ? [exactSingleWord.pinyin] : []),
      ...(Array.isArray(dict?.pinyin) ? dict.pinyin : []),
    ];

    const readings = cleanCedictReadings(cedictEntries, preferredPinyins);

    // Determinar pinyin principal, tono y significados
    const primaryReading = readings[0];
    const primaryPinyin =
      primaryReading?.pinyin ??
      exactSingleWord?.pinyin ??
      (Array.isArray(dict?.pinyin) && dict.pinyin[0]) ??
      '';

    const primaryTone =
      primaryReading?.tone ??
      numberedSyllableToMarked(primaryPinyin).tone ??
      5;

    const meanings =
      primaryReading?.meanings?.length
        ? primaryReading.meanings
        : exactSingleWord?.meanings?.length
          ? exactSingleWord.meanings.slice(0, 4)
          : dict?.definition
            ? dict.definition.split(';').map((s) => s.trim()).filter(Boolean)
            : [];

    const definition =
      dict?.definition?.trim() ||
      meanings.slice(0, 2).join('; ') ||
      '';

    // Formas tradicionales (de CC-CEDICT)
    const traditionalSet = new Set();
    for (const r of readings) {
      for (const t of r.traditional) {
        if (t !== ch) traditionalSet.add(t);
      }
    }
    const traditional = Array.from(traditionalSet);

    // Radical y descomposición (Make Me a Hanzi + diccionario de radicales en español)
    const radicalChar = dict?.radical ?? ch;
    const radInfo = RADICAL_INFO[radicalChar] ?? null;

    const rawDecomp = dict?.decomposition && dict.decomposition !== '？' ? dict.decomposition : null;
    const idsTree = rawDecomp ? parseIDS(rawDecomp) : null;
    const idsLeaves = idsTree ? collectIDSLeaves(idsTree) : [];

    // Construir lista limpia de componentes de descomposición
    const components = [];
    const seenParts = new Set();
    for (const leaf of idsLeaves) {
      if (seenParts.has(leaf.char)) continue;
      seenParts.add(leaf.char);

      const partRad = RADICAL_INFO[leaf.char];
      const partDict = mmahDict.get(leaf.char);
      const partCedict = cedictMap.get(leaf.char)?.[0];

      const isRadicalPart =
        leaf.char === radicalChar ||
        (RADICAL_EQUIVALENTS[radicalChar]?.includes(leaf.char) ?? false);

      let role = 'component';
      if (dict?.etymology?.semantic === leaf.char) role = 'semantic';
      else if (dict?.etymology?.phonetic === leaf.char) role = 'phonetic';
      else if (isRadicalPart) role = 'radical';

      components.push({
        char: leaf.char,
        isRadical: isRadicalPart,
        role,
        pinyin: partRad?.pinyin ?? partDict?.pinyin?.[0] ?? partCedict?.pinyin ?? null,
        meaning: partRad?.nameEs ?? partDict?.definition ?? partCedict?.definitions?.[0] ?? null,
      });
    }

    const structureSymbol = idsTree?.type === 'operator' ? idsTree.symbol : null;
    const structureLabelEs = idsTree?.type === 'operator' ? idsTree.labelEs : 'Carácter simple';

    // Trazos y radStrokes
    const strokes = graphics?.strokes ?? [];
    const medians = graphics?.medians ?? [];
    const radStrokes = computeRadStrokes(
      ch,
      radicalChar,
      rawDecomp,
      dict?.matches,
      strokes.length,
    );
    if (radStrokes.length > 0) withRadStrokes += 1;

    if (strokes.length > 0 && medians.length > 0) {
      strokesMap[ch] = {
        strokes,
        medians,
        ...(radStrokes.length > 0 ? { radStrokes } : {}),
      };
    }

    // Etimología limpia
    const etymology = dict?.etymology
      ? {
          type: dict.etymology.type ?? null,
          typeEs: ETYMOLOGY_LABELS_ES[dict.etymology.type] ?? dict.etymology.type ?? null,
          hint: dict.etymology.hint ? dict.etymology.hint.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : null,
          semantic: dict.etymology.semantic ?? null,
          phonetic: dict.etymology.phonetic ?? null,
        }
      : null;

    // Palabras de ejemplo de HSK 1–2 enriquecidas con CC-CEDICT
    const examples = [...entry.words]
      .sort((a, b) => {
        // Priorizar palabras compuestas (2+ caracteres) si hay varias, luego HSK 1, luego frecuencia
        const aMulti = a.word.length > 1 ? 0 : 1;
        const bMulti = b.word.length > 1 ? 0 : 1;
        if (aMulti !== bMulti) return aMulti - bMulti;
        if (a.hskLevel !== b.hskLevel) return a.hskLevel - b.hskLevel;
        return a.frequency - b.frequency;
      })
      .slice(0, 4)
      .map((w) => {
        const cedWord = cedictMap.get(w.word)?.[0];
        const pinyin = w.pinyin || cedWord?.pinyin || '';
        const meaning =
          w.meanings?.[0] ||
          cedWord?.definitions?.find((d) => !/^CL:/i.test(d)) ||
          '';
        return {
          word: w.word,
          pinyin,
          meaning,
          hskLevel: w.hskLevel,
        };
      });

    items.push({
      id: idx + 1,
      char: ch,
      hskLevel: entry.hskLevel,
      hsk3Level: entry.hsk3Level,
      pinyin: primaryPinyin,
      pinyinPlain: stripPinyinTones(primaryPinyin),
      tone: primaryTone,
      definition,
      meanings,
      traditional,
      strokeCount: strokes.length,
      radical: {
        char: radicalChar,
        number: radInfo?.number ?? null,
        pinyin: radInfo?.pinyin ?? null,
        nameEs: radInfo?.nameEs ?? null,
        radStrokesCount: radStrokes.length,
      },
      decomposition: {
        ids: rawDecomp,
        structureSymbol,
        structureLabelEs,
        components,
      },
      etymology,
      readings: readings.map(({ pinyin, numbered, tone, meanings: m }) => ({
        pinyin,
        numbered,
        tone,
        meanings: m,
      })),
      examples,
    });
  }

  const hsk1Count = items.filter((i) => i.hskLevel === 1).length;
  const hsk2Count = items.filter((i) => i.hskLevel === 2).length;

  const hskDataset = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    sources: {
      hsk: 'drkameleon/complete-hsk-vocabulary (HSK 2.0 niveles 1 y 2)',
      makeMeAHanzi: 'skishore/makemeahanzi (dictionary.txt + graphics.txt)',
      cedict: 'CC-CEDICT (MDBG)',
    },
    stats: {
      total: items.length,
      hsk1: hsk1Count,
      hsk2: hsk2Count,
    },
    items,
  };

  const strokesDataset = {
    schemaVersion: 1,
    generatedAt: hskDataset.generatedAt,
    count: Object.keys(strokesMap).length,
    chars: strokesMap,
  };

  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  const hanziPath = path.join(OUTPUT_DIR, 'hsk-hanzi.json');
  const strokesPath = path.join(OUTPUT_DIR, 'hanzi-strokes.json');

  const hanziJson = JSON.stringify(hskDataset, null, 2);
  const strokesJson = JSON.stringify(strokesDataset);

  await fs.writeFile(hanziPath, hanziJson, 'utf-8');
  await fs.writeFile(strokesPath, strokesJson, 'utf-8');

  console.log('\n=== Resumen de generación ===');
  console.log(`  ✓ Total Hanzi HSK 1–2:   ${items.length} (HSK 1: ${hsk1Count}, HSK 2: ${hsk2Count})`);
  console.log(`  ✓ Make Me a Hanzi dict:  ${matchedMmah}/${items.length}`);
  console.log(`  ✓ Trazos SVG (graphics): ${matchedGraphics}/${items.length}`);
  console.log(`  ✓ Con radStrokes:        ${withRadStrokes}/${items.length}`);
  console.log(`  ✓ Cruce CC-CEDICT:       ${matchedCedict}/${items.length}`);
  console.log(`  ✓ ${path.relative(ROOT_DIR, hanziPath)} (${(Buffer.byteLength(hanziJson) / 1024).toFixed(1)} KB)`);
  console.log(`  ✓ ${path.relative(ROOT_DIR, strokesPath)} (${(Buffer.byteLength(strokesJson) / 1024).toFixed(1)} KB)`);

  const missingGraphics = items.filter((i) => !strokesMap[i.char]).map((i) => i.char);
  if (missingGraphics.length > 0) {
    console.warn(`  ⚠ Caracteres sin datos de trazo: ${missingGraphics.join(', ')}`);
  }
}

main().catch((err) => {
  console.error('Error en prepare-data:', err);
  process.exit(1);
});
