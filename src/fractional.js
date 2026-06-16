const BASE = 62;
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

const SMALLEST_CHAR = '0';
const LARGEST_CHAR = 'z';
const SMALLEST = SMALLEST_CHAR;
const LARGEST = LARGEST_CHAR;

function charToInt(c) {
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'A' && c <= 'Z') return c.charCodeAt(0) - 55;
  if (c >= 'a' && c <= 'z') return c.charCodeAt(0) - 61;
  throw new Error('Invalid character: ' + c);
}

function intToChar(n) {
  if (n < 0 || n >= BASE) throw new Error('Invalid digit: ' + n);
  return CHARS[n];
}

function midpoint(a, b) {
  if (a == null) a = '';
  if (b == null) b = '';

  if (a === '' && b === '') {
    return intToChar(Math.floor(BASE / 2));
  }

  if (a === '') {
    return midpoint(SMALLEST, b);
  }

  if (b === '') {
    return midpoint(a, LARGEST);
  }

  if (a >= b) {
    throw new Error(`a must be less than b: "${a}" >= "${b}"`);
  }

  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) {
    i++;
  }

  const commonPrefix = a.slice(0, i);
  const aRest = a.slice(i);
  const bRest = b.slice(i);

  let aHead = 0;
  let bHead = BASE;

  if (aRest.length > 0) {
    aHead = charToInt(aRest[0]);
  }
  if (bRest.length > 0) {
    bHead = charToInt(bRest[0]);
  }

  if (bHead - aHead > 1) {
    const midHead = Math.floor((aHead + bHead) / 2);
    return commonPrefix + intToChar(midHead);
  }

  let aTail = '0';
  let bTail = '';

  if (aRest.length > 1) {
    aTail = aRest.slice(1);
  }
  if (bRest.length > 1) {
    bTail = bRest.slice(1);
  }

  if (aTail === '0' && bTail === '') {
    return commonPrefix + intToChar(aHead) + intToChar(Math.floor(BASE / 2));
  }

  const midTail = midpoint(aTail === '0' ? '' : aTail, bTail);
  return commonPrefix + intToChar(aHead) + midTail;
}

function generateKeyBefore(before) {
  return midpoint(null, before);
}

function generateKeyAfter(after) {
  return midpoint(after, null);
}

function generateKeyBetween(after, before) {
  return midpoint(after, before);
}

module.exports = {
  midpoint,
  generateKeyBefore,
  generateKeyAfter,
  generateKeyBetween,
};
